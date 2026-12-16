import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Blooms, type Bloom } from './flowers';
import { Lines, type V3 } from './parts';
import { rng } from './util';

// Building blocks for Indian decor: brass, clay, marigold, mango leaves, banana plants and hand-painted patterns.
// Everything is generated here; there are no model or image files.

const GOLD = '#c9a24d';

export function Brass({ color = GOLD }: { color?: string }) {
  return <meshStandardMaterial color={color} metalness={0.88} roughness={0.26} side={THREE.DoubleSide} />;
}

const lathes = new Map<string, THREE.LatheGeometry>();
/** A turned shape from [radius, height] pairs, built once. */
export function turned(key: string, profile: [number, number][], seg = 24) {
  let g = lathes.get(key);
  if (!g) lathes.set(key, (g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg)));
  return g;
}

/** A carved temple-style pillar of the given height, standing on y = 0. */
export function pillarGeometry(h: number) {
  return turned(
    `pillar${h.toFixed(2)}`,
    [
      [0, 0], [0.23, 0], [0.23, 0.08], [0.18, 0.11], [0.2, 0.17], [0.15, 0.23], [0.18, 0.3], [0.12, 0.38],
      [0.1, 0.46], [0.13, 0.5], [0.095, 0.56], [0.085, h * 0.5], [0.11, h * 0.52], [0.085, h * 0.54],
      [0.08, h - 0.55], [0.12, h - 0.5], [0.09, h - 0.44], [0.11, h - 0.36], [0.17, h - 0.24], [0.13, h - 0.18],
      [0.2, h - 0.1], [0.2, h], [0, h],
    ],
    24,
  );
}

// ---------- fire ----------

export function Flame({ p, s = 1 }: { p: V3; s?: number }) {
  return (
    <group position={p} scale={s}>
      <mesh position={[0, 0.045, 0]}>
        <coneGeometry args={[0.022, 0.09, 8]} />
        <meshBasicMaterial color="#ff9d1f" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.028, 0]}>
        <sphereGeometry args={[0.018, 8, 6]} />
        <meshBasicMaterial color="#fff1a8" toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.045, 0]}>
        <sphereGeometry args={[0.11, 10, 8]} />
        <meshBasicMaterial color="#ff9d1f" transparent opacity={0.09} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
}

export function Diya({ p }: { p: V3 }) {
  return (
    <group position={p}>
      <mesh geometry={turned('diya', [[0, 0], [0.04, 0.005], [0.075, 0.035], [0.066, 0.038], [0.035, 0.015], [0, 0.015]], 16)}>
        <meshStandardMaterial color="#a4512a" roughness={0.85} side={THREE.DoubleSide} />
      </mesh>
      <Flame p={[0.045, 0.02, 0]} s={0.75} />
    </group>
  );
}

/** A tall brass lamp (samai) with five wicks. */
export function BrassLamp({ p, h = 1.35 }: { p: V3; h?: number }) {
  const s = h / 1.35;
  return (
    <group position={p} scale={s}>
      <mesh
        castShadow
        geometry={turned('samai', [
          [0, 0], [0.19, 0], [0.19, 0.03], [0.09, 0.08], [0.05, 0.14], [0.075, 0.18], [0.035, 0.23], [0.025, 0.5],
          [0.055, 0.54], [0.025, 0.58], [0.022, 0.9], [0.06, 0.95], [0.025, 1.0], [0.02, 1.14], [0.14, 1.19],
          [0.15, 1.22], [0.05, 1.215], [0.03, 1.27], [0.045, 1.31], [0.012, 1.38], [0, 1.42],
        ])}
      >
        <Brass />
      </mesh>
      {Array.from({ length: 5 }, (_, i) => {
        const a = (i / 5) * Math.PI * 2;
        return <Flame key={i} p={[Math.cos(a) * 0.14, 1.22, Math.sin(a) * 0.14]} />;
      })}
    </group>
  );
}

// ---------- marigold ----------

/** Heads along a hanging curve between two points, in alternating bands of colour. */
export function swagBlooms(a: V3, b: V3, sag: number, r: number, seed: string, band = 5): Bloom[] {
  const rand = rng(seed);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + sag;
  const n = Math.max(3, Math.round(len / (r * 1.25)));
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return {
      x: a[0] + (b[0] - a[0]) * t + (rand() - 0.5) * r * 0.4,
      y: a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t) + (rand() - 0.5) * r * 0.4,
      z: a[2] + (b[2] - a[2]) * t + (rand() - 0.5) * r * 0.4,
      r: r * (0.9 + rand() * 0.2),
      kind: 'marigold' as const,
      ci: Math.floor(i / band) % 2,
      n: [rand() - 0.5, rand() - 0.5, 1] as V3,
    };
  });
}

