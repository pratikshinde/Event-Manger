import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Part, SpaceModel as Model, V2 } from '../venue/model';

// Draws a model of a real place (venue/model.ts). Looking in from outside or above, the ceiling and the walls nearest the
// camera are left out, like a doll's house; walking, everything is there.
//
// A large hall is thousands of shapes, far too many to draw one by one. They are therefore welded into a few meshes: the
// plain ones into one, each keeping its colour point by point; those with a picture one per picture; keeping apart only
// those that hide at different moments.

const noRaycast = () => null;
const Y = new THREE.Vector3(0, 1, 0);

type Solid = Part & { t: 'box' | 'cyl' | 'rod' | 'slab' | 'prism' | 'quad' | 'picture' };
type Flat = Part & { t: 'tiles' | 'bars' };

interface Hide {
  roof: boolean;
  /** hidden while the camera is beyond the line dot(camera, out) = at */
  out?: V2;
  at: number;
}
interface Weld extends Hide {
  /** none when every point of the mesh carries its own colour */
  color?: string;
  tex?: string;
  /** a sign or emblem with see-through surroundings */
  cut: boolean;
  glow: number;
  flat: boolean;
  geometry: THREE.BufferGeometry;
}
interface Single extends Hide {
  part: Flat;
  matrix: THREE.Matrix4;
}

/** A floor outline as a flat shape that lies down correctly (a shape is drawn in x-y; turned flat, its y becomes -z). */
const shapeOf = (points: V2[]) => new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)));

function quadGeometry(p: Part & { t: 'quad' }) {
  const g = new THREE.BufferGeometry();
  const [ru, rv] = p.repeat ?? [1, 1];
  const uv = [
    [0, 0],
    [ru, 0],
    [ru, rv],
    [0, rv],
  ];
  const order = [0, 1, 2, 0, 2, 3];
  g.setAttribute('position', new THREE.Float32BufferAttribute(order.flatMap((i) => p.p[i]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(order.flatMap((i) => uv[i]), 2));
  g.computeVertexNormals();
  return g;
}

/** The shape of one part where it stands (inside its group), as plain triangles. */
function geometryOf(p: Solid): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  const q = new THREE.Quaternion();
  const at = new THREE.Vector3();
  switch (p.t) {
    case 'box':
      g = new THREE.BoxGeometry(...p.size);
      q.setFromAxisAngle(Y, p.ry ?? 0);
      at.set(...p.at);
      break;
    case 'cyl':
      g = new THREE.CylinderGeometry(p.r2 ?? p.r, p.r, p.h, p.r < 0.12 ? 8 : 16);
      if (p.axis === 'z') g.rotateX(Math.PI / 2);
      if (p.axis === 'x') g.rotateZ(Math.PI / 2);
      at.set(...p.at);
      break;
    case 'rod': {
      const a = new THREE.Vector3(...p.from);
      const b = new THREE.Vector3(...p.to);
      const d = b.clone().sub(a);
      g = new THREE.CylinderGeometry(p.r, p.r, d.length(), 8);
      q.setFromUnitVectors(Y, d.normalize());
      at.copy(a.add(b).multiplyScalar(0.5));
      break;
    }
    case 'slab':
      g = new THREE.ExtrudeGeometry(shapeOf(p.points), { depth: p.y1 - p.y0, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      at.set(0, p.y0, 0);
      break;
    case 'prism':
      g = new THREE.ExtrudeGeometry(new THREE.Shape(p.points.map(([u, v]) => new THREE.Vector2(u, v))), { depth: p.w, bevelEnabled: false });
      g.translate(0, 0, -p.w / 2);
      q.setFromAxisAngle(Y, p.ry ?? 0);
      at.set(...p.at);
      break;
    case 'quad':
      g = quadGeometry(p);
      break;
    case 'picture':
      g = new THREE.PlaneGeometry(...p.size);
      q.setFromAxisAngle(Y, p.ry ?? 0);
      at.set(...p.at);
      break;
  }
  g.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)));
  if (!g.index) return g;
  const plain = g.toNonIndexed();
  g.dispose();
  return plain;
}

function middle(p: Part): [number, number, number] {
  if (p.t === 'bars') return [(p.from[0] + p.to[0]) / 2, 0, (p.from[1] + p.to[1]) / 2];
  if (p.t === 'rod') return [(p.from[0] + p.to[0]) / 2, 0, (p.from[2] + p.to[2]) / 2];
  if (p.t === 'slab' || p.t === 'tiles') return [p.points.reduce((s, q) => s + q[0], 0) / p.points.length, 0, p.points.reduce((s, q) => s + q[1], 0) / p.points.length];
  if (p.t === 'quad') return [p.p.reduce((s, q) => s + q[0], 0) / 4, 0, p.p.reduce((s, q) => s + q[2], 0) / 4];
  return p.at;
}

