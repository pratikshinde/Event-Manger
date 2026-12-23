import type { SceneItem } from '../scene/schema';

export const num = (item: SceneItem, key: string) => Number(item.params[key]);
export const str = (item: SceneItem, key: string) => String(item.params[key]);

/** Rupees, grouped the Indian way (₹1,25,000). The rates come from the price list (src/pricing). */
export const money = (n: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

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
