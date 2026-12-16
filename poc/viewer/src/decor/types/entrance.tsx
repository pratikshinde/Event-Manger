import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { registerDecor, pColor, pNum, pSelect, pText } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl, Lines, Mass, sagLine, type Pt, type V3 } from '../parts';
import { BalloonMass } from '../balloons';
import { Blooms, mixedKind, type Bloom } from '../flowers';
import { textTexture } from '../../editor/textures';

// Entrance and outdoor decor: what guests meet before they reach the hall.

// ---------- red carpet (line) ----------

function carpetPosts(item: SceneItem) {
  const L = Math.max(1, item.span[0]);
  const n = Math.max(2, Math.floor(L / 2) + 1);
  return Array.from({ length: n }, (_, i) => -L / 2 + (i * L) / (n - 1));
}

registerDecor({
  id: 'redCarpet',
  name: 'Red carpet',
  category: 'Entrance & Outdoor',
  blurb: 'Carpet runner with gold posts and rope',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [10, 0],
  params: [
    pNum('width', 'Width', 1, 3.5, 0.1, 1.8, ' m'),
    pSelect('posts', 'Posts and rope', ['With posts', 'No posts']),
    pColor('color', 'Carpet', '#a3112a'),
    pColor('trim', 'Gold trim', '#d4af37'),
  ],
  render: (item) => {
    const L = Math.max(1, item.span[0]);
    const w = num(item, 'width');
    const trim = str(item, 'trim');
    const xs = carpetPosts(item);
    const rope: number[] = [];
    if (str(item, 'posts') === 'With posts')
      for (const side of [1, -1])
        for (let i = 0; i < xs.length - 1; i++) rope.push(...sagLine([xs[i], 0.88, side * (w / 2 + 0.3)] as V3, [xs[i + 1], 0.88, side * (w / 2 + 0.3)] as V3, 0.2, 10));
    return (
      <group>
        <Box p={[0, 0.011, 0]} s={[L, 0.022, w]} c={str(item, 'color')} r={0.95} cast={false} />
        <Box p={[0, 0.013, w / 2 - 0.03]} s={[L, 0.022, 0.05]} c={trim} m={0.6} r={0.4} cast={false} />
        <Box p={[0, 0.013, -w / 2 + 0.03]} s={[L, 0.022, 0.05]} c={trim} m={0.6} r={0.4} cast={false} />
        {str(item, 'posts') === 'With posts' && (
          <>
            {xs.flatMap((x) =>
              [1, -1].map((s) => (
                <group key={`${x}${s}`} position={[x, 0, s * (w / 2 + 0.3)]}>
                  <Cyl p={[0, 0.02, 0]} r={0.13} h={0.04} c={trim} m={0.8} rough={0.25} />
                  <Cyl p={[0, 0.45, 0]} r={0.025} h={0.9} c={trim} m={0.8} rough={0.25} />
                  <mesh position={[0, 0.92, 0]}>
                    <sphereGeometry args={[0.05, 12, 10]} />
                    <meshStandardMaterial color={trim} metalness={0.8} roughness={0.25} />
                  </mesh>
                </group>
              )),
            )}
            <Lines pts={rope} color="#7a0c1f" />
          </>
        )}
      </group>
    );
  },
  quote: (item) => [{ label: `Carpet, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * num(item, 'width') * 9 + (str(item, 'posts') === 'With posts' ? carpetPosts(item).length * 2 * 14 : 0) }],
  summary: (item) => `${item.span[0].toFixed(1)} m × ${num(item, 'width').toFixed(1)} m`,
});

// ---------- welcome sign (point) ----------

function SignView({ item }: { item: SceneItem }) {
  const text = str(item, 'text');
  const bg = str(item, 'board');
  const fg = str(item, 'textColor');
  const w = num(item, 'width');
  const h = w * 0.66;
  const tex = useMemo(() => textTexture(text, bg, fg, 1024, 676), [text, bg, fg]);
  useEffect(() => () => tex.dispose(), [tex]);
  const legH = h + 0.25;
  return (
    <group>
      {[-1, 1].map((s) => (
        <Box key={s} p={[s * w * 0.36, legH / 2, -0.12]} s={[0.05, legH, 0.05]} c="#6a4a2a" rot={[0.12, 0, 0]} />
      ))}
      <group position={[0, h / 2 + 0.25, 0]} rotation={[-0.1, 0, 0]}>
        <Box s={[w + 0.08, h + 0.08, 0.04]} c="#4a3320" r={0.6} />
        <mesh position={[0, 0, 0.022]}>
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial map={tex} roughness={0.7} />
        </mesh>
      </group>
    </group>
  );
}

registerDecor({
  id: 'welcomeSign',
  name: 'Welcome sign',
  category: 'Entrance & Outdoor',
  blurb: 'Standing board with your own message',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pText('text', 'Message', 'Welcome'),
    pNum('width', 'Board width', 0.6, 2.4, 0.05, 1.3, ' m'),
    pColor('board', 'Board colour', '#1f3d2f'),
    pColor('textColor', 'Text colour', '#f6e7c1'),
  ],
  render: (item) => <SignView item={item} />,
  quote: () => [{ label: 'Welcome board and easel', amount: 45 }],
  summary: (item) => `"${str(item, 'text')}"`,
});

// ---------- entrance gate (line) ----------

function gatePts(item: SceneItem): Pt[] {
  const L = Math.max(1.5, item.span[0]);
  const H = num(item, 'height');
  const rise = num(item, 'rise');
  const rand = rng(item.id);
  const out: Pt[] = [];
  const style = str(item, 'style');
  const r = style === 'Balloons' ? 0.17 : 0.1;
  const step = r * 1.7;
  const push = (x: number, y: number, z: number, i: number) => {
    const leaf = style === 'Flowers' && rand() < 0.3;
    out.push({ x, y, z, r: r * (0.85 + rand() * 0.3), sy: style === 'Balloons' ? 1.15 : 1, ci: leaf ? 2 : i % 2 });
  };
  const n = Math.max(6, Math.round((L + rise * 2) / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    push(-L / 2 + L * t + (rand() - 0.5) * 0.08, H + Math.sin(Math.PI * t) * rise + (rand() - 0.5) * 0.08, (rand() - 0.5) * 0.1, i);
  }
  const m = Math.max(3, Math.round(H / step));
  for (const sx of [-1, 1])
    for (let k = 0; k < m; k++) {
      const a = k * 2.1;
      push(sx * (L / 2) + Math.cos(a) * 0.2, 0.15 + (k * (H - 0.1)) / m, Math.sin(a) * 0.2, k);
    }
  return out;
}

function gateBlooms(item: SceneItem): Bloom[] {
  const rand = rng(item.id + 'dress');
  const out: Bloom[] = [];
  for (const p of gatePts(item)) {
    const n: [number, number, number] = [(rand() - 0.5) * 1.4, (rand() - 0.5) * 1.4, rand() < 0.5 ? 1 : -1];
    const z = p.z + n[2] * 0.06;
    out.push({ x: p.x, y: p.y, z, r: p.r * 1.05, kind: p.ci === 2 ? 'leaf' : mixedKind(rand()), ci: p.ci ?? 0, n });
    for (let k = 0; k < 2; k++)
      out.push({ x: p.x + (rand() - 0.5) * 0.18, y: p.y + (rand() - 0.5) * 0.18, z: p.z + (rand() - 0.5) * 0.1, r: 0.09, kind: 'leaf', ci: 2, n: [rand() - 0.5, rand() - 0.5, rand() - 0.5] });
    // the other face of the gate is dressed too
    if (p.ci !== 2) out.push({ x: p.x, y: p.y, z: p.z - n[2] * 0.09, r: p.r * 0.85, kind: 'rose', ci: p.ci ?? 0, n: [n[0], n[1], -n[2]] });
  }
  return out;
}

registerDecor({
  id: 'entranceGate',
  name: 'Entrance gate',
  category: 'Entrance & Outdoor',
  blurb: 'Decorated gate: flowers, balloons or plain',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [5, 0],
  params: [
    pSelect('style', 'Decoration', ['Flowers', 'Balloons', 'Plain']),
    pNum('height', 'Pillar height', 2, 4.5, 0.1, 3, ' m'),
    pNum('rise', 'Arch rise', 0, 2, 0.1, 0.8, ' m'),
    pColor('pillar', 'Pillars', '#d8cfbf'),
    pColor('c1', 'Colour 1', '#ff8fab'),
    pColor('c2', 'Colour 2', '#fff0f3'),
    pColor('c3', 'Foliage', '#3f7d3a'),
  ],
  render: (item) => {
    const L = Math.max(1.5, item.span[0]);
    const H = num(item, 'height');
    const rise = num(item, 'rise');
    const style = str(item, 'style');
    return (
      <group>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * (L / 2), 0, 0]}>
            <Box p={[0, 0.15, 0]} s={[0.6, 0.3, 0.6]} c={str(item, 'pillar')} r={0.7} />
            <Cyl p={[0, H / 2, 0]} r={0.2} h={H} c={str(item, 'pillar')} rough={0.65} seg={20} />
            <Box p={[0, H + 0.08, 0]} s={[0.5, 0.16, 0.5]} c={str(item, 'pillar')} r={0.7} />
          </group>
        ))}
        <Box p={[0, H + 0.04, 0]} s={[L, 0.1, 0.14]} c={str(item, 'pillar')} r={0.7} />
        {style === 'Flowers' && <Blooms blooms={gateBlooms(item)} colors={[str(item, 'c1'), str(item, 'c2'), str(item, 'c3')]} />}
        {style === 'Balloons' && <BalloonMass pts={gatePts(item)} colors={[str(item, 'c1'), str(item, 'c2'), str(item, 'c3')]} />}
        {rise > 0.05 && style === 'Plain' && <Box p={[0, H + rise / 2, 0]} s={[L, rise, 0.06]} c={str(item, 'pillar')} r={0.7} />}
      </group>
    );
  },
  quote: (item) => [
    { label: 'Gate pillars and beam', amount: 240 + item.span[0] * 30 },
    ...(str(item, 'style') === 'Plain' ? [] : [{ label: `${str(item, 'style')} decoration x ${gatePts(item).length}`, amount: gatePts(item).length * 0.8 }]),
  ],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${str(item, 'style').toLowerCase()}`,
});

// ---------- lamp posts (line) ----------

function lamps(item: SceneItem) {
  const L = Math.max(1, item.span[0]);
  const sp = num(item, 'spacing');
  const n = Math.max(2, Math.floor(L / sp) + 1);
  return Array.from({ length: n }, (_, i) => -L / 2 + (i * L) / (n - 1));
}

registerDecor({
  id: 'lampPosts',
  name: 'Lamp posts',
  category: 'Entrance & Outdoor',
  blurb: 'Glowing posts lining a path or driveway',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [12, 0],
  params: [
    pNum('spacing', 'Spacing', 2, 12, 0.5, 4, ' m'),
    pNum('height', 'Height', 1.5, 4.5, 0.1, 3, ' m'),
    pColor('color', 'Light colour', '#ffd9a0'),
  ],
  render: (item) => {
    const H = num(item, 'height');
    const c = str(item, 'color');
    const xs = lamps(item);
    const bulbs: Pt[] = xs.map((x) => ({ x, y: H + 0.2, z: 0, r: 0.17 }));
    return (
      <group>
        {xs.map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <Cyl p={[0, 0.06, 0]} r={0.14} h={0.12} c="#26262b" m={0.5} rough={0.4} />
            <Cyl p={[0, H / 2, 0]} r={0.04} h={H} c="#26262b" m={0.5} rough={0.4} />
            <Cyl p={[0, H + 0.2, 0]} r={0.13} h={0.3} c="#fff7e6" e={c} ei={1.5} />
            <Cyl p={[0, H + 0.38, 0]} r={0.02} rt={0.17} h={0.08} c="#26262b" m={0.5} rough={0.4} />
          </group>
        ))}
        <Mass pts={bulbs.map((b) => ({ ...b, r: 0.3 }))} colors={[c]} unlit additive opacity={0.07} />
      </group>
    );
  },
  quote: (item) => [{ label: `Lamp posts x ${lamps(item).length}`, amount: lamps(item).length * 38 }],
  summary: (item) => `${lamps(item).length} posts, ${item.span[0].toFixed(1)} m`,
});

