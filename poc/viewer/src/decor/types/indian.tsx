import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { registerDecor, pColor, pNum, pSelect } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, rng, str } from '../util';
import { Box, Cyl, Lines, type V3 } from '../parts';
import { Blooms, type Bloom } from '../flowers';
import { Curtain, Swag } from '../fabric';
import { BananaPlant, Brass, BrassLamp, Diya, Kalash, MangoLeaves, Scatter, Strands, brocadeTexture, carpetTexture, jaliTexture, pillarGeometry, rangoliTexture, swagBlooms, turned, type Place } from '../indian';

// Indian wedding and function decor. The palette shows these under "Indian", except the two stages and the floor
// seating, which sit with the other stages and seating.

const INDIAN = 'Indian' as const;
const len = (item: SceneItem, min: number) => Math.max(min, item.span[0]);

/** Evenly spread points along a line item. */
function along(item: SceneItem, spacing: number) {
  const L = len(item, 0.5);
  const n = Math.max(1, Math.floor(L / spacing) + 1);
  return n === 1 ? [0] : Array.from({ length: n }, (_, i) => -L / 2 + (i * L) / (n - 1));
}

// ---------- toran gate (line) ----------

function ToranView({ item }: { item: SceneItem }) {
  const L = len(item, 1.5);
  const H = num(item, 'height');
  const c1 = str(item, 'flower1');
  const c2 = str(item, 'flower2');
  const pc = str(item, 'pillar');
  const blooms = useMemo<Bloom[]>(() => {
    const out: Bloom[] = [];
    const bays = Math.max(2, Math.round(L / 1.1));
    for (let i = 0; i < bays; i++) {
      const a = -L / 2 + (i * L) / bays;
      const b = a + L / bays;
      out.push(...swagBlooms([a, H, 0.14], [b, H, 0.14], 0.34, 0.06, `${item.id}s${i}`));
      out.push(...swagBlooms([a, H + 0.03, 0.12], [b, H + 0.03, 0.12], 0.14, 0.05, `${item.id}t${i}`, 3));
    }
    out.push(...swagBlooms([-L / 2, H + 0.16, 0], [L / 2, H + 0.16, 0], 0, 0.075, `${item.id}top`, 6));
    // garlands wound round both pillars
    for (const sx of [-1, 1]) {
      const n = Math.round(H * 34);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const ang = t * H * 7.5 + (sx > 0 ? 2 : 0);
        out.push({ x: (sx * L) / 2 + Math.cos(ang) * 0.13, y: 0.45 + t * (H - 0.75), z: Math.sin(ang) * 0.13, r: 0.048, kind: 'marigold', ci: Math.floor(i / 6) % 2, n: [Math.cos(ang), 0.2, Math.sin(ang)] });
      }
    }
    return out;
  }, [item.id, L, H]);
  const tops = useMemo<V3[]>(() => {
    const out: V3[] = [];
    // short strings at the sides, leaving the doorway clear
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) out.push([sx * (L / 2 - 0.22 - i * 0.16), H - 0.05, 0.06]);
    return out;
  }, [L, H]);
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position={[(s * L) / 2, 0, 0]}>
          <mesh geometry={pillarGeometry(H)} castShadow receiveShadow>
            <meshStandardMaterial color={pc} metalness={0.55} roughness={0.36} />
          </mesh>
          <Kalash p={[0, H, 0]} pots={2} />
        </group>
      ))}
      <Box p={[0, H + 0.04, 0]} s={[L, 0.12, 0.16]} c={pc} m={0.55} r={0.36} />
      <MangoLeaves a={[-L / 2, H - 0.02, 0.1]} b={[L / 2, H - 0.02, 0.1]} size={0.24} />
      <Blooms blooms={blooms} colors={[c1, c2]} />
      <Strands tops={tops} length={1.15} colors={[c1, c2]} seed={item.id} />
    </group>
  );
}

