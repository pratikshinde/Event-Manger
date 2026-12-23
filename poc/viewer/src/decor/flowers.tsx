import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './util';

// Flower heads built petal by petal, plus leaves. Each kind is one shared shape drawn as an instanced mesh,
// so a wall of 300 roses is still a handful of draw calls. All shapes are generated here: no model downloads.

export type BloomKind = 'rose' | 'ruffle' | 'daisy' | 'marigold' | 'leaf' | 'filler';

export interface Bloom {
  x: number;
  y: number;
  z: number;
  /** radius of the head (or length of a leaf sprig) */
  r: number;
  kind: BloomKind;
  /** which colour of the palette */
  ci: number;
  /** direction the head faces (need not be normalised); up if left out */
  n?: [number, number, number];
}

// ---------- shapes (radius 1, facing +Y) ----------

interface PetalOpts {
  azimuth: number;
  /** where the petal starts: distance from the axis and height */
  r0: number;
  y0: number;
  length: number;
  width: number;
  /** angle above horizontal at the base, radians */
  lift: number;
  /** how far the tip bends back out, radians */
  curl: number;
  /** how much the sides fold up around the centre */
  cup: number;
  /** waviness of the edge */
  ruffle?: number;
  /** brightness at the base and at the tip */
  dark: number;
  light: number;
}

const U = 4;
const V = 3;

