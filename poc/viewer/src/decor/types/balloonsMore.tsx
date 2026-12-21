import { useMemo } from 'react';
import { registerDecor, pColor, pNum, pSelect } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl, Lines, type Pt } from '../parts';
import { BalloonMass, FINISHES } from '../balloons';

// More balloon decorations. All of them live in the "Balloons" category of the palette.

const cols3 = (item: SceneItem) => [str(item, 'color1'), str(item, 'color2'), str(item, 'color3')];
const C3 = [pSelect('finish', 'Finish', FINISHES), pColor('color1', 'Colour 1', '#e63946'), pColor('color2', 'Colour 2', '#f1faee'), pColor('color3', 'Colour 3', '#ffb703')];

// ---------- balloon column (point) ----------

function columnPts(item: SceneItem): Pt[] {
  const H = num(item, 'height');
  const r = num(item, 'size');
  const per = Math.round(num(item, 'around'));
  const rand = rng(item.id);
  const rr = r * (per <= 3 ? 0.95 : per === 4 ? 1.1 : 1.35);
  const levels = Math.max(2, Math.floor(H / (r * 1.65)));
  const pts: Pt[] = [];
  for (let l = 0; l < levels; l++)
    for (let k = 0; k < per; k++) {
      const a = (k / per) * Math.PI * 2 + l * 0.5 * ((Math.PI * 2) / per);
      pts.push({ x: Math.cos(a) * rr, y: r * 1.15 + l * r * 1.65, z: Math.sin(a) * rr, r: r * (0.93 + rand() * 0.14), sy: 1.15, ci: (l + k) % 3 });
    }
  pts.push({ x: 0, y: r * 1.15 + levels * r * 1.65, z: 0, r: r * 1.15, sy: 1.15, ci: 0 });
  return pts;
}

registerDecor({
  id: 'balloonColumn',
  name: 'Balloon column',
  category: 'Balloons',
  blurb: 'Free-standing pillar of stacked balloons',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('height', 'Height', 1, 4.5, 0.1, 2.4, ' m'),
    pNum('size', 'Balloon radius', 0.12, 0.3, 0.01, 0.2, ' m'),
    pNum('around', 'Balloons per ring', 3, 6, 1, 4),
    ...C3,
  ],
  render: (item) => {
    const pts = columnPts(item);
    return (
      <group>
        <Cyl p={[0, 0.03, 0]} r={num(item, 'size') * 2.6} h={0.06} c="#2b2b2b" rough={0.5} />
        <BalloonMass pts={pts} colors={cols3(item)} finish={str(item, 'finish')} />
      </group>
    );
  },
  quote: (item) => [{ label: `Column, ${columnPts(item).length} balloons`, amount: 14 + columnPts(item).length * 0.4 }],
  summary: (item) => `${num(item, 'height').toFixed(1)} m tall, ${columnPts(item).length} balloons`,
});

// ---------- balloon bunch / floating cluster (point) ----------

function BunchView({ item }: { item: SceneItem }) {
  const { pts, strings } = useMemo(() => {
    const rand = rng(item.id);
    const n = Math.round(num(item, 'count'));
    const sp = num(item, 'spread');
    const H = num(item, 'height');
    const r = num(item, 'size');
    const pts: Pt[] = [];
    const strings: number[] = [];
    for (let i = 0; i < n; i++) {
      const th = rand() * Math.PI * 2;
      const rad = sp * Math.cbrt(rand());
      const x = Math.cos(th) * rad;
      const z = Math.sin(th) * rad;
      const y = H + (rand() - 0.4) * sp * 0.9;
      const rr = r * (0.88 + rand() * 0.28);
      pts.push({ x, y, z, r: rr, sy: 1.18 });
      strings.push(0, 0.14, 0, x * 0.96, y - rr * 1.15, z * 0.96);
    }
    return { pts, strings };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.params]);
  return (
    <group>
      <Cyl p={[0, 0.07, 0]} r={0.13} h={0.14} c="#3a3a3a" rough={0.5} />
      <Lines pts={strings} color="#d9d9d9" />
      <BalloonMass pts={pts} colors={cols3(item)} finish={str(item, 'finish')} />
    </group>
  );
}

registerDecor({
  id: 'balloonBunch',
  name: 'Balloon bunch',
  category: 'Balloons',
  blurb: 'Floating helium cluster tied to a weight',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('count', 'Balloons', 5, 40, 1, 16),
    pNum('height', 'Float height', 1.2, 3.2, 0.1, 2.2, ' m'),
    pNum('spread', 'Cluster spread', 0.3, 1.2, 0.05, 0.65, ' m'),
    pNum('size', 'Balloon radius', 0.12, 0.3, 0.01, 0.2, ' m'),
    ...C3,
  ],
  render: (item) => <BunchView item={item} />,
  quote: (item) => [{ label: `Helium bunch x ${Math.round(num(item, 'count'))}`, amount: 6 + Math.round(num(item, 'count')) * 0.9 }],
  summary: (item) => `${Math.round(num(item, 'count'))} balloons`,
});