/** Marigold strings hanging straight down from each of the points in `tops`. */
export function strandBlooms(tops: V3[], length: number, seed: string, r = 0.042): { blooms: Bloom[]; threads: number[] } {
  const rand = rng(seed);
  const blooms: Bloom[] = [];
  const threads: number[] = [];
  tops.forEach(([x, y, z], s) => {
    const len = length * (s % 2 ? 0.82 : 1);
    threads.push(x, y, z, x, y - len, z);
    const n = Math.max(1, Math.round(len / (r * 1.9)));
    for (let i = 0; i < n; i++)
      blooms.push({ x, y: y - (i + 0.5) * (len / n), z, r: r * (0.9 + rand() * 0.2), kind: 'marigold', ci: (Math.floor(i / 4) + s) % 2, n: [rand() - 0.5, rand() - 0.5, rand() < 0.5 ? 1 : -1] });
  });
  return { blooms, threads };
}

export function Strands({ tops, length, colors, seed, r }: { tops: V3[]; length: number; colors: string[]; seed: string; r?: number }) {
  const key = JSON.stringify(tops);
  const { blooms, threads } = useMemo(() => strandBlooms(JSON.parse(key) as V3[], length, seed, r), [key, length, seed, r]);
  return (
    <>
      <Lines pts={threads} color="#6c7a3a" />
      <Blooms blooms={blooms} colors={colors} />
    </>
  );
}

// ---------- mango-leaf toran ----------

export function MangoLeaves({ a, b, sag = 0, size = 0.2 }: { a: V3; b: V3; sag?: number; size?: number }) {
  const geo = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.quadraticCurveTo(0.26, -0.3, 0, -1);
    shape.quadraticCurveTo(-0.26, -0.3, 0, 0);
    const leaf = new THREE.ShapeGeometry(shape, 6);
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(2, Math.round(len / (size * 0.34)));
    const parts = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const g = leaf.clone();
      const s = size * (i % 2 ? 0.8 : 1);
      g.scale(s, s, s);
      g.rotateZ(Math.sin(i * 2.7) * 0.18);
      g.rotateY(Math.atan2(-(b[2] - a[2]), b[0] - a[0]) + Math.sin(i * 1.9) * 0.35);
      g.translate(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
      return g;
    });
    return mergeGeometries(parts)!;
  }, [a[0], a[1], a[2], b[0], b[1], b[2], sag, size]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial color="#3f7d2e" roughness={0.6} side={THREE.DoubleSide} />
    </mesh>
  );
}

// ---------- kalash: stacked pots with mango leaves and a coconut ----------

const potProfile: [number, number][] = [[0, 0], [0.1, 0], [0.17, 0.05], [0.2, 0.13], [0.18, 0.21], [0.1, 0.27], [0.085, 0.3], [0.12, 0.34], [0.1, 0.345], [0, 0.33]];