function petal(o: PetalOpts, segU = U, segV = V): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const ca = Math.cos(o.azimuth);
  const sa = Math.sin(o.azimuth);
  let r = o.r0;
  let y = o.y0;
  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const th = o.lift - o.curl * u * u * u;
    if (i > 0) {
      r += (Math.cos(th) * o.length) / segU;
      y += (Math.sin(th) * o.length) / segU;
    }
    // narrow at the base, broad and rounded towards the tip
    const prof = u < 0.7 ? 0.3 + 0.7 * Math.sin((u / 0.7) * (Math.PI / 2)) : Math.sqrt(Math.max(0, 1 - 0.8 * ((u - 0.7) / 0.3) ** 2));
    for (let j = 0; j <= segV; j++) {
      const v = (j / segV) * 2 - 1;
      const wave = o.ruffle ? Math.sin(v * 6 + o.azimuth * 5) * o.ruffle * u : 0;
      const up = o.cup * v * v * o.width * prof + wave;
      const rr = r - Math.sin(th) * up;
      const yy = y + Math.cos(th) * up;
      const side = v * o.width * prof * 0.5;
      pos.push(ca * rr - sa * side, yy, sa * rr + ca * side);
      // shaded deep inside the flower, lighter towards the rim
      const s = o.dark + (o.light - o.dark) * Math.min(1, u * 1.15) - (j === 0 || j === segV ? 0 : 0.06 * (1 - u));
      col.push(s, s, s);
      uv.push(j / segV, u);
    }
  }
  for (let i = 0; i < segU; i++)
    for (let j = 0; j < segV; j++) {
      const a = i * (segV + 1) + j;
      const b = a + segV + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const GOLDEN = 2.399963;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** set while building the low-detail copy used for small heads */
let coarse = false;

interface Shell {
  azimuth: number;
  /** half the angle the petal wraps around the flower, radians */
  wrap: number;
  /** how far out the petal reaches, and how high it starts and rises */
  reach: number;
  base: number;
  rise: number;
  /** how far the rim rolls back and down */
  roll: number;
  /** waviness of the rim */
  frill?: number;
  dark: number;
  light: number;
}

/** A petal as a slice of a cup: it curves round the flower's axis, so layers nest inside each other. */
function shell(o: Shell): THREE.BufferGeometry {
  const SU = coarse ? 4 : 7;
  const SV = coarse ? 4 : 6;
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= SU; i++) {
    const u = i / SU;
    const wide = o.wrap * (u < 0.65 ? 0.35 + 0.65 * Math.sin((u / 0.65) * (Math.PI / 2)) : 1 - 0.2 * ((u - 0.65) / 0.35) ** 2);
    for (let j = 0; j <= SV; j++) {
      const v = (j / SV) * 2 - 1;
      const ang = o.azimuth + v * wide;
      const tip = u ** 4;
      const frill = o.frill ? Math.sin(v * 9 + o.azimuth * 7) * o.frill * u * u : 0;
      // one edge sits just outside the other, which is what reads as a spiral
      const r = 0.03 + o.reach * Math.sin((u * Math.PI) / 2) ** 0.85 + v * 0.018 + o.roll * 0.45 * tip + frill * 0.5;
      // rounded top: the corners sit lower than the middle of the rim
      const y = o.base + o.rise * (1 - Math.cos((u * Math.PI) / 2)) ** 0.8 - o.roll * tip - 0.16 * v * v * u * u + frill;
      pos.push(Math.cos(ang) * r, y, Math.sin(ang) * r);
      // deep shadow at the heart of the flower, a bright lip on every petal
      const c = o.dark + (o.light - o.dark) * u ** 1.3 + (i === SU ? 0.1 : 0);
      col.push(c, c, c);
      uv.push(j / SV, u);
    }
  }
  for (let i = 0; i < SU; i++)
    for (let j = 0; j < SV; j++) {
      const a = i * (SV + 1) + j;
      const b = a + SV + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function layered(layers: Omit<Shell, 'azimuth'>[], counts: number[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let turn = 0;
  layers.forEach((layer, li) => {
    for (let i = 0; i < counts[li]; i++) parts.push(shell({ ...layer, azimuth: turn + (i / counts[li]) * Math.PI * 2 }));
    turn += 1.1;
  });
  return mergeGeometries(parts)!;
}

function rose(): THREE.BufferGeometry {
  return layered(
    [
      { wrap: 2.3, reach: 0.13, base: -0.05, rise: 0.5, roll: -0.03, dark: 0.3, light: 0.82 },
      { wrap: 1.55, reach: 0.3, base: -0.12, rise: 0.56, roll: 0, dark: 0.36, light: 0.92 },
      { wrap: 1.15, reach: 0.52, base: -0.17, rise: 0.54, roll: 0.05, dark: 0.45, light: 1.0 },
      { wrap: 0.95, reach: 0.75, base: -0.21, rise: 0.45, roll: 0.12, dark: 0.5, light: 1.05 },
      { wrap: 0.82, reach: 0.93, base: -0.24, rise: 0.3, roll: 0.16, dark: 0.55, light: 1.1 },
    ],
    [2, 3, 4, 5, 5],
  );
}

/** Carnation / peony: open layers with frilled rims. */
function ruffle(): THREE.BufferGeometry {
  return layered(
    [
      { wrap: 1.3, reach: 0.22, base: -0.06, rise: 0.46, roll: 0, frill: 0.07, dark: 0.45, light: 0.95 },
      { wrap: 0.85, reach: 0.5, base: -0.14, rise: 0.46, roll: 0.02, frill: 0.09, dark: 0.5, light: 1.02 },
      { wrap: 0.66, reach: 0.74, base: -0.19, rise: 0.36, roll: 0.07, frill: 0.09, dark: 0.55, light: 1.08 },
      { wrap: 0.55, reach: 0.94, base: -0.23, rise: 0.24, roll: 0.1, frill: 0.08, dark: 0.6, light: 1.12 },
    ],
    [4, 6, 8, 9],
  );
}

/** Marigold: a dense pom-pom of small frilled petals. */
function marigold(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const N = 36;
  for (let i = 0; i < N; i++) {
    const k = i / (N - 1);
    parts.push(
      petal({ azimuth: i * GOLDEN, r0: lerp(0.02, 0.48, k), y0: lerp(0.38, -0.2, k * k), length: 0.56, width: 0.5, lift: lerp(1.45, -0.1, k), curl: 0.3, cup: 0.35, ruffle: 0.09, dark: 0.55, light: 1.15 - 0.2 * (1 - k) }, 2, 2),
    );
  }
  return mergeGeometries(parts)!;
}

/** Gerbera / daisy: two rings of narrow petals around a dark centre. */
function daisy(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < 15; i++)
      parts.push(
        petal({ azimuth: (i / 15) * Math.PI * 2 + ring * 0.21, r0: 0.18, y0: ring * 0.05, length: 0.86 - ring * 0.2, width: 0.27, lift: 0.1 + ring * 0.28, curl: 0.3, cup: 0.3, dark: 0.6, light: 1.15 }, 5, 2),
      );
  const eye = new THREE.SphereGeometry(0.25, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  eye.scale(1, 0.55, 1);
  eye.translate(0, 0.04, 0);
  const p = eye.getAttribute('position');
  const col: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const s = 0.06 + ((i * 7919) % 11) * 0.012; // speckled, near black
    col.push(s, s, s);
  }
  eye.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  parts.push(eye);
  return mergeGeometries(parts)!;
}

/** Three pointed leaves folded along the midrib. */
function leaf(): THREE.BufferGeometry {
  const one = (azimuth: number, len: number, lift: number) => {
    const g = petal({ azimuth, r0: 0.05, y0: -0.05, length: len, width: len * 0.55, lift, curl: 0.9, cup: 0.45, dark: 0.55, light: 1.05 }, 5, 2);
    // pointed tip and a paler midrib
    const p = g.getAttribute('position');
    const c = g.getAttribute('color');
    for (let i = 0; i < p.count; i++) {
      const u = Math.floor(i / 3) / 5;
      const j = i % 3;
      if (j === 1) c.setXYZ(i, c.getX(i) * 1.35, c.getY(i) * 1.35, c.getZ(i) * 1.2);
      else if (u > 0.75) {
        const mid = i - j + 1;
        const t = (u - 0.75) / 0.25;
        p.setXYZ(i, lerp(p.getX(i), p.getX(mid), t), lerp(p.getY(i), p.getY(mid), t), lerp(p.getZ(i), p.getZ(mid), t));
      }
    }
    g.computeVertexNormals();
    return g;
  };
  return mergeGeometries([one(0, 1.5, 0.35), one(2.2, 1.25, 0.15), one(4.1, 1.35, 0.25)])!;
}

/** Baby's breath: a sprig of tiny buds. */
function filler(): THREE.BufferGeometry {
  const rand = rng('filler');
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const g = new THREE.IcosahedronGeometry(0.11 + rand() * 0.07, 0);
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand());
    g.translate(Math.cos(a) * d, rand() * 0.8, Math.sin(a) * d);
    (g.getAttribute('uv').array as Float32Array).fill(0.6); // a plain patch of the petal picture
    const n = g.getAttribute('position').count;
    const s = 0.85 + rand() * 0.3;
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(s), 3));
    g.setIndex([...Array(n).keys()]);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