// ---------- balloon wall (line) ----------

function wallPts(item: SceneItem): Pt[] {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const r = num(item, 'size');
  const rand = rng(item.id);
  const pal = 4;
  const rows = Math.max(1, Math.floor(H / (r * 1.75)));
  const cols = Math.max(1, Math.floor(L / (r * 1.95)));
  const pts: Pt[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++)
      pts.push({
        x: -L / 2 + ((i + 0.5 + (j % 2) * 0.5) * L) / (cols + 0.5),
        y: r * 1.1 + j * r * 1.75,
        z: (rand() - 0.5) * 0.08,
        r: r * (0.9 + rand() * 0.2),
        sy: 1.12,
        ci: Math.floor(rand() * pal),
      });
  return pts;
}

registerDecor({
  id: 'balloonWall',
  name: 'Balloon wall',
  category: 'Balloons',
  blurb: 'Dense backdrop panel in mixed colours',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [5, 0],
  params: [
    pNum('height', 'Height', 1.2, 4, 0.1, 2.6, ' m'),
    pNum('size', 'Balloon radius', 0.1, 0.3, 0.01, 0.17, ' m'),
    ...C3,
    pColor('color4', 'Accent colour', '#2a9d8f'),
  ],
  render: (item) => (
    <group>
      <Box p={[0, num(item, 'height') / 2, -num(item, 'size') * 0.7]} s={[Math.max(1, item.span[0]), num(item, 'height'), 0.05]} c="#1e1e22" />
      <BalloonMass pts={wallPts(item)} colors={[...cols3(item), str(item, 'color4')]} finish={str(item, 'finish')} />
    </group>
  ),
  quote: (item) => [{ label: `Balloon wall, ${wallPts(item).length} balloons`, amount: 40 + wallPts(item).length * 0.45 }],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall`,
});

// ---------- heart / ring (point) ----------

/** Evenly spaced points along a closed outline. */
function outline(shape: string, size: number, step: number): [number, number][] {
  const raw: [number, number][] = [];
  const N = 360;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * Math.PI * 2;
    if (shape === 'Heart') raw.push([((16 * Math.sin(t) ** 3) / 17) * (size / 2), ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17) * (size / 2)]);
    else raw.push([Math.cos(t) * (size / 2), Math.sin(t) * (size / 2)]);
  }
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const n = Math.max(6, Math.round(cum[cum.length - 1] / step));
  const out: [number, number][] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const d = (i / n) * cum[cum.length - 1];
    while (k < cum.length - 2 && cum[k + 1] < d) k++;
    const f = (d - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]);
    out.push([raw[k][0] + (raw[k + 1][0] - raw[k][0]) * f, raw[k][1] + (raw[k + 1][1] - raw[k][1]) * f]);
  }
  return out;
}

function shapePts(item: SceneItem): Pt[] {
  const size = num(item, 'size');
  const r = num(item, 'balloon');
  const rand = rng(item.id);
  const lift = 0.45 + size / 2;
  return outline(str(item, 'shape'), size, r * 1.75).map(([x, y], i) => ({ x, y: y + lift, z: (rand() - 0.5) * 0.06, r: r * (0.92 + rand() * 0.16), sy: 1.1, ci: i % 3 }));
}

registerDecor({
  id: 'balloonShape',
  name: 'Heart / ring',
  category: 'Balloons',
  blurb: 'Standing heart or ring photo backdrop',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pSelect('shape', 'Shape', ['Heart', 'Ring']),
    pNum('size', 'Size', 1.2, 3.4, 0.1, 2.2, ' m'),
    pNum('balloon', 'Balloon radius', 0.08, 0.25, 0.01, 0.14, ' m'),
    ...C3,
  ],
  render: (item) => {
    const bottom = 0.45; // the shape's lowest point sits 0.45 m above the floor, held by a thin post
    return (
      <group>
        <Cyl p={[0, 0.03, 0]} r={0.35} h={0.06} c="#2b2b2b" rough={0.5} />
        <Cyl p={[0, bottom / 2, 0]} r={0.03} h={bottom} c="#9b9b9b" m={0.7} rough={0.3} />
        <BalloonMass pts={shapePts(item)} colors={cols3(item)} finish={str(item, 'finish')} />
      </group>
    );
  },
  quote: (item) => [{ label: `${str(item, 'shape')} frame, ${shapePts(item).length} balloons`, amount: 55 + shapePts(item).length * 0.45 }],
  summary: (item) => `${str(item, 'shape')}, ${num(item, 'size').toFixed(1)} m, ${shapePts(item).length} balloons`,
});