/** Sorts a model into welded meshes and the few things that are drawn singly. */
function build(parts: Part[]) {
  const buckets = new Map<string, Omit<Weld, 'geometry'> & { list: THREE.BufferGeometry[] }>();
  const singles: Single[] = [];
  const walk = (list: Part[], matrix: THREE.Matrix4, inherit: { roof: boolean; out?: V2; flat: boolean }) => {
    for (const p of list) {
      const roof = inherit.roof || !!p.roof;
      const flat = inherit.flat || !!p.flat;
      const out = p.out ?? inherit.out;
      if (p.t === 'group') {
        const m = new THREE.Matrix4().compose(new THREE.Vector3(...p.at), new THREE.Quaternion().setFromAxisAngle(Y, p.ry ?? 0), new THREE.Vector3(1, 1, 1));
        walk(p.parts, matrix.clone().multiply(m), { roof, out, flat });
        continue;
      }
      const here = new THREE.Vector3(...middle(p)).applyMatrix4(matrix);
      // walls are sorted into steps of a few metres: close enough to know which side of one the camera is on
      const at = out ? Math.round((here.x * out[0] + here.z * out[1]) / 4) * 4 : 0;
      if (p.t === 'tiles' || p.t === 'bars') {
        singles.push({ part: p, matrix, roof, out, at });
        continue;
      }
      const cut = p.t === 'picture';
      const tex = p.t === 'picture' || p.t === 'quad' ? p.tex : undefined;
      const glow = p.glow ?? (cut ? 0.22 : 0);
      const paint = p.t === 'picture' ? '#c8c8c8' : p.color;
      const color = tex || glow ? paint : undefined;
      const key = [color, tex, cut, glow, roof, flat, out?.[0], out?.[1], at].join('|');
      let bucket = buckets.get(key);
      if (!bucket) buckets.set(key, (bucket = { color, tex, cut, glow, flat, roof, out, at, list: [] }));
      const g = geometryOf(p);
      g.applyMatrix4(matrix);
      if (!color) {
        const c = new THREE.Color(paint);
        const n = g.getAttribute('position').count;
        const rgb = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) rgb.set([c.r, c.g, c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
      }
      bucket.list.push(g);
    }
  };
  walk(parts, new THREE.Matrix4(), { roof: false, flat: false });
  const welds: Weld[] = [...buckets.values()].map(({ list, ...b }) => {
    const geometry = list.length === 1 ? list[0] : mergeGeometries(list)!;
    if (list.length > 1) list.forEach((g) => g.dispose());
    return { ...b, geometry };
  });
  return { welds, singles };
}

/** Hides what stands between the camera and the inside: the ceiling, and walls seen from their outer side. */
function Fading({ hide, active, noRoof, children }: { hide: Hide; active: boolean; noRoof: boolean; children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    const o = hide.out;
    ref.current.visible = !(hide.roof && noRoof) && !(active && o && camera.position.x * o[0] + camera.position.z * o[1] > hide.at);
  });
  return <group ref={ref}>{children}</group>;
}