const BUILD: Record<BloomKind, () => THREE.BufferGeometry> = { rose, ruffle, daisy, marigold, leaf, filler };
const cache = new Map<string, THREE.BufferGeometry>();
function geometry(kind: BloomKind, small: boolean) {
  const key = `${kind}:${small}`;
  let g = cache.get(key);
  if (!g) {
    coarse = small;
    cache.set(key, (g = BUILD[kind]()));
    coarse = false;
  }
  return g;
}

let petalMat: THREE.MeshPhysicalMaterial | null = null;

/** The surface of a petal, drawn once: fine veins fanning from the heart, a paler rim, a little freckling.
 *  The picture is near white, so the chosen flower colour stays the colour you see. */
function petalTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rand = rng('petal');
  const fade = g.createLinearGradient(0, size, 0, 0); // heart (bottom) to tip (top)
  fade.addColorStop(0, '#c9bbb6');
  fade.addColorStop(0.45, '#ece5e3');
  fade.addColorStop(1, '#ffffff');
  g.fillStyle = fade;
  g.fillRect(0, 0, size, size);
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const end = (i / 25) * size + (rand() - 0.5) * 8;
    g.strokeStyle = `rgba(105, 62, 70, ${0.07 + rand() * 0.1})`;
    g.lineWidth = 0.7 + rand() * 1.6;
    g.beginPath();
    g.moveTo(size / 2 + (rand() - 0.5) * 14, size);
    g.quadraticCurveTo((size / 2 + end) / 2 + (rand() - 0.5) * 22, size * 0.5, end, size * (rand() * 0.2));
    g.stroke();
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(120,80,80,0.07)';
    g.fillRect(rand() * size, rand() * size, 1.5, 1.5);
  }
  // the thin outer edge catches the light
  g.fillStyle = 'rgba(255,255,255,0.22)';
  g.fillRect(0, 0, 3, size);
  g.fillRect(size - 3, 0, 3, size);
  g.fillRect(0, 0, size, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Satin, two-sided, and lit a little from within, the way thin petals let light through (most at the edges). */
function material() {
  if (petalMat) return petalMat;
  petalMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, map: petalTexture(), roughness: 0.7, metalness: 0, sheen: 0.08, sheenRoughness: 0.7, sheenColor: '#ffffff', side: THREE.DoubleSide });
  petalMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.03 + 0.05 * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.0));',
    );
  };
  return petalMat;
}