export function Kalash({ p, colors = [GOLD], pots = 3 }: { p: V3; colors?: string[]; pots?: number }) {
  let y = 0;
  const stack = Array.from({ length: pots }, (_, i) => {
    const s = 1 - i * 0.2;
    const at = y;
    y += 0.31 * s;
    return { s, at, color: colors[i % colors.length] };
  });
  const top = stack[stack.length - 1];
  return (
    <group position={p}>
      {stack.map((pot, i) => (
        <group key={i} position={[0, pot.at, 0]} scale={pot.s}>
          <mesh geometry={turned('pot', potProfile)} castShadow>
            <Brass color={pot.color} />
          </mesh>
          {[0.1, 0.19].map((h) => (
            <mesh key={h} position={[0, h, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[h === 0.1 ? 0.194 : 0.19, 0.008, 6, 32]} />
              <meshStandardMaterial color={i % 2 ? '#fff2cf' : '#a3112a'} roughness={0.5} />
            </mesh>
          ))}
        </group>
      ))}
      <group position={[0, y, 0]} scale={top.s}>
        {Array.from({ length: 7 }, (_, i) => {
          const a = (i / 7) * Math.PI * 2;
          return (
            <group key={i} rotation={[0, -a, 0]}>
              <mesh position={[0.11, 0.02, 0]} rotation={[0, 0, -1.15]} scale={[0.35, 1, 0.12]}>
                <sphereGeometry args={[0.11, 10, 8]} />
                <meshStandardMaterial color="#3f7d2e" roughness={0.6} />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, 0.09, 0]} scale={[0.8, 1.1, 0.8]} castShadow>
          <sphereGeometry args={[0.11, 16, 12]} />
          <meshStandardMaterial color="#8a5a2b" roughness={0.95} />
        </mesh>
      </group>
    </group>
  );
}

// ---------- banana plant ----------

let bananaLeaf: THREE.BufferGeometry | null = null;
/** One leaf of length 1, growing along +X, arching up and then drooping. Colour is in the vertices. */
function leafBlade() {
  if (bananaLeaf) return bananaLeaf;
  const g = new THREE.PlaneGeometry(1, 1, 18, 8);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col: number[] = [];
  const dark = new THREE.Color('#2f6b22');
  const light = new THREE.Color('#77b043');
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;
    const v = p.getY(i) * 2;
    // a narrow stalk, then a broad blade with a few natural tears
    const blade = u < 0.18 ? 0.02 : Math.sin(Math.PI * Math.min(1, (u - 0.18) / 0.82) ** 0.7) * 0.19;
    const tear = Math.abs(v) > 0.9 && Math.sin(u * 41 + v) > 0.6 ? 0.82 : 1;
    p.setXYZ(i, u * 0.95, Math.sin(u * 2.4) * 0.34 - Math.abs(v) * blade * 0.25, v * Math.max(0.012, blade) * tear);
    c.copy(dark).lerp(light, Math.max(0, 1 - Math.abs(v) * 2.2) * 0.8 + u * 0.2);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  bananaLeaf = g;
  return g;
}

export function BananaPlant({ p, seed, h = 2.2 }: { p: V3; seed: string; h?: number }) {
  const leaves = useMemo(() => {
    const rand = rng(seed);
    return Array.from({ length: 11 }, (_, i) => ({
      y: h * (0.42 + 0.5 * (i / 11)),
      turn: i * 2.399963 + rand() * 0.4,
      tilt: 0.25 + (i / 11) * 0.75 + rand() * 0.2,
      size: h * (0.55 - (i / 11) * 0.16) * (0.9 + rand() * 0.2),
    }));
  }, [seed, h]);
  return (
    <group position={p}>
      <mesh position={[0, h * 0.34, 0]} castShadow>
        <cylinderGeometry args={[h * 0.028, h * 0.05, h * 0.68, 12]} />
        <meshStandardMaterial color="#8aa84a" roughness={0.75} />
      </mesh>
      {leaves.map((l, i) => (
        <group key={i} position={[0, l.y, 0]} rotation={[0, l.turn, 0]}>
          <mesh geometry={leafBlade()} rotation={[0, 0, l.tilt]} scale={l.size} castShadow>
            <meshStandardMaterial vertexColors roughness={0.55} side={THREE.DoubleSide} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------- painted patterns ----------

const painted = new Map<string, THREE.CanvasTexture>();
function paint(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat: [number, number] = [1, 1]) {
  const full = `${key}|${repeat}`;
  let t = painted.get(full);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  painted.set(full, t);
  return t;
}

/** A ring of pointed petals around (0, 0). */
function petals(g: CanvasRenderingContext2D, count: number, inner: number, outer: number, fill: string, line: string, width: number) {
  const half = (Math.PI / count) * 0.96;
  for (let i = 0; i < count; i++) {
    g.save();
    g.rotate((i / count) * Math.PI * 2);
    g.beginPath();
    g.moveTo(inner, 0);
    g.bezierCurveTo(inner + (outer - inner) * 0.2, outer * Math.sin(half) * 0.9, outer * 0.85, outer * Math.sin(half) * 0.7, outer, 0);
    g.bezierCurveTo(outer * 0.85, -outer * Math.sin(half) * 0.7, inner + (outer - inner) * 0.2, -outer * Math.sin(half) * 0.9, inner, 0);
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = line;
    g.lineWidth = width;
    g.stroke();
    g.restore();
  }
}

function dots(g: CanvasRenderingContext2D, count: number, radius: number, size: number, color: string) {
  g.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    g.beginPath();
    g.arc(Math.cos(a) * radius, Math.sin(a) * radius, size, 0, Math.PI * 2);
    g.fill();
  }
}

function disc(g: CanvasRenderingContext2D, r: number, color: string) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
}

/** Coloured-powder floor art, transparent around the edge. */
export const rangoliTexture = (c1: string, c2: string, c3: string) =>
  paint(`rangoli|${c1}${c2}${c3}`, 1024, 1024, (g) => {
    g.translate(512, 512);
    const white = '#fffaf0';
    dots(g, 48, 495, 11, white);
    petals(g, 16, 300, 475, c1, white, 9);
    petals(g, 16, 300, 405, c2, white, 6);
    disc(g, 318, c3);
    dots(g, 36, 296, 9, white);
    petals(g, 8, 110, 285, c1, white, 9);
    g.rotate(Math.PI / 8);
    petals(g, 8, 110, 225, c2, white, 7);
    disc(g, 132, white);
    disc(g, 118, c3);
    petals(g, 8, 0, 108, c1, white, 6);
    disc(g, 38, c2);
    dots(g, 8, 62, 9, white);
    // the grain of the powder
    const rand = rng('powder');
    g.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 16000; i++) {
      g.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.12)';
      g.fillRect(rand() * 1024 - 512, rand() * 1024 - 512, 3, 3);
    }
  });

/** Carved lattice (jali) screen; one tile is about 35 cm. Gaps are transparent. */
export const jaliTexture = (color: string, w: number, h: number) =>
  paint(
    `jali|${color}`,
    256,
    256,
    (g) => {
      g.strokeStyle = color;
      g.lineWidth = 15;
      for (const x of [0, 128, 256])
        for (const y of [0, 128, 256]) {
          g.beginPath();
          g.arc(x, y, 90, 0, Math.PI * 2);
          g.stroke();
        }
      g.lineWidth = 11;
      for (const x of [64, 192])
        for (const y of [64, 192]) {
          g.save();
          g.translate(x, y);
          g.rotate(Math.PI / 4);
          g.strokeRect(-24, -24, 48, 48);
          g.restore();
        }
    },
    [Math.round((w / 0.35) * 2) / 2, Math.round((h / 0.35) * 2) / 2],
  );

/** A woven carpet (dari) with borders and medallions, painted to the size of the area. */
export function carpetTexture(field: string, trim: string, length: number, width: number) {
  const px = Math.min(160, 2048 / Math.max(length, width));
  const W = Math.round(length * px);
  const H = Math.round(width * px);
  return paint(`carpet|${field}${trim}|${W}x${H}`, W, H, (g) => {
    g.fillStyle = field;
    g.fillRect(0, 0, W, H);
    const m = px * 0.06;
    const band = (at: number, size: number, color: string) => {
      g.strokeStyle = color;
      g.lineWidth = size;
      g.strokeRect(at + size / 2, at + size / 2, W - at * 2 - size, H - at * 2 - size);
    };
    band(m, m, trim);
    band(m * 3, m * 3.4, '#3a1420');
    band(m * 7, m * 0.6, trim);
    const motif = (x: number, y: number, r: number) => {
      g.save();
      g.translate(x, y);
      petals(g, 8, r * 0.2, r, trim, '#3a1420', r * 0.05);
      disc(g, r * 0.3, field);
      disc(g, r * 0.16, trim);
      g.restore();
    };
    // a running motif inside the wide border, then a lattice of small ones across the field
    const edge = m * 4.7;
    for (let x = edge; x <= W - edge; x += px * 0.3) (motif(x, edge, m * 1.5), motif(x, H - edge, m * 1.5));
    for (let y = edge + px * 0.3; y <= H - edge - px * 0.2; y += px * 0.3) (motif(edge, y, m * 1.5), motif(W - edge, y, m * 1.5));
    g.globalAlpha = 0.55;
    for (let row = 0, y = m * 10; y < H - m * 9; y += px * 0.42, row++) for (let x = m * 10 + (row % 2) * px * 0.3; x < W - m * 9; x += px * 0.6) motif(x, y, px * 0.09);
    g.globalAlpha = 1;
    motif(W / 2, H / 2, Math.min(W, H) * 0.2);
  });
}

/** Gold brocade border, repeated along a platform skirt; one tile is 30 cm long. */
export const brocadeTexture = (base: string, length: number) =>
  paint(
    `brocade|${base}`,
    256,
    256,
    (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = GOLD;
      for (const [y, h] of [[10, 12], [30, 4], [222, 4], [234, 12]]) g.fillRect(0, y, 256, h);
      g.save();
      g.translate(128, 128);
      petals(g, 8, 14, 74, GOLD, '#fff1b8', 3);
      disc(g, 18, base);
      disc(g, 9, '#fff1b8');
      g.restore();
      for (const x of [0, 256]) {
        g.save();
        g.translate(x, 128);
        g.rotate(Math.PI / 4);
        g.fillRect(-20, -20, 40, 40);
        g.restore();
      }
    },
    [Math.max(1, Math.round(length / 0.3)), 1],
  );

// ---------- repeated soft things ----------

export interface Place {
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  ci?: number;
}

/** Cushions, bolsters and mattresses: one shape in many places and colours. */
export function Scatter({ geometry, places, colors, seat }: { geometry: THREE.BufferGeometry; places: Place[]; colors: string[]; seat?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const key = colors.join(',');
  useLayoutEffect(() => {
    const m = ref.current;
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const pal = key.split(',').map((c) => new THREE.Color(c));
    places.forEach((p, i) => {
      q.setFromEuler(e.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, 'YXZ'));
      m.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q, one));
      m.setColorAt(i, pal[(p.ci ?? 0) % pal.length]);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [places, key]);
  return (
    <instancedMesh key={places.length} ref={ref} args={[geometry, undefined, Math.max(1, places.length)]} count={places.length} castShadow receiveShadow userData={seat ? { seat: true } : undefined}>
      <meshPhysicalMaterial roughness={0.85} sheen={0.6} sheenRoughness={0.5} sheenColor="#ffffff" />
    </instancedMesh>
  );
}
