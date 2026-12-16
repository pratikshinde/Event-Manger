import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Blooms, type Bloom } from './flowers';
import { rng } from './util';

// What guests sit and eat at: banquet (Chiavari) chairs, draped tablecloths and place settings.

let chair: THREE.BufferGeometry | null = null;
/**
 * A Chiavari chair, about 0.45 m x 0.93 m, front facing +Z.
 * Group 0 is the painted frame, group 1 the seat cushion, so each gets its own material.
 */
export function chairGeometry(): THREE.BufferGeometry {
  if (chair) return chair;
  const frame: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry) => frame.push(g.toNonIndexed());
  const rod = (from: [number, number, number], to: [number, number, number], r: number, r2 = r) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const g = new THREE.CylinderGeometry(r2, r, a.distanceTo(b), 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    put(g);
  };
  for (const x of [-0.18, 0.18]) {
    rod([x, 0, 0.19], [x, 0.44, 0.18], 0.015, 0.019); // front leg
    rod([x, 0, -0.21], [x, 0.45, -0.18], 0.015, 0.02); // back leg...
    rod([x, 0.45, -0.18], [x, 0.93, -0.215], 0.02, 0.016); // ...rising into the back post
    rod([x, 0.14, -0.2], [x, 0.14, 0.185], 0.009);
  }
  rod([-0.18, 0.2, 0.188], [0.18, 0.2, 0.188], 0.009);
  rod([-0.18, 0.24, -0.198], [0.18, 0.24, -0.198], 0.009);
  rod([-0.2, 0.9, -0.213], [0.2, 0.9, -0.213], 0.022);
  rod([-0.18, 0.68, -0.197], [0.18, 0.68, -0.197], 0.012);
  for (const x of [-0.105, -0.035, 0.035, 0.105]) rod([x, 0.68, -0.197], [x, 0.9, -0.213], 0.008);
  const seat = new THREE.BoxGeometry(0.41, 0.035, 0.41);
  seat.translate(0, 0.43, 0);
  put(seat);
  const cushion = new RoundedBoxGeometry(0.38, 0.055, 0.38, 2, 0.026);
  cushion.translate(0, 0.47, 0.005);
  chair = mergeGeometries([mergeGeometries(frame)!, cushion.index ? cushion.toNonIndexed() : cushion], true)!;
  return chair;
}

/** Put inside an instancedMesh that uses chairGeometry(). */
export function ChairMaterials({ color }: { color: string }) {
  return (
    <>
      <meshStandardMaterial attach="material-0" color={color} roughness={0.34} metalness={0.3} />
      <meshStandardMaterial attach="material-1" color="#f4eddf" roughness={0.92} />
    </>
  );
}

// ---------- tablecloths ----------

type Edge = { x: number; z: number; nx: number; nz: number; s: number };

/** A cloth over a flat top, falling to the floor in soft folds. */
function drape(edge: Edge[], h: number): THREE.BufferGeometry {
  const pos: number[] = [0, h, 0];
  const idx: number[] = [];
  const n = edge.length;
  // levels: the flat top edge, the rounded lip, then down to the floor
  const levels = [
    { t: 0, y: h },
    { t: 0.04, y: h - 0.015 },
    { t: 0.12, y: h - 0.08 },
    { t: 0.45, y: h * 0.55 },
    { t: 1, y: 0.012 },
  ];
  for (const l of levels)
    for (const e of edge) {
      const fold = Math.sin((e.s / 0.26) * Math.PI * 2) + 0.4 * Math.sin((e.s / 0.11) * Math.PI * 2);
      const out = l.t * 0.05 + Math.sqrt(l.t) * 0.03 * fold * (l.t > 0.02 ? 1 : 0);
      pos.push(e.x + e.nx * out, l.y, e.z + e.nz * out);
    }
  for (let i = 0; i < n; i++) idx.push(0, 1 + i, 1 + ((i + 1) % n));
  for (let l = 0; l + 1 < levels.length; l++)
    for (let i = 0; i < n; i++) {
      const a = 1 + l * n + i;
      const b = 1 + l * n + ((i + 1) % n);
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function roundEdge(r: number): Edge[] {
  // a whole number of folds, so the pattern joins up
  const folds = Math.max(8, Math.round((Math.PI * 2 * r) / 0.26));
  const n = folds * 8;
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a), s: (i / n) * folds * 0.26 };
  });
}

function boxEdge(len: number, wid: number): Edge[] {
  const c: [number, number][] = [
    [len / 2, -wid / 2],
    [len / 2, wid / 2],
    [-len / 2, wid / 2],
    [-len / 2, -wid / 2],
  ];
  const out: Edge[] = [];
  let s = 0;
  c.forEach(([x0, z0], i) => {
    const [x1, z1] = c[(i + 1) % 4];
    const d = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(2, Math.round(d / 0.033));
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      out.push({ x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, nx: (z1 - z0) / d, nz: -(x1 - x0) / d, s: s + d * f });
    }
    s += d;
  });
  return out;
}