// ---------- drawing ----------

const UP = new THREE.Vector3(0, 1, 0);

function Kind({ kind, items, colors, small }: { kind: BloomKind; items: Bloom[]; colors: string; small?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const m = ref.current;
    const rand = rng(kind + items.length);
    const q = new THREE.Quaternion();
    const spin = new THREE.Quaternion();
    const mx = new THREE.Matrix4();
    const n = new THREE.Vector3();
    const pal = colors.split(',').map((c) => new THREE.Color(c));
    const c = new THREE.Color();
    items.forEach((b, i) => {
      if (b.n) n.set(...b.n).normalize();
      else n.copy(UP);
      q.setFromUnitVectors(UP, n).multiply(spin.setFromAxisAngle(UP, rand() * Math.PI * 2));
      mx.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.r, b.r, b.r));
      m.setMatrixAt(i, mx);
      // no two real flowers or leaves are quite the same shade
      c.copy(pal[b.ci % pal.length]).offsetHSL((rand() - 0.5) * 0.025, (rand() - 0.5) * 0.08, (rand() - 0.5) * (kind === 'leaf' ? 0.14 : 0.07));
      m.setColorAt(i, c);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [items, colors, kind]);
  return <instancedMesh key={items.length} ref={ref} args={[geometry(kind, small || items[0].r < SMALL), material(), items.length]} castShadow={kind === 'leaf'} />;
}

/** A florist packs small heads into the gaps between the big ones. These are only for looks: nothing is priced. */
function fillers(blooms: Bloom[]): Bloom[] {
  const rand = rng('fill' + blooms.length);
  const out: Bloom[] = [];
  const n = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (const b of blooms) {
    if (b.kind === 'leaf' || b.kind === 'filler' || b.r < 0.05) continue;
    n.set(...(b.n ?? [0, 1, 0])).normalize();
    side.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).cross(n).normalize().multiplyScalar(b.r * 0.95);
    const back = b.r * 0.25;
    out.push({ ...b, x: b.x + side.x - n.x * back, y: Math.max(b.r * 0.3, b.y + side.y - n.y * back), z: b.z + side.z - n.z * back, r: b.r * (0.5 + rand() * 0.2) });
  }
  return out;
}

export function Blooms({ blooms, colors }: { blooms: Bloom[]; colors: string[] }) {
  const extra = useMemo(() => fillers(blooms), [blooms]);
  const extraGroups = useMemo(() => {
    const out = new Map<BloomKind, Bloom[]>();
    for (const b of extra) out.set(b.kind, [...(out.get(b.kind) ?? []), b]);
    return [...out];
  }, [extra]);
  const groups = useMemo(() => {
    const out = new Map<BloomKind, Bloom[]>();
    for (const b of blooms) out.set(b.kind, [...(out.get(b.kind) ?? []), b]);
    return [...out];
  }, [blooms]);
  const key = colors.join(',');
  return (
    <>
      {groups.map(([kind, items]) => (
        <Kind key={kind} kind={kind} items={items} colors={key} />
      ))}
      {extraGroups.map(([kind, items]) => (
        <Kind key={'fill' + kind} kind={kind} items={items} colors={key} small />
      ))}
    </>
  );
}

/** heads smaller than this are only ever seen as a cluster, so they get fewer triangles */
const SMALL = 0.085;

/** A florist's mix: mostly roses, some ruffled heads, the odd daisy. */
export const mixedKind = (roll: number): BloomKind => (roll < 0.66 ? 'rose' : roll < 0.9 ? 'ruffle' : 'daisy');
