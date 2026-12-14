import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneItem } from '../scene/schema';

export const num = (item: SceneItem, key: string) => Number(item.params[key]);
export const str = (item: SceneItem, key: string) => String(item.params[key]);

// Demo currency. Real prices will come from each manager's own price list.
export const money = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

/** Small deterministic random generator, so a saved design always rebuilds identically. */
export function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

let chair: THREE.BufferGeometry | null = null;
/** One merged chair mesh (seat, back, four legs), about 0.45 m x 0.9 m. Front faces +Z. */
export function chairGeometry(): THREE.BufferGeometry {
  if (chair) return chair;
  const part = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return g;
  };
  chair = mergeGeometries([
    part(0.42, 0.05, 0.42, 0, 0.45, 0),
    part(0.42, 0.42, 0.04, 0, 0.68, -0.19),
    part(0.04, 0.43, 0.04, -0.18, 0.215, -0.18),
    part(0.04, 0.43, 0.04, 0.18, 0.215, -0.18),
    part(0.04, 0.43, 0.04, -0.18, 0.215, 0.18),
    part(0.04, 0.43, 0.04, 0.18, 0.215, 0.18),
  ])!;
  return chair;
}