function Cloth({ geometry, color }: { geometry: THREE.BufferGeometry; color: string }) {
  return (
    <mesh geometry={geometry} castShadow receiveShadow>
      <meshPhysicalMaterial color={color} roughness={0.85} sheen={0.5} sheenRoughness={0.6} sheenColor="#ffffff" side={THREE.DoubleSide} />
    </mesh>
  );
}

export function RoundCloth({ radius, color }: { radius: number; color: string }) {
  const geo = useMemo(() => drape(roundEdge(radius), 0.77), [radius]);
  return <Cloth geometry={geo} color={color} />;
}

export function LongCloth({ length, width, color }: { length: number; width: number; color: string }) {
  const geo = useMemo(() => drape(boxEdge(length, width), 0.77), [length, width]);
  return <Cloth geometry={geo} color={color} />;
}

// ---------- place settings and centrepiece ----------

export interface Setting {
  x: number;
  z: number;
  /** turn so that +Z points at the guest */
  rot: number;
}

function Instances({ places, geometry, offset, children }: { places: Setting[]; geometry: THREE.BufferGeometry; offset: [number, number, number]; children: ReactNode }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const m = ref.current;
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const q = new THREE.Quaternion();
    places.forEach((p, i) => {
      q.setFromAxisAngle(up, p.rot);
      const at = new THREE.Vector3(...offset).applyQuaternion(q).add(new THREE.Vector3(p.x, 0, p.z));
      m.setMatrixAt(i, new THREE.Matrix4().compose(at, q, one));
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [places, offset]);
  return (
    <instancedMesh key={places.length} ref={ref} args={[geometry, undefined, places.length]} receiveShadow>
      {children}
    </instancedMesh>
  );
}

const lathe = (pts: [number, number][], seg = 20) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
let tableware: { plate: THREE.BufferGeometry; rim: THREE.BufferGeometry; glass: THREE.BufferGeometry } | null = null;
function ware() {
  tableware ??= {
    plate: lathe([[0, 0.004], [0.085, 0.006], [0.125, 0.018], [0.128, 0.022]]),
    rim: new THREE.TorusGeometry(0.124, 0.003, 4, 24).rotateX(Math.PI / 2).translate(0, 0.02, 0),
    glass: lathe([[0, 0.002], [0.033, 0.004], [0.006, 0.01], [0.005, 0.085], [0.028, 0.105], [0.038, 0.15], [0.033, 0.185]]),
  };
  return tableware;
}

const PLATE: [number, number, number] = [0, 0.772, 0];
const GLASS: [number, number, number] = [0.15, 0.772, -0.11];

export function Settings({ places }: { places: Setting[] }) {
  const { plate, rim, glass } = ware();
  return (
    <>
      <Instances places={places} geometry={plate} offset={PLATE}>
        <meshStandardMaterial color="#fbfaf7" roughness={0.18} side={THREE.DoubleSide} />
      </Instances>
      <Instances places={places} geometry={rim} offset={PLATE}>
        <meshStandardMaterial color="#c9a24d" metalness={0.9} roughness={0.25} />
      </Instances>
      <Instances places={places} geometry={glass} offset={GLASS}>
        <meshStandardMaterial color="#eef6ff" transparent opacity={0.32} roughness={0.05} metalness={0.2} envMapIntensity={2} side={THREE.DoubleSide} depthWrite={false} />
      </Instances>
    </>
  );
}

/** A gold vase with a low dome of ivory and blush flowers. */
export function Centrepiece({ seed, position }: { seed: string; position: [number, number, number] }) {
  const blooms = useMemo<Bloom[]>(() => {
    const rand = rng(seed);
    const out: Bloom[] = [];
    const add = (count: number, kind: () => Bloom['kind'], rad: number, size: number, ci: () => number) => {
      for (let i = 0; i < count; i++) {
        const a = i * 2.399963 + rand() * 0.5;
        const up = 1 - (i + 0.5) / count;
        const flat = Math.sqrt(1 - up * up);
        const n: [number, number, number] = [Math.cos(a) * flat, up + 0.2, Math.sin(a) * flat];
        out.push({ x: n[0] * rad, y: 0.36 + up * rad * 0.8, z: n[2] * rad, r: size * (0.85 + rand() * 0.3), kind: kind(), ci: ci(), n });
      }
    };
    add(15, () => (rand() < 0.7 ? 'rose' : 'ruffle'), 0.15, 0.062, () => (rand() < 0.55 ? 0 : 1));
    add(16, () => 'leaf', 0.17, 0.065, () => 2);
    add(7, () => 'filler', 0.2, 0.038, () => 0);
    return out;
  }, [seed]);
  return (
    <group position={position}>
      <mesh position={[0, 0.15, 0]} geometry={lathe([[0, -0.15], [0.085, -0.148], [0.02, -0.11], [0.018, 0.08], [0.09, 0.16]], 24)} castShadow>
        <meshStandardMaterial color="#c9a24d" metalness={0.85} roughness={0.28} side={THREE.DoubleSide} />
      </mesh>
      <Blooms blooms={blooms} colors={['#fff6ee', '#f4c9cf', '#4c7a3f']} />
    </group>
  );
}
