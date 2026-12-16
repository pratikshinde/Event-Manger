import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { registerDecor, pColor, pNum, pSelect } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl } from '../parts';
import { Blooms, mixedKind, type Bloom } from '../flowers';
import { Curtain, Swag } from '../fabric';
import { Brass, Diya, Flame, Kalash, MangoLeaves, Strands, pillarGeometry } from '../indian';
import { ledTexture } from '../../editor/textures';

// More stage variants. All of them live in the "Stages" category of the palette.
// Convention: the audience is on the +Z side, so the front of a stage faces +Z.

// ---------- round stage (point) ----------

function RoundStageView({ item }: { item: SceneItem }) {
  const d = num(item, 'diameter');
  const h = num(item, 'height');
  const ring = str(item, 'ringColor');
  return (
    <group>
      <Cyl p={[0, h / 4, 0]} r={d / 2 + 0.45} h={h / 2} c={str(item, 'color')} seg={56} rough={0.8} />
      <Cyl p={[0, h / 2, 0]} r={d / 2} h={h} c={str(item, 'color')} seg={56} rough={0.5} m={0.1} />
      <mesh position={[0, h + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[d / 2 - 0.6, d / 2 - 0.45, 64]} />
        <meshStandardMaterial color={ring} emissive={ring} emissiveIntensity={1.1} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, h - 0.03, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[d / 2 + 0.005, 0.03, 8, 64]} />
        <meshStandardMaterial color={ring} emissive={ring} emissiveIntensity={1.4} />
      </mesh>
    </group>
  );
}

registerDecor({
  id: 'stageRound',
  name: 'Round stage',
  category: 'Stages',
  blurb: 'Circular centre stage with a lit edge',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('diameter', 'Diameter', 2, 10, 0.25, 5, ' m'),
    pNum('height', 'Height', 0.2, 1.2, 0.05, 0.5, ' m'),
    pColor('color', 'Platform colour', '#2b2f3a'),
    pColor('ringColor', 'Light ring', '#7fd1ff'),
  ],
  render: (item) => <RoundStageView item={item} />,
  quote: (item) => [{ label: `Round stage, Ø${num(item, 'diameter').toFixed(1)} m`, amount: Math.PI * (num(item, 'diameter') / 2) ** 2 * 52 }],
  summary: (item) => `Ø${num(item, 'diameter').toFixed(1)} m, ${num(item, 'height').toFixed(2)} m high`,
});

// ---------- runway / ramp (line) ----------

function RunwayView({ item }: { item: SceneItem }) {
  const L = Math.max(1, item.span[0]);
  const w = num(item, 'width');
  const h = num(item, 'height');
  const edge = str(item, 'edgeColor');
  const t = str(item, 'end') === 'T-end';
  const tw = Math.max(w * 1.8, 3.2);
  return (
    <group>
      <Box p={[0, h / 2, 0]} s={[L, h, w]} c={str(item, 'color')} r={0.35} m={0.15} />
      <Box p={[0, h - 0.01, w / 2 + 0.01]} s={[L, 0.045, 0.02]} c="#ffffff" e={edge} ei={2} cast={false} />
      <Box p={[0, h - 0.01, -w / 2 - 0.01]} s={[L, 0.045, 0.02]} c="#ffffff" e={edge} ei={2} cast={false} />
      {t && (
        <>
          <Box p={[L / 2 - 1.2, h / 2, 0]} s={[2.4, h, tw]} c={str(item, 'color')} r={0.35} m={0.15} />
          <Box p={[L / 2 + 0.01, h - 0.01, 0]} s={[0.02, 0.045, tw]} c="#ffffff" e={edge} ei={2} cast={false} />
        </>
      )}
    </group>
  );
}