/** Two by two tiles with grout lines and a little grain, so that they read as real tiles. */
function tileTexture(colors: [string, string]) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      g.fillStyle = colors[(i + j) % 2];
      g.fillRect(i * 128, j * 128, 128, 128);
      // the pressed star pattern on parking tiles
      g.strokeStyle = 'rgba(255,255,255,0.09)';
      g.lineWidth = 3;
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++) {
          const x = i * 128 + 16 + a * 32;
          const y = j * 128 + 16 + b * 32;
          g.beginPath();
          g.arc(x, y, 11, (a + b) % 2 ? 0 : Math.PI / 2, (a + b) % 2 ? Math.PI : (3 * Math.PI) / 2);
          g.stroke();
        }
    }
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 2600; k++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.08)';
    g.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  g.fillStyle = 'rgba(60,50,45,0.35)';
  for (const v of [0, 127, 254]) {
    g.fillRect(v, 0, 2, 256);
    g.fillRect(0, v, 256, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function Tiles({ p }: { p: Part & { t: 'tiles' } }) {
  const geo = useMemo(() => new THREE.ShapeGeometry(shapeOf(p.points)), [p]);
  const map = useMemo(() => {
    const t = tileTexture(p.colors);
    t.repeat.set(1 / (2 * p.size), 1 / (2 * p.size)); // the shape's own coordinates are metres
    t.offset.set(-p.origin[0] / (2 * p.size), p.origin[1] / (2 * p.size));
    return t;
  }, [p]);
  useEffect(() => () => (geo.dispose(), map.dispose()), [geo, map]);
  return (
    <mesh geometry={geo} rotation={[-Math.PI / 2, 0, 0]} position={[0, p.y, 0]} receiveShadow raycast={noRaycast}>
      <meshStandardMaterial map={map} roughness={0.5} />
    </mesh>
  );
}

function Bars({ p }: { p: Part & { t: 'bars' } }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dx = p.to[0] - p.from[0];
  const dz = p.to[1] - p.from[1];
  const len = Math.hypot(dx, dz);
  const ry = Math.atan2(-dz, dx);
  const upright = p.dir === 'v';
  const count = Math.max(1, Math.floor((upright ? len : p.y1 - p.y0) / p.pitch));
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(Y, ry);
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      if (upright) m.compose(new THREE.Vector3(p.from[0] + dx * f, (p.y0 + p.y1) / 2, p.from[1] + dz * f), q, new THREE.Vector3(p.bar, p.y1 - p.y0, p.bar * 0.7));
      else m.compose(new THREE.Vector3(p.from[0] + dx / 2, p.y0 + (p.y1 - p.y0) * f, p.from[1] + dz / 2), q, new THREE.Vector3(len, p.bar, p.bar * 0.7));
      ref.current!.setMatrixAt(i, m);
    }
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [p, count, dx, dz, len, ry, upright]);
  return (
    <instancedMesh ref={ref} key={count} args={[undefined, undefined, count]} castShadow receiveShadow raycast={noRaycast}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color={p.color} roughness={0.82} metalness={0.02} />
    </instancedMesh>
  );
}

export function SpaceModel({ model, inside, ghost, plan }: { model: Model; inside: boolean; ghost: boolean; plan: boolean }) {
  const textures = useMemo(() => {
    const loader = new THREE.TextureLoader();
    return Object.fromEntries(
      Object.entries(model.textures).map(([name, url]) => {
        const t = loader.load(url);
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
        return [name, t];
      }),
    );
  }, [model.textures]);
  useEffect(() => () => Object.values(textures).forEach((t) => t.dispose()), [textures]);
  const { welds, singles } = useMemo(() => build(model.parts), [model.parts]);
  useEffect(() => () => welds.forEach((w) => w.geometry.dispose()), [welds]);
  const noRoof = plan || (!inside && ghost);
  const dollhouse = !inside && ghost && !plan;

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.24, 0]} receiveShadow raycast={noRaycast}>
        <planeGeometry args={[600, 600]} />
        <meshStandardMaterial color="#9b968c" roughness={1} />
      </mesh>
      {welds.map((w, i) => (
        <Fading key={`${i}.${w.geometry.uuid}`} hide={w} active={dollhouse} noRoof={noRoof}>
          <mesh geometry={w.geometry} castShadow={!w.flat && !w.tex} receiveShadow raycast={noRaycast}>
            {w.tex ? (
              // a little of its own light where asked: the picture already carries the daylight it was filmed in
              <meshStandardMaterial map={textures[w.tex]} emissiveMap={textures[w.tex]} emissive="#ffffff" emissiveIntensity={w.glow} color={w.color} roughness={0.85} alphaTest={w.cut ? 0.5 : 0} />
            ) : w.color ? (
              <meshStandardMaterial color={w.color} emissive={w.color} emissiveIntensity={w.glow} roughness={0.82} metalness={0.02} side={THREE.DoubleSide} />
            ) : (
              <meshStandardMaterial vertexColors roughness={0.82} metalness={0.02} side={THREE.DoubleSide} />
            )}
          </mesh>
        </Fading>
      ))}
      {singles.map((s, i) => (
        <Fading key={i} hide={s} active={dollhouse} noRoof={noRoof}>
          <group matrix={s.matrix} matrixAutoUpdate={false}>
            {s.part.t === 'tiles' ? <Tiles p={s.part} /> : <Bars p={s.part} />}
          </group>
        </Fading>
      ))}
      {model.lights.map((at, i) => (
        <pointLight key={i} position={at} intensity={inside ? 5 : 1.5} distance={9} decay={2} color="#ffeccf" />
      ))}
    </group>
  );
}