registerDecor({
  id: 'toranGate',
  name: 'Marigold toran gate',
  category: INDIAN,
  blurb: 'Carved pillars, mango leaves and marigold garlands',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [3.4, 0],
  params: [
    pNum('height', 'Height', 2.2, 4.2, 0.1, 2.8, ' m'),
    pColor('pillar', 'Pillars', '#b8863b'),
    pColor('flower1', 'Marigold', '#ff8f1f'),
    pColor('flower2', 'Marigold 2', '#ffc61a'),
  ],
  render: (item) => <ToranView item={item} />,
  quote: (item) => [{ label: `Marigold toran, ${item.span[0].toFixed(1)} m`, amount: 180 + item.span[0] * 45 }],
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m high`,
});

// ---------- rangoli (point) ----------

function RangoliView({ item }: { item: SceneItem }) {
  const r = num(item, 'diameter') / 2;
  const tex = rangoliTexture(str(item, 'c1'), str(item, 'c2'), str(item, 'c3'));
  const n = str(item, 'diyas') === 'With diyas' ? Math.max(8, Math.round(r * 14)) : 0;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.028, 0]} receiveShadow>
        <circleGeometry args={[r, 64]} />
        <meshStandardMaterial map={tex} transparent alphaTest={0.05} roughness={0.95} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      {Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return <Diya key={i} p={[Math.cos(a) * (r + 0.09), 0.02, Math.sin(a) * (r + 0.09)]} />;
      })}
    </group>
  );
}

registerDecor({
  id: 'rangoli',
  name: 'Rangoli',
  category: INDIAN,
  blurb: 'Painted floor art with diyas around it',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('diameter', 'Diameter', 0.6, 4, 0.1, 1.6, ' m'),
    pSelect('diyas', 'Diyas', ['With diyas', 'No diyas']),
    pColor('c1', 'Colour 1', '#d81b60'),
    pColor('c2', 'Colour 2', '#ffb300'),
    pColor('c3', 'Colour 3', '#00897b'),
  ],
  render: (item) => <RangoliView item={item} />,
  quote: (item) => [{ label: `Rangoli, Ø${num(item, 'diameter').toFixed(1)} m`, amount: 25 + num(item, 'diameter') * 20 }],
  summary: (item) => `Ø${num(item, 'diameter').toFixed(1)} m`,
});

// ---------- brass lamps (line) ----------

registerDecor({
  id: 'brassLamps',
  name: 'Brass lamps (samai)',
  category: INDIAN,
  blurb: 'Tall lamps with live-looking flames',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [2.4, 0],
  params: [pNum('spacing', 'Spacing', 0.6, 4, 0.1, 2.4, ' m'), pNum('height', 'Height', 0.7, 2, 0.05, 1.35, ' m')],
  render: (item) => (
    <group>
      {along(item, num(item, 'spacing')).map((x) => (
        <BrassLamp key={x} p={[x, 0, 0]} h={num(item, 'height')} />
      ))}
    </group>
  ),
  quote: (item) => [{ label: `Brass lamps x ${along(item, num(item, 'spacing')).length}`, amount: along(item, num(item, 'spacing')).length * 30 }],
  summary: (item) => `${along(item, num(item, 'spacing')).length} lamps`,
});

// ---------- kalash stack (point) ----------

registerDecor({
  id: 'kalash',
  name: 'Kalash pots',
  category: INDIAN,
  blurb: 'Stacked pots with mango leaves and coconut',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [pNum('pots', 'Pots', 1, 4, 1, 3), pColor('c1', 'Pot colour', '#c9a24d'), pColor('c2', 'Pot colour 2', '#b3432b')],
  render: (item) => (
    <group>
      <Cyl p={[0, 0.03, 0]} r={0.27} h={0.06} c="#c9a24d" m={0.7} rough={0.3} seg={32} />
      <group position={[0, 0.06, 0]} scale={1.15}>
        <Kalash p={[0, 0, 0]} pots={Math.round(num(item, 'pots'))} colors={[str(item, 'c1'), str(item, 'c2')]} />
      </group>
    </group>
  ),
  quote: (item) => [{ label: 'Kalash stack', amount: 18 + num(item, 'pots') * 6 }],
  summary: (item) => `${Math.round(num(item, 'pots'))} pots`,
});

// ---------- urli: brass bowl with floating flowers (point) ----------

function UrliView({ item }: { item: SceneItem }) {
  const r = num(item, 'diameter') / 2;
  const s = r / 0.45;
  const petals = useMemo<Bloom[]>(() => {
    const rand = rng(item.id);
    const out: Bloom[] = [];
    for (let i = 0; i < 46; i++) {
      const a = i * 2.399963;
      const d = 0.38 * Math.sqrt((i + 0.5) / 46);
      const k = rand();
      out.push({ x: Math.cos(a) * d, y: 0.272, z: Math.sin(a) * d, r: 0.035 + rand() * 0.02, kind: k < 0.4 ? 'marigold' : k < 0.8 ? 'rose' : 'leaf', ci: k < 0.4 ? 0 : k < 0.8 ? 1 : 2, n: [rand() * 0.4 - 0.2, 1, rand() * 0.4 - 0.2] });
    }
    return out;
  }, [item.id]);
  return (
    <group scale={s}>
      <Cyl p={[0, 0.05, 0]} r={0.2} rt={0.13} h={0.1} c="#c9a24d" m={0.88} rough={0.26} />
      <mesh geometry={turned('urli', [[0.1, 0.09], [0.3, 0.13], [0.43, 0.21], [0.46, 0.29], [0.5, 0.31], [0.44, 0.32], [0.41, 0.28], [0.3, 0.2], [0, 0.18]], 40)} castShadow>
        <Brass />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.262, 0]}>
        <circleGeometry args={[0.405, 40]} />
        <meshStandardMaterial color="#1d4a52" metalness={0.5} roughness={0.04} envMapIntensity={1.6} />
      </mesh>
      <Blooms blooms={petals} colors={[str(item, 'flower1'), str(item, 'flower2'), '#3f7d3a']} />
      {[0, 1, 2].map((i) => (
        <Diya key={i} p={[Math.cos(i * 2.09 + 0.5) * 0.18, 0.285, Math.sin(i * 2.09 + 0.5) * 0.18]} />
      ))}
    </group>
  );
}

registerDecor({
  id: 'urli',
  name: 'Urli with flowers',
  category: INDIAN,
  blurb: 'Brass bowl of water, petals and floating diyas',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [pNum('diameter', 'Diameter', 0.5, 1.8, 0.05, 0.95, ' m'), pColor('flower1', 'Marigold', '#ff9a1f'), pColor('flower2', 'Petals', '#e0315f')],
  render: (item) => <UrliView item={item} />,
  quote: (item) => [{ label: `Urli, Ø${num(item, 'diameter').toFixed(1)} m`, amount: 20 + num(item, 'diameter') * 25 }],
  summary: (item) => `Ø${num(item, 'diameter').toFixed(2)} m`,
});

// ---------- banana plants (line) ----------

registerDecor({
  id: 'bananaPlants',
  name: 'Banana plants',
  category: INDIAN,
  blurb: 'Leafy banana stems for doors and mandaps',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [3, 0],
  params: [pNum('spacing', 'Spacing', 0.6, 6, 0.1, 3, ' m'), pNum('height', 'Height', 1.4, 3.2, 0.1, 2.2, ' m')],
  render: (item) => (
    <group>
      {along(item, num(item, 'spacing')).map((x, i) => (
        <group key={x} position={[x, 0, 0]}>
          <Cyl p={[0, 0.18, 0]} r={0.18} rt={0.24} h={0.36} c="#9c5a34" rough={0.85} seg={24} />
          <BananaPlant p={[0, 0.3, 0]} seed={`${item.id}${i}`} h={num(item, 'height')} />
        </group>
      ))}
    </group>
  ),
  quote: (item) => [{ label: `Banana plants x ${along(item, num(item, 'spacing')).length}`, amount: along(item, num(item, 'spacing')).length * 22 }],
  summary: (item) => `${along(item, num(item, 'spacing')).length} plants`,
});

// ---------- decorated umbrellas (line) ----------

const BRIGHT = ['#e0315f', '#ffb300', '#00897b', '#7b2ff7', '#ff6d00', '#1565c0'];

/** A parasol canopy with coloured panels. */
function canopy(a: string, b: string) {
  const g = new THREE.ConeGeometry(0.72, 0.34, 16, 1, true).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  const col: number[] = [];
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  for (let i = 0; i < p.count; i += 3) {
    const mx = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const mz = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const panel = Math.floor(((Math.atan2(mz, mx) + Math.PI) / (Math.PI * 2)) * 16);
    const c = panel % 2 ? ca : cb;
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function Umbrella({ x, i, h }: { x: number; i: number; h: number }) {
  const geo = useMemo(() => canopy(BRIGHT[i % BRIGHT.length], BRIGHT[(i + 1) % BRIGHT.length]), [i]);
  const tassels = useMemo(() => Array.from({ length: 16 }, (_, k) => (k / 16) * Math.PI * 2), []);
  return (
    <group position={[x, 0, 0]}>
      <Cyl p={[0, 0.04, 0]} r={0.2} h={0.08} c="#8a5a2b" />
      <Cyl p={[0, h / 2, 0]} r={0.022} h={h} c="#c9a24d" m={0.7} rough={0.3} />
      <mesh geometry={geo} position={[0, h, 0]} castShadow>
        <meshStandardMaterial vertexColors roughness={0.7} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, h - 0.17, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.72, 0.016, 8, 48]} />
        <Brass />
      </mesh>
      <mesh position={[0, h + 0.21, 0]}>
        <sphereGeometry args={[0.045, 12, 10]} />
        <Brass />
      </mesh>
      {tassels.map((a, k) => (
        <group key={a} position={[Math.cos(a) * 0.72, h - 0.17, Math.sin(a) * 0.72]}>
          <Lines pts={[0, 0, 0, 0, -0.14 - (k % 2) * 0.08, 0]} color="#c9a24d" />
          <mesh position={[0, -0.18 - (k % 2) * 0.08, 0]}>
            <coneGeometry args={[0.028, 0.08, 8]} />
            <meshStandardMaterial color={BRIGHT[(k + i) % BRIGHT.length]} roughness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

registerDecor({
  id: 'umbrellas',
  name: 'Decorated umbrellas',
  category: INDIAN,
  blurb: 'Bright tasselled parasols for mehendi and haldi',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [6, 0],
  params: [pNum('spacing', 'Spacing', 1, 4, 0.1, 2, ' m'), pNum('height', 'Height', 1.8, 3.2, 0.1, 2.3, ' m')],
  render: (item) => (
    <group>
      {along(item, num(item, 'spacing')).map((x, i) => (
        <Umbrella key={x} x={x} i={i} h={num(item, 'height')} />
      ))}
    </group>
  ),
  quote: (item) => [{ label: `Umbrellas x ${along(item, num(item, 'spacing')).length}`, amount: along(item, num(item, 'spacing')).length * 35 }],
  summary: (item) => `${along(item, num(item, 'spacing')).length} umbrellas`,
});

// ---------- hanging lanterns (line) ----------

function LanternView({ item }: { item: SceneItem }) {
  const L = len(item, 1);
  const H = num(item, 'height');
  const xs = along(item, num(item, 'spacing'));
  const geo = turned('lantern', [[0.03, -0.17], [0.09, -0.15], [0.15, -0.05], [0.15, 0.05], [0.09, 0.15], [0.03, 0.17]], 12);
  return (
    <group>
      <Lines pts={[-L / 2, H, 0, L / 2, H, 0]} color="#6a5a3a" />
      {xs.map((x, i) => {
        const drop = 0.22 + (i % 3) * 0.16;
        const c = BRIGHT[(i * 5 + 1) % BRIGHT.length];
        return (
          <group key={x} position={[x, H - drop, 0]}>
            <Lines pts={[0, drop, 0, 0, 0.17, 0]} color="#6a5a3a" />
            <mesh geometry={geo}>
              <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.75} roughness={0.6} side={THREE.DoubleSide} />
            </mesh>
            {[0.17, -0.17].map((y) => (
              <Cyl key={y} p={[0, y, 0]} r={0.045} h={0.025} c="#c9a24d" m={0.8} rough={0.3} seg={12} cast={false} />
            ))}
            <mesh position={[0, -0.27, 0]}>
              <coneGeometry args={[0.035, 0.16, 8, 1, true]} />
              <meshStandardMaterial color="#c9a24d" metalness={0.6} roughness={0.4} side={THREE.DoubleSide} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

registerDecor({
  id: 'lanterns',
  name: 'Hanging lanterns',
  category: INDIAN,
  blurb: 'A string of coloured glowing lanterns overhead',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [8, 0],
  params: [pNum('height', 'Height', 2.2, 6, 0.1, 3.2, ' m'), pNum('spacing', 'Spacing', 0.5, 2, 0.1, 0.9, ' m')],
  render: (item) => <LanternView item={item} />,
  quote: (item) => [{ label: `Lanterns x ${along(item, num(item, 'spacing')).length}`, amount: along(item, num(item, 'spacing')).length * 9 }],
  summary: (item) => `${along(item, num(item, 'spacing')).length} lanterns, ${item.span[0].toFixed(1)} m`,
});

// ---------- patterned carpet (area) ----------

registerDecor({
  id: 'dari',
  name: 'Patterned carpet',
  category: INDIAN,
  blurb: 'Woven-look floor carpet with borders',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [6, 4],
  params: [pColor('field', 'Carpet', '#8c1c33'), pColor('trim', 'Pattern', '#e0b458')],
  render: (item) => {
    const [L, D] = [Math.max(1, item.span[0]), Math.max(1, item.span[1])];
    return (
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]} receiveShadow>
        <planeGeometry args={[L, D]} />
        <meshStandardMaterial map={carpetTexture(str(item, 'field'), str(item, 'trim'), L, D)} roughness={1} />
      </mesh>
    );
  },
  quote: (item) => [{ label: `Carpet, ${(item.span[0] * item.span[1]).toFixed(0)} m²`, amount: item.span[0] * item.span[1] * 6 }],
  summary: (item) => `${item.span[0].toFixed(1)} × ${item.span[1].toFixed(1)} m`,
});

// ---------- pandal ceiling (area) ----------

/** Cloth running along X, dipping between supports every `bay` metres. */
function sagStrip(length: number, width: number, bay: number, sag: number) {
  const spans = Math.max(1, Math.round(length / bay));
  const g = new THREE.PlaneGeometry(1, 1, spans * 12, 6);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5;
    const v = p.getY(i) * 2;
    const dip = Math.sin((u * spans - Math.floor(u * spans * 0.9999)) * Math.PI);
    p.setXYZ(i, (u - 0.5) * length, -sag * dip - (1 - v * v) * 0.07 - Math.sin(v * 9) * 0.015, (v * width) / 2);
  }
  g.computeVertexNormals();
  return g;
}

function PandalView({ item }: { item: SceneItem }) {
  const [L, D] = [Math.max(2, item.span[0]), Math.max(2, item.span[1])];
  const H = num(item, 'height');
  const ref = useRef<THREE.Group>(null!);
  // out of the way whenever you look from above (plan, overview): otherwise it would hide the whole design
  useFrame(({ camera }) => {
    ref.current.visible = camera.position.y < H - 0.15;
  });
  const n = Math.max(2, Math.round(D / 0.9));
  const w = D / n;
  const bay = 3.5;
  const spans = Math.max(1, Math.round(L / bay));
  const sag = 0.32;
  const geo = useMemo(() => sagStrip(L, w * 1.02, bay, sag), [L, w]);
  const strings = useMemo<V3[]>(() => {
    const out: V3[] = [];
    for (let i = 1; i < spans; i++) for (let k = 0.5; k < D; k += 1.2) out.push([-L / 2 + (i * L) / spans, H - 0.05, -D / 2 + k]);
    return out;
  }, [L, D, H, spans]);
  return (
    <group ref={ref}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} geometry={geo} position={[0, H, -D / 2 + w * (i + 0.5)]}>
          <meshStandardMaterial color={str(item, i % 2 ? 'c2' : 'c1')} emissive={str(item, i % 2 ? 'c2' : 'c1')} emissiveIntensity={0.16} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
      ))}
      {Array.from({ length: spans + 1 }, (_, i) => (
        <Box key={i} p={[-L / 2 + (i * L) / spans, H + 0.03, 0]} s={[0.07, 0.07, D]} c="#c9a24d" m={0.6} r={0.4} cast={false} />
      ))}
      <Strands tops={strings} length={0.35} colors={['#ff8f1f', '#ffc61a']} seed={item.id} />
    </group>
  );
}

registerDecor({
  id: 'pandal',
  name: 'Pandal ceiling drapes',
  category: INDIAN,
  blurb: 'Striped cloth ceiling with marigold drops',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [10, 8],
  params: [pNum('height', 'Height', 2.6, 8, 0.1, 4, ' m'), pColor('c1', 'Cloth 1', '#b01e3a'), pColor('c2', 'Cloth 2', '#f7e2b0')],
  render: (item) => <PandalView item={item} />,
  quote: (item) => [{ label: `Ceiling drapes, ${(item.span[0] * item.span[1]).toFixed(0)} m²`, amount: item.span[0] * item.span[1] * 7 }],
  summary: (item) => `${item.span[0].toFixed(1)} × ${item.span[1].toFixed(1)} m`,
});

// ---------- floor seating (area) ----------

const CELL_X = 1.7;
const CELL_Z = 1.3;

/** Where the mattresses and the guests go. The stage is towards -Z, so guests lean back towards +Z. */
export function baithakLayout(item: SceneItem) {
  const [L, D] = item.span;
  const nx = Math.max(1, Math.floor(L / CELL_X + 1e-6));
  const nz = Math.max(1, Math.floor(D / CELL_Z + 1e-6));
  const limit = Math.round(num(item, 'seats')) || Infinity;
  const cells: [number, number][] = [];
  const seats: [number, number][] = [];
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++) {
      if (seats.length >= limit) return { cells, seats };
      const x = (i - (nx - 1) / 2) * CELL_X;
      const z = (k - (nz - 1) / 2) * CELL_Z;
      cells.push([x, z]);
      for (const dx of [-0.38, 0.38]) if (seats.length < limit) seats.push([x + dx, z + 0.05]);
    }
  return { cells, seats };
}

let soft: Record<'mattress' | 'sheet' | 'pillow' | 'bolster' | 'cushion', THREE.BufferGeometry> | null = null;
function softShapes() {
  soft ??= {
    mattress: new RoundedBoxGeometry(1.56, 0.16, 1.02, 2, 0.06),
    sheet: new RoundedBoxGeometry(1.58, 0.05, 0.3, 2, 0.02),
    pillow: new RoundedBoxGeometry(0.42, 0.4, 0.14, 3, 0.06),
    bolster: mergeGeometries([
      new THREE.CylinderGeometry(0.11, 0.11, 0.66, 16),
      new THREE.SphereGeometry(0.11, 16, 8).scale(1, 0.45, 1).translate(0, 0.33, 0),
      new THREE.SphereGeometry(0.11, 16, 8).scale(1, 0.45, 1).translate(0, -0.33, 0),
    ])!.rotateZ(Math.PI / 2),
    cushion: new RoundedBoxGeometry(0.56, 0.1, 0.5, 3, 0.045),
  };
  return soft;
}

const SEAT_COLOURS: Record<string, string[]> = {
  Festive: ['#d81b60', '#ff8f00', '#00897b', '#6a1b9a'],
  Haldi: ['#ffb300', '#ffd54f', '#f57c00', '#fff3c4'],
  Mehendi: ['#558b2f', '#c0ca33', '#e0457b', '#ffb300'],
  Royal: ['#8c1c33', '#c9a24d', '#4a148c', '#f3e5c8'],
};

function BaithakView({ item }: { item: SceneItem }) {
  const layout = useMemo(() => baithakLayout(item), [item.span[0], item.span[1], item.params.seats]); // eslint-disable-line react-hooks/exhaustive-deps
  const colors = SEAT_COLOURS[str(item, 'colours')] ?? SEAT_COLOURS.Festive;
  const places = useMemo(() => {
    const mattress: Place[] = layout.cells.map(([x, z]) => ({ x, y: 0.09, z, ci: 0 }));
    const sheet: Place[] = layout.cells.map(([x, z], i) => ({ x, y: 0.165, z: z - 0.32, ci: i }));
    const bolster: Place[] = [];
    const pillow: Place[] = [];
    const cushion: Place[] = [];
    layout.seats.forEach(([x, z], i) => {
      bolster.push({ x, y: 0.28, z: z + 0.38, ci: i + 1 });
      pillow.push({ x, y: 0.42, z: z + 0.27, rx: 0.25, ry: (i % 3) * 0.08 - 0.08, ci: i + 2 });
      cushion.push({ x, y: 0.21, z, ry: (i % 5) * 0.05 - 0.1, ci: i });
    });
    return { mattress, sheet, bolster, pillow, cushion };
  }, [layout]);
  const g = softShapes();
  return (
    <group>
      <Scatter geometry={g.mattress} places={places.mattress} colors={['#f6efe2']} />
      <Scatter geometry={g.sheet} places={places.sheet} colors={colors} />
      <Scatter geometry={g.bolster} places={places.bolster} colors={colors} />
      <Scatter geometry={g.pillow} places={places.pillow} colors={colors} />
      <Scatter geometry={g.cushion} places={places.cushion} colors={colors} seat />
    </group>
  );
}

registerDecor({
  id: 'baithak',
  name: 'Floor seating (baithak)',
  category: 'Seating',
  blurb: 'Mattresses, bolsters and bright cushions',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [5.2, 4],
  params: [pSelect('colours', 'Colours', Object.keys(SEAT_COLOURS)), pNum('seats', 'Seats (0 = fill the area)', 0, 300, 1, 0)],
  render: (item) => <BaithakView item={item} />,
  quote: (item) => [{ label: `Floor seating x ${baithakLayout(item).seats.length}`, amount: baithakLayout(item).seats.length * 6 }],
  summary: (item) => `${baithakLayout(item).seats.length} seats`,
});

// ---------- royal jharokha stage (area) ----------

/** A wall panel with one cusped (scalloped, pointed) arch cut out of it. Origin at the bottom centre. */
function archPanel(w: number, h: number) {
  const panel = new THREE.Shape();
  panel.moveTo(-w / 2, 0);
  panel.lineTo(-w / 2, h);
  panel.lineTo(w / 2, h);
  panel.lineTo(w / 2, 0);
  panel.lineTo(-w / 2, 0);
  const a = w / 2 - 0.26;
  const spring = h * 0.55;
  const apex = h - 0.3;
  const at = (t: number): [number, number] => [-a * Math.cos((t * Math.PI) / 2) ** 0.9, spring + (apex - spring) * Math.sin((t * Math.PI) / 2) ** 1.25];
  const hole = new THREE.Path();
  hole.moveTo(-a, 0.001);
  hole.lineTo(-a, spring);
  const lobes = 5;
  const lobe = (from: [number, number], to: [number, number]) => {
    const mx = (from[0] + to[0]) / 2;
    const my = (from[1] + to[1]) / 2;
    // bulge away from the middle of the opening, so the joins between lobes point inwards
    const dx = mx;
    const dy = my - spring * 0.7;
    const d = Math.hypot(dx, dy) || 1;
    const bulge = Math.hypot(to[0] - from[0], to[1] - from[1]) * 0.55;
    hole.quadraticCurveTo(mx + (dx / d) * bulge, my + (dy / d) * bulge, to[0], to[1]);
  };
  const left = Array.from({ length: lobes + 1 }, (_, i) => at(i / lobes));
  for (let i = 0; i < lobes; i++) lobe(left[i], left[i + 1]);
  const right = [...left].reverse().map(([x, y]) => [-x, y] as [number, number]);
  for (let i = 0; i < lobes; i++) lobe(right[i], right[i + 1]);
  hole.lineTo(a, 0.001);
  hole.lineTo(-a, 0.001);
  panel.holes.push(hole);
  return new THREE.ExtrudeGeometry(panel, { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 10 });
}

function RoyalStageView({ item }: { item: SceneItem }) {
  const [L, D] = [Math.max(3, item.span[0]), Math.max(1.6, item.span[1])];
  const ph = num(item, 'height');
  const bh = num(item, 'backdropHeight');
  const panelColor = str(item, 'panelColor');
  const drape = str(item, 'drapeColor');
  const velvet = str(item, 'sofaColor');
  const bays = L >= 5.4 ? 3 : 1;
  const bayW = bays === 3 ? L / 3.2 : Math.min(L, 4);
  const xs = bays === 3 ? [-bayW, 0, bayW] : [0];
  const heights = bays === 3 ? [bh * 0.86, bh, bh * 0.86] : [bh];
  const z = -D / 2 + 0.2;
  const panels = useMemo(() => heights.map((h) => archPanel(bayW, h)), [bayW, bh]); // eslint-disable-line react-hooks/exhaustive-deps
  const flowers = useMemo<Bloom[]>(() => {
    const out: Bloom[] = [];
    xs.forEach((x, i) => {
      const h = heights[i];
      out.push(...swagBlooms([x - bayW / 2, ph + h + 0.04, z + 0.16], [x + bayW / 2, ph + h + 0.04, z + 0.16], 0, 0.08, `${item.id}a${i}`, 4));
      out.push(...swagBlooms([x - bayW / 2 + 0.05, ph + h - 0.08, z + 0.18], [x + bayW / 2 - 0.05, ph + h - 0.08, z + 0.18], 0.2, 0.055, `${item.id}b${i}`, 4));
    });
    out.push(...swagBlooms([-L / 2, ph + 0.02, D / 2 + 0.06], [L / 2, ph + 0.02, D / 2 + 0.06], 0, 0.07, `${item.id}f`, 6));
    return out;
  }, [item.id, L, D, ph, bh]); // eslint-disable-line react-hooks/exhaustive-deps
  const strings = useMemo<V3[]>(() => {
    const out: V3[] = [];
    xs.forEach((x, i) => {
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) out.push([x + s * (bayW / 2 - 0.06 - k * 0.11), ph + heights[i], z + 0.19]);
    });
    return out;
  }, [L, ph, bh]); // eslint-disable-line react-hooks/exhaustive-deps
  const sofaW = Math.min(2.3, bayW * 0.8);
  const sofaZ = Math.min(z + 0.7, D / 2 - 0.45);
  const skirt = brocadeTexture(velvet, L);
  return (
    <group>
      <Box p={[0, ph / 2, 0]} s={[L, ph, D]} c="#e8dcc0" r={0.6} />
      <mesh position={[0, ph / 2, D / 2 + 0.008]}>
        <planeGeometry args={[L, ph]} />
        <meshStandardMaterial map={skirt} roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, ph + 0.006, 0]} receiveShadow>
        <planeGeometry args={[L - 0.12, D - 0.12]} />
        <meshStandardMaterial map={carpetTexture(velvet, '#e0b458', L - 0.12, D - 0.12)} roughness={1} />
      </mesh>
      {xs.map((x, i) => (
        <group key={x} position={[x, ph, z]}>
          <Curtain width={bayW - 0.2} height={heights[i] - 0.1} color={drape} position={[0, heights[i] - 0.08, -0.14]} />
          <mesh position={[0, heights[i] * 0.2, -0.02]}>
            <planeGeometry args={[bayW - 0.4, heights[i] * 0.4]} />
            <meshStandardMaterial map={jaliTexture('#d9ad52', bayW - 0.4, heights[i] * 0.4)} alphaTest={0.4} metalness={0.6} roughness={0.35} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={panels[i]} castShadow receiveShadow>
            <meshStandardMaterial color={panelColor} roughness={0.38} metalness={0.55} />
          </mesh>
          {/* little dome and finial over each arch */}
          <mesh position={[0, heights[i], 0.05]} scale={[1, 0.75, 0.45]} castShadow>
            <sphereGeometry args={[bayW * 0.17, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <Brass />
          </mesh>
          <Cyl p={[0, heights[i] + bayW * 0.13 + 0.12, 0.05]} r={0.035} rt={0.004} h={0.28} c="#c9a24d" m={0.85} rough={0.25} />
        </group>
      ))}
      {[...xs.map((x) => x - bayW / 2), xs[xs.length - 1] + bayW / 2].map((x, i) => (
        <mesh key={i} geometry={pillarGeometry(bh * (bays === 3 && (i === 1 || i === 2) ? 1 : 0.88))} position={[x, ph, z + 0.12]} castShadow>
          <Brass color="#b8893a" />
        </mesh>
      ))}
      <Blooms blooms={flowers} colors={[str(item, 'flower1'), str(item, 'flower2')]} />
      <Strands tops={strings} length={bh * 0.38} colors={[str(item, 'flower1'), str(item, 'flower2')]} seed={item.id} />
      <Swag width={L} drop={0.3} color={drape} position={[0, ph - 0.01, D / 2 + 0.035]} spans={Math.max(2, Math.round(L / 1.3))} />

      {/* the couple's sofa: gilded frame, velvet cushions, tall crowned back */}
      <group position={[0, ph, sofaZ]}>
        <Box p={[0, 0.2, 0]} s={[sofaW, 0.24, 0.72]} c="#b8893a" m={0.75} r={0.3} round={0.06} />
        <Box p={[0, 0.39, 0.02]} s={[sofaW - 0.2, 0.18, 0.66]} c={velvet} r={0.85} round={0.08} />
        <Box p={[0, 0.72, -0.3]} s={[sofaW - 0.16, 0.6, 0.14]} c={velvet} r={0.85} round={0.065} />
        <mesh position={[0, 1.0, -0.34]} scale={[sofaW * 0.3, 0.42, 1]}>
          <circleGeometry args={[1, 40, 0, Math.PI]} />
          <meshStandardMaterial color={velvet} roughness={0.85} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, 1.0, -0.33]} scale={[1, 1.4, 1]}>
          <torusGeometry args={[sofaW * 0.3, 0.03, 10, 48, Math.PI]} />
          <Brass />
        </mesh>
        {[-1, 1].map((s) => (
          <group key={s}>
            <Box p={[(s * sofaW) / 2, 0.5, 0]} s={[0.16, 0.4, 0.74]} c="#b8893a" m={0.75} r={0.3} round={0.07} />
            <mesh position={[(s * sofaW) / 2, 0.74, 0.34]}>
              <sphereGeometry args={[0.09, 16, 12]} />
              <Brass />
            </mesh>
            <Box p={[s * (sofaW / 2 - 0.34), 0.62, -0.16]} s={[0.36, 0.34, 0.14]} c="#e0b458" r={0.8} round={0.06} />
            {[-0.28, 0.28].map((dz) => (
              <Cyl key={dz} p={[s * (sofaW / 2 - 0.08), 0.04, dz]} r={0.03} rt={0.06} h={0.09} c="#b8893a" m={0.75} rough={0.3} />
            ))}
          </group>
        ))}
      </group>
      {[-1, 1].map((s) => (
        <group key={s}>
          <BrassLamp p={[s * (L / 2 - 0.28), ph, D / 2 - 0.3]} h={1.2} />
          <group position={[s * (sofaW / 2 + 0.42), ph, sofaZ]}>
            <Kalash p={[0, 0, 0]} />
          </group>
        </group>
      ))}
    </group>
  );
}

registerDecor({
  id: 'stageRoyal',
  name: 'Royal jharokha stage',
  category: 'Stages',
  blurb: 'Palace arches, jali screens and a gilded sofa',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [8, 3.5],
  params: [
    pNum('height', 'Platform height', 0.2, 1, 0.05, 0.5, ' m'),
    pNum('backdropHeight', 'Arch height', 2.2, 5, 0.1, 3.3, ' m'),
    pColor('panelColor', 'Arch panels', '#c9943f'),
    pColor('drapeColor', 'Drapes', '#8c1c33'),
    pColor('sofaColor', 'Velvet', '#7a0f2b'),
    pColor('flower1', 'Marigold', '#ff8f1f'),
    pColor('flower2', 'Marigold 2', '#ffc61a'),
  ],
  render: (item) => <RoyalStageView item={item} />,
  quote: (item) => [
    { label: `Stage platform, ${(item.span[0] * item.span[1]).toFixed(0)} m²`, amount: item.span[0] * item.span[1] * 45 },
    { label: 'Jharokha arch backdrop and sofa', amount: 850 + item.span[0] * 70 },
  ],
  summary: (item) => `${item.span[0].toFixed(1)} × ${item.span[1].toFixed(1)} m`,
});

// ---------- flower swing stage (point) ----------

/** A baby's cradle hung on the swing's ropes, for a naming ceremony: a wooden bed with rails, mattress and pillow. */
function Cradle({ cloth, trim }: { cloth: string; trim: string }) {
  const wood = '#8a5a2b';
  return (
    <group position={[0, 0, -0.25]}>
      <Box p={[0, 0.72, 0]} s={[1.6, 0.08, 0.72]} c={wood} r={0.45} round={0.03} />
      <Box p={[0, 0.82, 0]} s={[1.48, 0.12, 0.62]} c="#fff6e8" r={0.9} round={0.05} />
      <Box p={[-0.52, 0.92, 0]} s={[0.3, 0.1, 0.42]} c={trim} r={0.85} round={0.05} />
      <Box p={[0.18, 0.9, 0]} s={[0.9, 0.08, 0.56]} c={cloth} r={0.85} round={0.04} />
      {[-0.34, 0.34].map((z) => (
        <group key={z}>
          <Box p={[0, 1.12, z]} s={[1.6, 0.05, 0.05]} c="#c9a24d" m={0.6} r={0.35} />
          {Array.from({ length: 11 }, (_, i) => (
            <Box key={i} p={[-0.75 + i * 0.15, 0.93, z]} s={[0.035, 0.36, 0.035]} c={wood} r={0.5} />
          ))}
        </group>
      ))}
      {[-0.79, 0.79].map((x) => (
        <Box key={x} p={[x, 0.98, 0]} s={[0.07, 0.5, 0.74]} c={wood} r={0.45} round={0.02} />
      ))}
      <Swag width={1.6} drop={0.24} color={cloth} position={[0, 0.69, 0.38]} spans={2} />
    </group>
  );
}

registerDecor({
  id: 'stageCradle',
  name: 'Cradle stage',
  category: 'Stages',
  blurb: 'Decorated cradle for a naming ceremony',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('scale', 'Size', 0.6, 1.5, 0.05, 1, '×'),
    pColor('clothColor', 'Cradle cloth', '#f48fb1'),
    pColor('flower1', 'Marigold', '#ff8f1f'),
    pColor('flower2', 'Marigold 2', '#ffc61a'),
  ],
  render: (item) => <JhoolaView item={item} cradle />,
  quote: (item) => [{ label: 'Cradle stage', amount: 480 * num(item, 'scale') }],
  summary: (item) => `${(4.3 * num(item, 'scale')).toFixed(1)} m wide`,
});

function JhoolaView({ item, cradle }: { item: SceneItem; cradle?: boolean }) {
  const s = num(item, 'scale');
  const c1 = str(item, 'flower1');
  const c2 = str(item, 'flower2');
  const cloth = str(item, 'clothColor');
  const R = 1.35;
  const flowers = useMemo<Bloom[]>(() => {
    const rand = rng(item.id);
    const out: Bloom[] = [];
    // the frame is thick with marigold, with leaves tucked in
    const at = (t: number): V3 => {
      // up one post, over the round top, down the other
      const up = 1.7;
      const total = up * 2 + Math.PI * R;
      const d = t * total;
      if (d < up) return [-R, 0.25 + d, 0];
      if (d > total - up) return [R, 0.25 + (total - d), 0];
      const a = (d - up) / R;
      return [-Math.cos(a) * R, 0.25 + up + Math.sin(a) * R * 0.72, 0];
    };
    for (let i = 0; i < 520; i++) {
      const [x, y] = at((i + rand()) / 520);
      const n: V3 = [(rand() - 0.5) * 1.3, (rand() - 0.5) * 1.3, rand() < 0.7 ? 1 : -1];
      const leaf = i % 5 === 0;
      out.push({ x: x + (rand() - 0.5) * 0.2, y: y + (rand() - 0.5) * 0.2, z: -0.25 + (rand() - 0.5) * 0.2, r: leaf ? 0.09 : 0.055 + rand() * 0.02, kind: leaf ? 'leaf' : 'marigold', ci: leaf ? 2 : Math.floor(i / 24) % 2, n });
    }
    // the two ropes of the swing
    for (const sx of [-0.78, 0.78]) for (let y = 0.95; y < 2.75; y += 0.075) out.push({ x: sx, y, z: -0.25, r: 0.048, kind: 'marigold', ci: Math.floor(y * 3) % 2, n: [rand() - 0.5, rand() - 0.5, 1] });
    return out;
  }, [item.id]);
  const back = useMemo<V3[]>(() => Array.from({ length: 27 }, (_, i) => [-2.08 + i * 0.16, 2.9, -0.95] as V3), []);
  return (
    <group scale={s}>
      <Cyl p={[0, 0.125, 0]} r={2.15} h={0.25} c="#f1e4c8" seg={64} rough={0.7} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.256, 0]} receiveShadow>
        <circleGeometry args={[2.05, 64]} />
        <meshStandardMaterial map={rangoliTexture(c1, c2, cloth)} transparent alphaTest={0.05} roughness={0.95} />
      </mesh>
      {/* backdrop: a rail of marigold strings */}
      <Box p={[0, 2.93, -0.95]} s={[4.4, 0.07, 0.07]} c="#c9a24d" m={0.7} r={0.3} />
      {[-2.2, 2.2].map((x) => (
        <mesh key={x} geometry={pillarGeometry(2.96)} position={[x, 0.25, -0.95]} castShadow>
          <Brass color="#b8893a" />
        </mesh>
      ))}
      <group position={[0, 0.25, 0]}>
        <Strands tops={back} length={2.1} colors={[c1, c2]} seed={`${item.id}back`} />
        <MangoLeaves a={[-2.2, 2.9, -0.9]} b={[2.2, 2.9, -0.9]} size={0.22} />
      </group>
      <Blooms blooms={flowers} colors={[c1, c2, '#3f7d2e']} />
      {cradle ? <Cradle cloth={cloth} trim={c2} /> : (
      <>
      {/* the swing seat with cushions */}
      <Box p={[0, 0.82, -0.25]} s={[1.75, 0.1, 0.66]} c="#8a5a2b" r={0.5} round={0.03} />
      <Box p={[0, 0.93, -0.25]} s={[1.6, 0.14, 0.6]} c={cloth} r={0.85} round={0.065} />
      {[-0.55, 0.55].map((x) => (
        <Box key={x} p={[x, 1.14, -0.44]} s={[0.4, 0.34, 0.13]} c={c2} r={0.85} round={0.06} rot={[-0.2, 0, 0]} />
      ))}
      <Swag width={1.75} drop={0.3} color={cloth} position={[0, 0.79, 0.09]} spans={2} />
      </>
      )}
      {[-1, 1].map((sx) => (
        <group key={sx}>
          <BrassLamp p={[sx * 1.75, 0.25, 0.45]} h={1.05} />
          <group position={[sx * 1.15, 0.25, 0.75]}>
            <Kalash p={[0, 0, 0]} colors={['#c9a24d', '#b3432b']} />
          </group>
        </group>
      ))}
    </group>
  );
}

registerDecor({
  id: 'stageJhoola',
  name: 'Flower swing stage',
  category: 'Stages',
  blurb: 'Jhoola for haldi and mehendi, dressed in marigold',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    pNum('scale', 'Size', 0.6, 1.5, 0.05, 1, '×'),
    pColor('clothColor', 'Cushions', '#d81b60'),
    pColor('flower1', 'Marigold', '#ff8f1f'),
    pColor('flower2', 'Marigold 2', '#ffc61a'),
  ],
  render: (item) => <JhoolaView item={item} />,
  quote: (item) => [{ label: 'Flower swing stage', amount: 520 * num(item, 'scale') }],
  summary: (item) => `${(4.3 * num(item, 'scale')).toFixed(1)} m wide`,
});
