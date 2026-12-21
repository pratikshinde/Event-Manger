import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { rng } from './util';
import type { Pt } from './parts';

// Balloon arrangements are generated from a curve + a few numbers, then drawn as ONE instanced mesh.
// That keeps a 400-balloon arch to a single draw call and a few bytes in the saved design.

export interface BalloonShape {
  shape: 'arch' | 'garland';
  length: number;
  height: number;
  sag: number;
}

export function curveAt(s: BalloonShape, t: number): [number, number, number] {
  if (s.shape === 'arch') {
    const th = Math.PI * t;
    return [-Math.cos(th) * (s.length / 2), Math.sin(th) * s.height, 0];
  }
  return [-s.length / 2 + s.length * t, s.height - s.sag * 4 * t * (1 - t), 0];
}

export function pathLength(s: BalloonShape): number {
  let len = 0;
  let prev = curveAt(s, 0);
  for (let i = 1; i <= 64; i++) {
    const p = curveAt(s, i / 64);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  return len;
}

export const balloonCount = (s: BalloonShape, density: number) =>
  Math.max(1, Math.round(pathLength(s) * density));

export const FINISHES = ['Glossy', 'Matte', 'Pearl', 'Chrome', 'Clear'];

const FINISH: Record<string, THREE.MeshPhysicalMaterialParameters> = {
  Glossy: { roughness: 0.34, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.05, sheen: 0.25, sheenRoughness: 0.45, envMapIntensity: 1.1 },
  Matte: { roughness: 0.72, metalness: 0, clearcoat: 0, sheen: 0.35, sheenRoughness: 0.6, envMapIntensity: 0.8 },
  Pearl: { roughness: 0.24, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.18, iridescence: 0.6, iridescenceIOR: 1.35, envMapIntensity: 1.3 },
  Chrome: { roughness: 0.14, metalness: 1, clearcoat: 0.4, envMapIntensity: 2.4 },
  Clear: { roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.42, depthWrite: false, envMapIntensity: 2.2 },
};

let shape: THREE.BufferGeometry | null = null;
const mats = new Map<string, THREE.MeshPhysicalMaterial>();
/** A latex balloon: slightly pear-shaped, with its knot underneath. Radius 1. */
function latex(finish = 'Glossy') {
  if (!shape) {
    const profile = [
      [0, -1.2], [0.1, -1.19], [0.055, -1.11], [0.04, -1.05], // tied neck and knot
      [0.2, -0.98], [0.45, -0.87], [0.68, -0.69], [0.86, -0.45], [0.97, -0.17], [1, 0.12],
      [0.95, 0.42], [0.82, 0.66], [0.6, 0.85], [0.33, 0.96], [0, 1],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    shape = new THREE.LatheGeometry(profile, 32);
    // latex is thick and deep in colour at the neck, where it is barely stretched, and paler over the crown
    const at = shape.getAttribute('position');
    const tone = new Float32Array(at.count * 3);
    for (let i = 0; i < at.count; i++) {
      const y = at.getY(i);
      tone.fill(y < -1.04 ? 0.62 : 0.8 + 0.26 * Math.min(1, (y + 1.04) / 1.7), i * 3, i * 3 + 3);
    }
    shape.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  }
  let mat = mats.get(finish);
  if (!mat) {
    mat = new THREE.MeshPhysicalMaterial({ ...(FINISH[finish] ?? FINISH.Glossy), vertexColors: true });
    // stretched latex lets a little light through, so the shaded side is never dead
    if (finish !== 'Chrome')
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.04 + 0.16 * pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5));',
        );
      };
    mats.set(finish, mat);
  }
  return { geo: shape, mat };
}

/** Real balloons press against each other; they do not pass through one another. Push overlapping ones apart. */
function settle(pos: THREE.Vector3[], radius: number[]) {
  const home = pos.map((p) => p.clone());
  const d = new THREE.Vector3();
  for (let pass = 0; pass < 14; pass++) {
    for (let i = 0; i < pos.length; i++)
      for (let j = i + 1; j < pos.length; j++) {
        const min = (radius[i] + radius[j]) * 0.9; // a little squash where they touch
        d.subVectors(pos[j], pos[i]);
        const len2 = d.lengthSq();
        if (len2 >= min * min || len2 === 0) continue;
        const len = Math.sqrt(len2);
        d.multiplyScalar(((min - len) / len) * 0.5);
        // the smaller one gives way more
        const wi = radius[j] / (radius[i] + radius[j]);
        pos[i].addScaledVector(d, -2 * wi * 0.8);
        pos[j].addScaledVector(d, 2 * (1 - wi) * 0.8);
      }
    // stay on the frame and above the floor
    for (let i = 0; i < pos.length; i++) {
      pos[i].lerp(home[i], 0.04);
      pos[i].y = Math.max(radius[i], pos[i].y);
    }
  }
}