// ---------- planters (line) ----------

function planters(item: SceneItem) {
  const L = Math.max(1, item.span[0]);
  const sp = num(item, 'spacing');
  const n = Math.max(1, Math.floor(L / sp));
  return Array.from({ length: n }, (_, i) => -L / 2 + ((i + 0.5) * L) / n);
}

registerDecor({
  id: 'planters',
  name: 'Planter row',
  category: 'Entrance & Outdoor',
  blurb: 'Row of pots with shrubs or flowers',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [8, 0],
  params: [
    pNum('spacing', 'Spacing', 0.8, 3, 0.1, 1.4, ' m'),
    pNum('height', 'Plant height', 0.4, 1.4, 0.05, 0.8, ' m'),
    pColor('pot', 'Pots', '#c8b79a'),
    pColor('leaf', 'Foliage', '#3f7d3a'),
    pColor('bloom', 'Flowers', '#ff7aa8'),
  ],
  render: (item) => {
    const xs = planters(item);
    const H = num(item, 'height');
    const blooms: Bloom[] = [];
    xs.forEach((x, k) => {
      const rand = rng(item.id + k);
      for (let i = 0; i < 46; i++) {
        const flower = rand() < 0.2;
        const a = rand() * Math.PI * 2;
        const rad = 0.27 * Math.sqrt(rand());
        const up = rand();
        const n: [number, number, number] = [Math.cos(a) * rad * 3, 0.4 + up, Math.sin(a) * rad * 3];
        blooms.push({ x: x + Math.cos(a) * rad, y: 0.45 + up * H * 0.7 + (flower ? 0.07 : 0), z: Math.sin(a) * rad, r: flower ? 0.075 : 0.09 + rand() * 0.06, kind: flower ? mixedKind(rand()) : 'leaf', ci: flower ? 1 : 0, n });
      }
    });
    return (
      <group>
        {xs.map((x) => (
          <Cyl key={x} p={[x, 0.22, 0]} r={0.2} rt={0.28} h={0.44} c={str(item, 'pot')} rough={0.8} seg={20} />
        ))}
        <Blooms blooms={blooms} colors={[str(item, 'leaf'), str(item, 'bloom')]} />
      </group>
    );
  },
  quote: (item) => [{ label: `Planters x ${planters(item).length}`, amount: planters(item).length * 26 }],
  summary: (item) => `${planters(item).length} planters, ${item.span[0].toFixed(1)} m`,
});
