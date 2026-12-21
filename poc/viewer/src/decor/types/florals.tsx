import { useMemo } from 'react';
import { registerDecor, pColor, pNum } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl, Lines, type Pt } from '../parts';
import { Blooms, mixedKind, type Bloom } from '../flowers';
import { curveAt, pathLength } from '../balloons';

// Flower decorations: real flower heads and leaves (see ../flowers), instanced so large pieces stay fast.
// The *Pts functions decide how many stems there are (and so the price); the *Blooms functions make them look right.

const flowerColors = (item: SceneItem) => [str(item, 'flower1'), str(item, 'flower2'), str(item, 'leaf')];
const FLOWER_PARAMS = [pColor('flower1', 'Flower colour 1', '#ff8fab'), pColor('flower2', 'Flower colour 2', '#fff0f3'), pColor('leaf', 'Foliage', '#3f7d3a')];

// ---------- floral arch (line) ----------

function archPts(item: SceneItem): Pt[] {
  const shape = { shape: 'arch' as const, length: Math.max(0.5, item.span[0]), height: num(item, 'height'), sag: 0 };
  const rand = rng(item.id);
  const n = Math.max(6, Math.round(pathLength(shape) * num(item, 'density')));
  const spread = num(item, 'thickness');
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + rand()) / n;
    const [x, y] = curveAt(shape, t);
    const leaf = rand() < 0.32;
    out.push({
      x: x + (rand() - 0.5) * spread,
      y: Math.max(0.05, y + (rand() - 0.5) * spread),
      z: (rand() - 0.5) * spread,
      r: leaf ? 0.07 + rand() * 0.05 : 0.08 + rand() * 0.08,
      ci: leaf ? 2 : rand() < 0.55 ? 0 : 1,
    });
  }
  return out;
}