/** Balloons at given places (columns, walls, hearts, gates). */
export function BalloonMass({ pts, colors, finish }: { pts: Pt[]; colors: string[]; finish?: string }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const colorKey = colors.join(',');
  const { geo, mat } = latex(finish);
  useLayoutEffect(() => {
    const m = ref.current;
    const rand = rng(colorKey + pts.length);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const mx = new THREE.Matrix4();
    const pal = colorKey.split(',').map((c) => new THREE.Color(c));
    const c = new THREE.Color();
    pts.forEach((p, i) => {
      // no balloon hangs quite straight
      q.setFromEuler(e.set((rand() - 0.5) * 0.6, rand() * Math.PI * 2, (rand() - 0.5) * 0.6));
      mx.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.r * 1.03, p.r * (p.sy ?? 1.15), p.r * 1.03));
      m.setMatrixAt(i, mx);
      m.setColorAt(i, c.copy(pal[(p.ci ?? i) % pal.length]).offsetHSL(0, 0, (rand() - 0.5) * 0.05));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [pts, colorKey]);
  return <instancedMesh key={pts.length} ref={ref} args={[geo, mat, Math.max(1, pts.length)]} count={pts.length} castShadow />;
}

interface Props extends BalloonShape {
  density: number;
  size: number;
  spread: number;
  colors: string[];
  seed: string;
  finish?: string;
}

export function Balloons({ shape, length, height, sag, density, size, spread, colors, seed, finish }: Props) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const colorKey = colors.join(',');

  const data = useMemo(() => {
    const s: BalloonShape = { shape, length, height, sag };
    const count = balloonCount(s, density);
    const rand = rng(seed);
    const palette = colorKey.split(',').map((c) => new THREE.Color(c));
    const at: THREE.Vector3[] = [];
    const radius: number[] = [];
    const turns: THREE.Quaternion[] = [];
    const cols: THREE.Color[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let i = 0; i < count; i++) {
      const t = (i + rand()) / count;
      const [x, y] = curveAt(s, t);
      // an organic arrangement mixes sizes: some small fillers, a few big ones
      const mix = rand();
      const r = size * (mix < 0.22 ? 0.62 + 0.12 * rand() : mix > 0.85 ? 1.2 + 0.15 * rand() : 0.88 + 0.22 * rand());
      const px = x + (rand() - 0.5) * 2 * spread;
      const py = Math.max(r, y + (rand() - 0.5) * 2 * spread);
      const pz = (rand() - 0.5) * 2 * spread;
      // tied in clusters, so they point every way
      q.setFromEuler(e.set((rand() - 0.5) * 2.4, rand() * Math.PI * 2, (rand() - 0.5) * 2.4));
      at.push(new THREE.Vector3(px, py, pz));
      radius.push(r);
      turns.push(q.clone());
      cols.push(palette[Math.floor(rand() * palette.length)]);
    }
    // small accent balloons tucked into the gaps, as a decorator would; they are not priced
    const fillers = Math.round(count * 0.9);
    for (let i = 0; i < fillers; i++) {
      const t = (i + rand()) / fillers;
      const [x, y] = curveAt(s, t);
      const r = size * (0.42 + 0.22 * rand());
      const a = rand() * Math.PI * 2;
      const d = spread * (0.7 + 0.5 * rand()) + size * 0.35;
      // ring them around the curve so they show on the outside
      const px = x + Math.cos(a) * d * (shape === 'arch' ? Math.abs(Math.cos(Math.PI * t)) : 0.3);
      const py = Math.max(r, y + Math.cos(a) * d * (shape === 'arch' ? Math.sin(Math.PI * t) : 1));
      q.setFromEuler(e.set((rand() - 0.5) * 2.4, rand() * Math.PI * 2, (rand() - 0.5) * 2.4));
      at.push(new THREE.Vector3(px, py, Math.sin(a) * d));
      radius.push(r);
      turns.push(q.clone());
      cols.push(palette[Math.floor(rand() * palette.length)]);
    }
    settle(at, radius);
    const matrices = at.map((p, i) => {
      const long = 1.06 + 0.2 * rand();
      return new THREE.Matrix4().compose(p, turns[i], new THREE.Vector3(radius[i] * 1.02, radius[i] * long, radius[i] * 0.98));
    });
    // curled ribbon tails, as balloon decorators leave them
    const ribbons: { geo: THREE.TubeGeometry; color: THREE.Color }[] = [];
    const tails = Math.max(4, Math.round(pathLength(s) * 2.2));
    for (let i = 0; i < tails; i++) {
      const k = Math.floor(rand() * count);
      const from = at[k];
      const drop = Math.min(from.y - radius[k] - 0.02, 0.25 + 0.4 * rand());
      if (drop < 0.12) continue;
      const phase = rand() * Math.PI * 2;
      const pts = Array.from({ length: 40 }, (_, j) => {
        const u = j / 39;
        const turn = phase + u * Math.PI * 9;
        const wide = 0.022 * Math.min(1, u * 4);
        return new THREE.Vector3(from.x + Math.cos(turn) * wide, from.y - radius[k] - u * drop, from.z + radius[k] * 0.5 + Math.sin(turn) * wide);
      });
      ribbons.push({ geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.0035, 4), color: cols[k] });
    }
    return { total: count + fillers, matrices, cols, ribbons };
  }, [shape, length, height, sag, density, size, spread, colorKey, seed]);

  useLayoutEffect(() => {
    const m = ref.current;
    data.matrices.forEach((mx, i) => {
      m.setMatrixAt(i, mx);
      m.setColorAt(i, data.cols[i]);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [data]);

  useEffect(() => () => data.ribbons.forEach((r) => r.geo.dispose()), [data]);

  return (
    <>
      <instancedMesh key={data.total} ref={ref} args={[latex(finish).geo, latex(finish).mat, data.total]} castShadow />
      {data.ribbons.map((r, i) => (
        <mesh key={i} geometry={r.geo}>
          <meshStandardMaterial color={r.color} roughness={0.35} metalness={0.35} />
        </mesh>
      ))}
    </>
  );
}