registerDecor({
  id: 'stageRunway',
  name: 'Runway / ramp',
  category: 'Stages',
  blurb: 'Long catwalk, straight or with a T end',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [10, 0],
  params: [
    pNum('width', 'Width', 1, 4, 0.1, 2, ' m'),
    pNum('height', 'Height', 0.2, 1.2, 0.05, 0.8, ' m'),
    pSelect('end', 'Far end', ['Straight', 'T-end']),
    pColor('color', 'Surface colour', '#f2f2f2'),
    pColor('edgeColor', 'Edge light', '#ffd27a'),
  ],
  render: (item) => <RunwayView item={item} />,
  quote: (item) => [{ label: `Runway, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * num(item, 'width') * 42 + (str(item, 'end') === 'T-end' ? 120 : 0) }],
  summary: (item) => `${item.span[0].toFixed(1)} m long, ${num(item, 'width').toFixed(1)} m wide`,
});

// ---------- mandap: wedding canopy (point) ----------

function MandapView({ item }: { item: SceneItem }) {
  const S = num(item, 'size');
  const ph = num(item, 'platformHeight');
  const H = num(item, 'pillarHeight');
  const roof = str(item, 'roof');
  const pc = str(item, 'pillarColor');
  const rc = str(item, 'roofColor');
  const dc = str(item, 'drapeColor');
  const o = S / 2 - 0.2;
  const corners: [number, number][] = [[-o, -o], [o, -o], [-o, o], [o, o]];
  const garlands = useMemo<Bloom[]>(() => {
    const rand = rng(item.id);
    const out: Bloom[] = [];
    const add = (x: number, y: number, z: number, n: [number, number, number], i: number) => {
      const leaf = i % 3 === 2;
      out.push({ x, y, z, n, r: leaf ? 0.085 : 0.06 + rand() * 0.02, kind: leaf ? 'leaf' : rand() < 0.75 ? 'rose' : 'ruffle', ci: leaf ? 2 : rand() < 0.45 ? 1 : 0 });
    };
    const turns = (H - 0.7) * 1.3;
    const steps = Math.round(turns * 18);
    corners.forEach(([x, z], c) => {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = c * 1.7 + t * turns * Math.PI * 2;
        const n: [number, number, number] = [Math.cos(a), 0.15, Math.sin(a)];
        add(x + n[0] * 0.13, ph + 0.4 + t * (H - 0.8), z + n[2] * 0.13, n, i);
      }
    });
    // two loops on the front and on each side
    const loops = Math.round((o * 2) / 2 / 0.06);
    for (const [ax, az, bx, bz, nx, nz] of [[-o, o, o, o, 0, 1], [-o, -o, -o, o, -1, 0], [o, -o, o, o, 1, 0]]) {
      for (let half = 0; half < 2; half++)
        for (let i = 0; i <= loops; i++) {
          const t = i / loops;
          const f = (half + t) / 2;
          add(ax + (bx - ax) * f + nx * 0.2, ph + H - 0.12 - Math.sin(t * Math.PI) * 0.4, az + (bz - az) * f + nz * 0.2, [nx + (rand() - 0.5), rand() - 0.3, nz + (rand() - 0.5)], i);
        }
    }
    return out;
  }, [item.id, o, H, ph]);
  const strings: [number, number, number][] = [];
  for (let a = -o + 0.2; a <= o - 0.19; a += 0.2) strings.push([a, ph + H - 0.08, -o + 0.12]);
  for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) strings.push([sx * o, ph + H - 0.45, -o + 0.25 + k * 0.18]);
  return (
    <group>
      <Box p={[0, ph / 2, 0]} s={[S, ph, S]} c="#d9c9a8" r={0.6} />
      <Box p={[0, ph + 0.005, 0]} s={[S - 0.3, 0.01, S - 0.3]} c={rc} r={0.9} cast={false} />
      {corners.map(([x, z], i) => (
        <mesh key={i} geometry={pillarGeometry(H)} position={[x, ph, z]} castShadow receiveShadow>
          <Brass color={pc} />
        </mesh>
      ))}
      {str(item, 'rituals') !== 'None' && (
        <>
          {/* strings of marigold at the back and sides, mango leaves across the front */}
          <Strands tops={strings} length={H * 0.24} colors={['#ff8f1f', '#ffc61a']} seed={item.id} />
          <MangoLeaves a={[-o, ph + H - 0.04, o + 0.14]} b={[o, ph + H - 0.04, o + 0.14]} size={0.2} />
          {/* the sacred fire */}
          <group position={[0, ph, S * 0.2]}>
            {[0.56, 0.46, 0.36].map((w, i) => (
              <Box key={w} p={[0, 0.035 + i * 0.07, 0]} s={[w, 0.07, w]} c={i % 2 ? '#a3112a' : '#a8623a'} m={0.5} r={0.45} />
            ))}
            {[[0, 0], [-0.07, 0.04], [0.07, -0.03], [0.02, 0.07], [-0.03, -0.07]].map(([x, z], i) => (
              <Flame key={i} p={[x, 0.21, z]} s={i ? 1.4 : 2.4} />
            ))}
            {[-0.42, 0.42].map((x) => (
              <Diya key={x} p={[x, 0, 0.1]} />
            ))}
          </group>
          {[-1, 1].map((sx) =>
            [-1, 1].map((sz) => (
              <group key={`${sx}${sz}`} position={[sx * (S / 2 + 0.28), 0, sz * (S / 2 - 0.1)]}>
                <Kalash p={[0, 0, 0]} pots={4} colors={[pc, '#b3432b']} />
              </group>
            )),
          )}
        </>
      )}
      <Curtain width={S - 0.55} height={H - 0.12} color={dc} position={[0, ph + H - 0.08, -o]} />
      <Swag width={o * 2} drop={0.55} color={rc} position={[0, ph + H, o + 0.08]} />
      {[-1, 1].map((sx) => (
        <Swag key={sx} width={o * 2} drop={0.55} color={rc} position={[sx * (o + 0.08), ph + H, 0]} rotationY={(sx * Math.PI) / 2} />
      ))}
      <Blooms blooms={garlands} colors={[rc, '#fff1e2', '#3f7d3a']} />
      <Box p={[0, ph + H - 0.05, -o]} s={[S, 0.18, 0.08]} c={rc} r={0.7} />
      {roof === 'Dome' && (
        <mesh position={[0, ph + H, 0]} scale={[1, 0.62, 1]} castShadow>
          <sphereGeometry args={[S / 2 + 0.15, 40, 18, 0, Math.PI * 2, 0, Math.PI / 2]} />
          <meshStandardMaterial color={rc} roughness={0.55} metalness={0.15} side={THREE.DoubleSide} />
        </mesh>
      )}
      {roof === 'Pyramid' && (
        <mesh position={[0, ph + H + S * 0.27, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
          <coneGeometry args={[S * 0.78, S * 0.54, 4]} />
          <meshStandardMaterial color={rc} roughness={0.6} side={THREE.DoubleSide} />
        </mesh>
      )}
      {roof === 'Flat' && <Box p={[0, ph + H + 0.1, 0]} s={[S + 0.3, 0.2, S + 0.3]} c={rc} r={0.6} />}
      {roof === 'Dome' && (
        <>
          <mesh position={[0, ph + H, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[S / 2 + 0.15, 0.06, 10, 64]} />
            <meshStandardMaterial color={pc} metalness={0.7} roughness={0.3} />
          </mesh>
          <Cyl p={[0, ph + H + (S / 2 + 0.15) * 0.62 + 0.2, 0]} r={0.09} rt={0.01} h={0.45} c={pc} m={0.7} rough={0.3} />
        </>
      )}
      {/* two ceremony chairs */}
      {[-0.55, 0.55].map((x) => (
        <group key={x} position={[x, ph, -S * 0.12]}>
          <Box p={[0, 0.17, 0]} s={[0.66, 0.34, 0.58]} c={pc} m={0.6} r={0.4} round={0.04} />
          <Box p={[0, 0.42, 0]} s={[0.66, 0.18, 0.6]} c={rc} r={0.7} round={0.08} />
          <Box p={[0, 0.9, -0.27]} s={[0.62, 0.9, 0.12]} c={rc} r={0.7} round={0.055} />
          <Cyl p={[0, 1.35, -0.27]} r={0.31} h={0.1} c={rc} rough={0.7} seg={32} rot={[Math.PI / 2, 0, 0]} />
          <mesh position={[0, 1.35, -0.27]}>
            <torusGeometry args={[0.32, 0.028, 10, 32, Math.PI]} />
            <meshStandardMaterial color={pc} metalness={0.7} roughness={0.3} />
          </mesh>
          {[-1, 1].map((sx) => (
            <group key={sx}>
              <Box p={[sx * 0.34, 0.66, 0]} s={[0.09, 0.08, 0.56]} c={pc} m={0.6} r={0.4} round={0.035} />
              <Box p={[sx * 0.34, 0.52, 0.22]} s={[0.06, 0.24, 0.06]} c={pc} m={0.6} r={0.4} />
              <Box p={[sx * 0.33, 0.9, -0.27]} s={[0.04, 0.92, 0.14]} c={pc} m={0.6} r={0.4} />
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

registerDecor({
  id: 'stageMandap',
  name: 'Mandap (wedding canopy)',
  category: 'Stages',
  blurb: 'Four-pillar wedding canopy with ceremony chairs',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('size', 'Size', 3, 8, 0.25, 4.5, ' m'),
    pNum('platformHeight', 'Platform height', 0.1, 0.9, 0.05, 0.4, ' m'),
    pNum('pillarHeight', 'Pillar height', 2.4, 5, 0.1, 3.2, ' m'),
    pSelect('roof', 'Roof', ['Dome', 'Pyramid', 'Flat']),
    pSelect('rituals', 'Fire, kalash and marigold', ['Shown', 'None']),
    pColor('pillarColor', 'Pillars', '#c9a24d'),
    pColor('roofColor', 'Roof and valance', '#b01e3a'),
    pColor('drapeColor', 'Back drape', '#f5e6c8'),
  ],
  render: (item) => <MandapView item={item} />,
  quote: (item) => {
    const S = num(item, 'size');
    return [
      { label: 'Mandap frame and roof', amount: 650 + S * S * 38 },
      { label: 'Drapes and ceremony chairs', amount: 180 },
    ];
  },
  summary: (item) => `${num(item, 'size').toFixed(1)} m square, ${str(item, 'roof').toLowerCase()} roof`,
});

// ---------- LED screen stage (area) ----------

function LedStageView({ item }: { item: SceneItem }) {
  const [L, D] = item.span;
  const h = num(item, 'height');
  const sh = num(item, 'screenHeight');
  const c = str(item, 'screenColor');
  const tex = useMemo(() => ledTexture(c, '#0b0f2a'), [c]);
  useEffect(() => () => tex.dispose(), [tex]);
  const z = -D / 2 + 0.25;
  return (
    <group>
      <Box p={[0, h / 2, 0]} s={[L, h, D]} c={str(item, 'color')} r={0.4} m={0.1} />
      <Box p={[0, h - 0.04, D / 2 + 0.011]} s={[L, 0.05, 0.02]} c="#ffffff" e="#7fd1ff" ei={1.8} cast={false} />
      <mesh position={[0, h + sh / 2 + 0.1, z]}>
        <planeGeometry args={[L - 0.5, sh]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
      {/* truss frame around the screen */}
      <Box p={[0, h + sh + 0.2, z - 0.02]} s={[L - 0.3, 0.22, 0.22]} c="#9aa0aa" m={0.8} r={0.35} />
      <Box p={[0, h + 0.0, z - 0.02]} s={[L - 0.3, 0.2, 0.22]} c="#9aa0aa" m={0.8} r={0.35} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Box p={[s * (L / 2 - 0.2), h + (sh + 0.4) / 2, z - 0.02]} s={[0.22, sh + 0.4, 0.22]} c="#9aa0aa" m={0.8} r={0.35} />
          <mesh position={[s * (L / 2 - 0.6), h + sh + 0.02, z + 0.25]}>
            <sphereGeometry args={[0.13, 14, 10]} />
            <meshStandardMaterial color="#ffffff" emissive="#ffe9b8" emissiveIntensity={2.2} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

registerDecor({
  id: 'stageLed',
  name: 'LED screen stage',
  category: 'Stages',
  blurb: 'Platform with a big LED wall and truss',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [10, 5],
  params: [
    pNum('height', 'Platform height', 0.2, 1.5, 0.05, 0.8, ' m'),
    pNum('screenHeight', 'Screen height', 1.5, 6, 0.1, 3.4, ' m'),
    pColor('color', 'Platform colour', '#22252d'),
    pColor('screenColor', 'Screen colour', '#6a4cff'),
  ],
  render: (item) => <LedStageView item={item} />,
  quote: (item) => {
    const area = item.span[0] * item.span[1];
    const screen = (item.span[0] - 0.5) * num(item, 'screenHeight');
    return [
      { label: `Stage platform, ${area.toFixed(0)} m²`, amount: area * 45 },
      { label: `LED screen, ${screen.toFixed(0)} m²`, amount: screen * 140 },
    ];
  },
  summary: (item) => `${item.span[0].toFixed(1)} × ${item.span[1].toFixed(1)} m, ${num(item, 'screenHeight').toFixed(1)} m screen`,
});

// ---------- sweetheart stage (point) ----------

function SweetheartView({ item }: { item: SceneItem }) {
  const s = num(item, 'scale');
  const flowers = useMemo<Bloom[]>(() => {
    const rand = rng(item.id);
    const out: Bloom[] = [];
    const R = 1.55;
    const at = (t: number, spread: number) => {
      const a = Math.PI * t;
      return { x: -Math.cos(a) * R + (rand() - 0.5) * spread, y: 0.3 + Math.sin(a) * R * 1.25 + (rand() - 0.5) * spread, z: -1.05 + (rand() - 0.5) * spread };
    };
    for (let i = 0; i < 130; i++) {
      const n: [number, number, number] = [(rand() - 0.5) * 1.2, (rand() - 0.5) * 1.2, 1];
      out.push({ ...at((i + rand()) / 130, 0.24), r: 0.08 + rand() * 0.055, kind: mixedKind(rand()), ci: rand() < 0.5 ? 0 : 1, n });
    }
    for (let i = 0; i < 170; i++) out.push({ ...at((i + rand()) / 170, 0.3), r: 0.07 + rand() * 0.05, kind: 'leaf', ci: 2, n: [rand() - 0.5, rand() - 0.5, rand()] });
    for (let i = 0; i < 26; i++) out.push({ ...at((i + rand()) / 26, 0.34), r: 0.075, kind: 'filler', ci: 3, n: [rand() - 0.5, rand() - 0.5, 1] });
    return out;
  }, [item.id]);
  const sofa = str(item, 'sofaColor');
  return (
    <group scale={s}>
      <Box p={[0, 0.15, 0]} s={[3.6, 0.3, 2.6]} c={str(item, 'platformColor')} r={0.5} m={0.1} />
      <Blooms blooms={flowers} colors={[str(item, 'flowerColor'), str(item, 'flower2Color'), '#3f7d3a', '#f6f4ea']} />
      <Box p={[0, 0.5, -0.45]} s={[1.9, 0.4, 0.8]} c={sofa} r={0.8} round={0.07} />
      <Box p={[0, 0.95, -0.82]} s={[1.9, 0.6, 0.16]} c={sofa} r={0.8} round={0.07} />
      <Box p={[-0.95, 0.65, -0.45]} s={[0.16, 0.5, 0.8]} c={sofa} r={0.8} round={0.07} />
      <Box p={[0.95, 0.65, -0.45]} s={[0.16, 0.5, 0.8]} c={sofa} r={0.8} round={0.07} />
      <Box p={[-0.42, 0.74, -0.4]} s={[0.8, 0.14, 0.6]} c="#fffaf0" r={0.9} round={0.06} />
      <Box p={[0.42, 0.74, -0.4]} s={[0.8, 0.14, 0.6]} c="#fffaf0" r={0.9} round={0.06} />
    </group>
  );
}

registerDecor({
  id: 'stageSweetheart',
  name: 'Sweetheart stage',
  category: 'Stages',
  blurb: 'Small couple stage: sofa and a floral arch',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('scale', 'Size', 0.7, 1.8, 0.05, 1, '×'),
    pColor('platformColor', 'Platform', '#efe6d6'),
    pColor('sofaColor', 'Sofa', '#8c2f39'),
    pColor('flowerColor', 'Flowers', '#ff9fb8'),
    pColor('flower2Color', 'Flowers 2', '#fff2f6'),
  ],
  render: (item) => <SweetheartView item={item} />,
  quote: (item) => [
    { label: 'Sweetheart platform and sofa', amount: 320 * num(item, 'scale') },
    { label: 'Floral arch backdrop', amount: 280 * num(item, 'scale') },
  ],
  summary: (item) => `${(3.6 * num(item, 'scale')).toFixed(1)} m wide`,
});