registerDecor({
  id: 'floralArch',
  name: 'Floral arch',
  category: 'Florals',
  blurb: 'Arch of fresh flowers and foliage',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [3, 0],
  params: [
    pNum('height', 'Arch height', 1.8, 4.5, 0.1, 2.6, ' m'),
    pNum('thickness', 'Fullness', 0.15, 0.7, 0.01, 0.35, ' m'),
    pNum('density', 'Flowers per metre', 20, 120, 2, 60),
    ...FLOWER_PARAMS,
  ],
  render: (item) => <Blooms blooms={archBlooms(item)} colors={[...flowerColors(item), '#f6f4ea']} />,
  quote: (item) => [
    { label: `Arch frame, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * 30 },
    { label: `Fresh flowers x ${archPts(item).length}`, amount: archPts(item).length * 0.9 },
  ],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall`,
});

function archBlooms(item: SceneItem): Bloom[] {
  const shape = { shape: 'arch' as const, length: Math.max(0.5, item.span[0]), height: num(item, 'height'), sag: 0 };
  const rand = rng(item.id + 'dress');
  const spread = num(item, 'thickness');
  const out: Bloom[] = [];
  for (const p of archPts(item)) {
    // each head looks away from the middle of the bouquet rope, mostly to the front or back
    const t = Math.acos(Math.max(-1, Math.min(1, (-2 * p.x) / shape.length))) / Math.PI;
    const [cx, cy] = curveAt(shape, t);
    const n: [number, number, number] = [(p.x - cx) * 2, (p.y - cy) * 2, p.z + (p.z >= 0 ? spread : -spread) * 0.6];
    if (p.ci === 2) out.push({ x: p.x, y: p.y, z: p.z, r: p.r * 1.15, kind: 'leaf', ci: 2, n });
    else out.push({ x: p.x, y: p.y, z: p.z, r: p.r * 0.95, kind: mixedKind(rand()), ci: p.ci ?? 0, n });
  }
  // greenery and baby's breath tucked between the heads
  const extra = Math.round(out.length * 1.1);
  for (let i = 0; i < extra; i++) {
    const [x, y] = curveAt(shape, (i + rand()) / extra);
    const n: [number, number, number] = [(rand() - 0.5) * 1.5, (rand() - 0.5) * 1.5, rand() - 0.5];
    const small = i % 5 === 0;
    out.push({
      x: x + (rand() - 0.5) * spread * 0.9,
      y: Math.max(0.05, y + (rand() - 0.5) * spread * 0.9),
      z: (rand() - 0.5) * spread * 0.7,
      r: small ? 0.07 : 0.07 + rand() * 0.05,
      kind: small ? 'filler' : 'leaf',
      ci: small ? 3 : 2,
      n,
    });
  }
  return out;
}

// ---------- floral wall (line) ----------

function wallBlooms(item: SceneItem): Bloom[] {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const sp = num(item, 'spacing');
  const rand = rng(item.id);
  const cols = Math.max(2, Math.round(L / sp));
  const rows = Math.max(2, Math.round(H / sp));
  const out: Bloom[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x = -L / 2 + ((i + 0.5 + (j % 2) * 0.4) * L) / (cols + 0.4) + (rand() - 0.5) * sp * 0.3;
      const y = ((j + 0.5) * H) / rows + (rand() - 0.5) * sp * 0.3;
      const n: [number, number, number] = [(rand() - 0.5) * 0.45, (rand() - 0.5) * 0.45, 1];
      const green = rand() < 0.16;
      out.push({ x, y, z: 0.035 + ((i + j) % 2) * 0.05 + rand() * 0.015, r: sp * (green ? 0.7 : 0.58 + rand() * 0.1), kind: green ? 'leaf' : mixedKind(rand()), ci: green ? 2 : rand() < 0.55 ? 0 : 1, n });
      // foliage behind, so no backing board shows through
      out.push({ x: x + sp * 0.45, y: y + sp * 0.4, z: 0.015, r: sp * (0.55 + rand() * 0.2), kind: 'leaf', ci: 2, n: [0, 0, 1] });
      if (rand() < 0.14) out.push({ x: x - sp * 0.4, y: y + sp * 0.35, z: 0.07, r: sp * 0.42, kind: 'filler', ci: 3, n: [0, 0, 1] });
    }
  return out;
}

registerDecor({
  id: 'floralWall',
  name: 'Floral wall',
  category: 'Florals',
  blurb: 'Dense flower backdrop panel',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [4, 0],
  params: [pNum('height', 'Height', 1.2, 4, 0.1, 2.5, ' m'), pNum('spacing', 'Bloom size / spacing', 0.12, 0.3, 0.01, 0.18, ' m'), ...FLOWER_PARAMS],
  render: (item) => (
    <group>
      <Box p={[0, num(item, 'height') / 2, -0.03]} s={[Math.max(1, item.span[0]) + 0.02, num(item, 'height'), 0.05]} c="#35602f" r={0.95} />
      <Blooms blooms={wallBlooms(item)} colors={[...flowerColors(item), '#f6f4ea']} />
    </group>
  ),
  quote: (item) => {
    const a = item.span[0] * num(item, 'height');
    return [{ label: `Floral wall, ${a.toFixed(1)} m²`, amount: a * 85 }];
  },
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall`,
});

// ---------- flower stand (point) ----------

function StandView({ item }: { item: SceneItem }) {
  const h = num(item, 'height');
  const R = num(item, 'size');
  const blooms = useMemo<Bloom[]>(() => {
    const rand = rng(item.id);
    const out: Bloom[] = [];
    const dome = (i: number, count: number, rad: number, kind: Bloom['kind'], size: number, ci: number) => {
      // spread evenly over the top of a ball
      const a = i * 2.399963 + rand() * 0.4;
      const up = 1 - (i + 0.5) / count;
      const flat = Math.sqrt(1 - up * up);
      const n: [number, number, number] = [Math.cos(a) * flat, up + 0.15, Math.sin(a) * flat];
      out.push({ x: n[0] * rad, y: h + 0.14 + up * rad * 0.85, z: n[2] * rad, r: size, kind, ci, n });
    };
    for (let i = 0; i < 46; i++) dome(i, 46, R * 0.78, mixedKind(rand()), R * (0.19 + rand() * 0.07), rand() < 0.5 ? 0 : 1);
    for (let i = 0; i < 40; i++) dome(i, 40, R * 0.72, 'leaf', R * (0.2 + rand() * 0.08), 2);
    for (let i = 0; i < 14; i++) dome(i, 14, R * 0.95, 'filler', R * 0.13, 3);
    // a few trailing sprigs over the rim
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      out.push({ x: Math.cos(a) * R * 0.7, y: h + 0.02 - rand() * 0.14, z: Math.sin(a) * R * 0.7, r: R * 0.22, kind: 'leaf', ci: 2, n: [Math.cos(a), -0.6, Math.sin(a)] });
    }
    return out;
  }, [item.id, h, R]);
  return (
    <group>
      <Cyl p={[0, 0.03, 0]} r={0.22} h={0.06} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Cyl p={[0, h / 2, 0]} r={0.05} h={h} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Cyl p={[0, h, 0]} r={0.12} rt={0.28} h={0.14} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Blooms blooms={blooms} colors={[...flowerColors(item), '#f6f4ea']} />
    </group>
  );
}

registerDecor({
  id: 'flowerStand',
  name: 'Flower stand',
  category: 'Florals',
  blurb: 'Pedestal with a flower bouquet, for aisles',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('height', 'Stand height', 0.6, 1.6, 0.05, 1.1, ' m'),
    pNum('size', 'Bouquet radius', 0.25, 0.6, 0.01, 0.4, ' m'),
    pColor('standColor', 'Stand', '#c9a24d'),
    ...FLOWER_PARAMS,
  ],
  render: (item) => <StandView item={item} />,
  quote: () => [{ label: 'Flower stand with bouquet', amount: 55 }],
  summary: (item) => `${num(item, 'height').toFixed(2)} m stand`,
});

// ---------- hanging garland curtain (line) ----------

function curtainBlooms(item: SceneItem): { blooms: Bloom[]; strings: number[] } {
  const rand = rng(item.id + 'dress');
  const H = num(item, 'height');
  const blooms: Bloom[] = [];
  const bottom = new Map<string, number>();
  for (const p of curtainPts(item)) {
    const n: [number, number, number] = [(rand() - 0.5) * 1.6, (rand() - 0.3) * 0.8, rand() < 0.5 ? 1 : -1];
    blooms.push({ x: p.x, y: p.y, z: p.z, r: p.r * 1.02, kind: 'marigold', ci: p.ci ?? 0, n });
    const key = p.x.toFixed(1);
    bottom.set(key, Math.min(bottom.get(key) ?? H, p.y));
    // a mango-leaf tuft now and then
    if (rand() < 0.07) blooms.push({ x: p.x, y: p.y - 0.035, z: p.z, r: 0.06, kind: 'leaf', ci: 2, n: [0, -1, 0] });
  }
  const strings: number[] = [];
  for (const [x, y] of bottom) strings.push(Number(x), H, 0, Number(x), y, 0);
  return { blooms, strings };
}

function CurtainView({ item }: { item: SceneItem }) {
  const { blooms, strings } = useMemo(() => curtainBlooms(item), [item]);
  return (
    <group>
      <Box p={[0, num(item, 'height') + 0.03, 0]} s={[Math.max(1, item.span[0]) + 0.1, 0.05, 0.05]} c="#6a4a2a" r={0.7} />
      <Lines pts={strings} color="#8a7a52" />
      <Blooms blooms={blooms} colors={[str(item, 'flower1'), str(item, 'flower2'), '#3f7d3a']} />
    </group>
  );
}

function curtainPts(item: SceneItem): Pt[] {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const len = num(item, 'strandLength');
  const gap = num(item, 'gap');
  const rand = rng(item.id);
  const strands = Math.max(2, Math.floor(L / gap) + 1);
  const out: Pt[] = [];
  for (let s = 0; s < strands; s++) {
    const x = -L / 2 + (s * L) / (strands - 1);
    const n = Math.floor(len / 0.075);
    for (let k = 0; k < n; k++)
      out.push({ x: x + (rand() - 0.5) * 0.02, y: H - k * 0.075 - 0.04, z: (rand() - 0.5) * 0.03, r: 0.05 + rand() * 0.02, sy: 0.85, ci: rand() < 0.65 ? 0 : 1 });
  }
  return out;
}

registerDecor({
  id: 'garlandCurtain',
  name: 'Marigold curtain',
  category: 'Florals',
  blurb: 'Hanging strands of marigold flowers',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [5, 0],
  params: [
    pNum('height', 'Hanging from', 1.5, 5, 0.1, 3, ' m'),
    pNum('strandLength', 'Strand length', 0.8, 3.5, 0.1, 2.2, ' m'),
    pNum('gap', 'Gap between strands', 0.12, 0.5, 0.01, 0.2, ' m'),
    pColor('flower1', 'Marigold', '#ff8f1f'),
    pColor('flower2', 'Yellow', '#ffc61a'),
  ],
  render: (item) => <CurtainView item={item} />,
  quote: (item) => [{ label: `Marigold strands x ${Math.max(2, Math.floor(Math.max(1, item.span[0]) / num(item, 'gap')) + 1)}`, amount: Math.max(2, Math.floor(Math.max(1, item.span[0]) / num(item, 'gap')) + 1) * 3.2 }],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, strands ${num(item, 'strandLength').toFixed(1)} m`,
});
