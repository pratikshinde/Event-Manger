import { useMemo } from 'react';
import { registerDecor, pColor, pNum } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl, Mass, type Pt } from '../parts';
import { curveAt, pathLength } from '../balloons';

// Flower decorations: all drawn as low-poly instanced blooms (one draw call each).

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
  render: (item) => <Mass pts={archPts(item)} colors={flowerColors(item)} low rough={0.85} metal={0} />,
  quote: (item) => [
    { label: `Arch frame, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * 30 },
    { label: `Fresh flowers x ${archPts(item).length}`, amount: archPts(item).length * 0.9 },
  ],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall`,
});

// ---------- floral wall (line) ----------

function wallPts(item: SceneItem): Pt[] {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const sp = num(item, 'spacing');
  const rand = rng(item.id);
  const cols = Math.max(2, Math.round(L / sp));
  const rows = Math.max(2, Math.round(H / sp));
  const out: Pt[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const leaf = rand() < 0.22;
      out.push({
        x: -L / 2 + ((i + 0.5 + (j % 2) * 0.4) * L) / (cols + 0.4) + (rand() - 0.5) * sp * 0.3,
        y: ((j + 0.5) * H) / rows + (rand() - 0.5) * sp * 0.3,
        z: rand() * 0.07,
        r: sp * (leaf ? 0.55 : 0.62 + rand() * 0.25),
        ci: leaf ? 2 : rand() < 0.55 ? 0 : 1,
      });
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
      <Box p={[0, num(item, 'height') / 2, -0.02]} s={[Math.max(1, item.span[0]) + 0.1, num(item, 'height') + 0.1, 0.05]} c="#2f5d34" r={0.95} />
      <Mass pts={wallPts(item)} colors={flowerColors(item)} low rough={0.85} metal={0} />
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
  const pts = useMemo<Pt[]>(() => {
    const rand = rng(item.id);
    const out: Pt[] = [];
    for (let i = 0; i < 90; i++) {
      const a = rand() * Math.PI * 2;
      const e = Math.acos(rand());
      const rad = R * (0.55 + 0.45 * rand());
      const leaf = rand() < 0.3;
      out.push({ x: Math.sin(e) * Math.cos(a) * rad, y: h + 0.1 + Math.cos(e) * rad * 0.8, z: Math.sin(e) * Math.sin(a) * rad, r: leaf ? 0.06 : 0.07 + rand() * 0.06, ci: leaf ? 2 : rand() < 0.5 ? 0 : 1 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, h, R]);
  return (
    <group>
      <Cyl p={[0, 0.03, 0]} r={0.22} h={0.06} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Cyl p={[0, h / 2, 0]} r={0.05} h={h} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Cyl p={[0, h, 0]} r={0.12} rt={0.28} h={0.14} c={str(item, 'standColor')} m={0.6} rough={0.35} />
      <Mass pts={pts} colors={flowerColors(item)} low rough={0.85} metal={0} />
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
  render: (item) => (
    <group>
      <Box p={[0, num(item, 'height') + 0.03, 0]} s={[Math.max(1, item.span[0]) + 0.1, 0.05, 0.05]} c="#6a4a2a" r={0.7} />
      <Mass pts={curtainPts(item)} colors={[str(item, 'flower1'), str(item, 'flower2')]} low rough={0.9} metal={0} />
    </group>
  ),
  quote: (item) => [{ label: `Marigold strands x ${Math.max(2, Math.floor(Math.max(1, item.span[0]) / num(item, 'gap')) + 1)}`, amount: Math.max(2, Math.floor(Math.max(1, item.span[0]) / num(item, 'gap')) + 1) * 3.2 }],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, strands ${num(item, 'strandLength').toFixed(1)} m`,
});
