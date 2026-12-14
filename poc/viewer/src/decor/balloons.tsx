import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { rng } from './util';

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

interface Props extends BalloonShape {
  density: number;
  size: number;
  spread: number;
  colors: string[];
  seed: string;
}

export function Balloons({ shape, length, height, sag, density, size, spread, colors, seed }: Props) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const colorKey = colors.join(',');

  const data = useMemo(() => {
    const s: BalloonShape = { shape, length, height, sag };
    const count = balloonCount(s, density);
    const rand = rng(seed);
    const palette = colorKey.split(',').map((c) => new THREE.Color(c));
    const matrices: THREE.Matrix4[] = [];
    const cols: THREE.Color[] = [];
    const q = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const t = (i + rand()) / count;
      const [x, y] = curveAt(s, t);
      const r = size * (0.85 + 0.3 * rand());
      const px = x + (rand() - 0.5) * 2 * spread;
      const py = Math.max(r, y + (rand() - 0.5) * 2 * spread);
      const pz = (rand() - 0.5) * 2 * spread;
      matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(r, r * 1.18, r)));
      cols.push(palette[Math.floor(rand() * palette.length)]);
    }
    return { count, matrices, cols };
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

  return (
    <instancedMesh key={data.count} ref={ref} args={[undefined, undefined, data.count]} castShadow>
      <sphereGeometry args={[1, 16, 12]} />
      <meshStandardMaterial roughness={0.25} metalness={0.05} />
    </instancedMesh>
  );
}
