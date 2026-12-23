import { useMemo } from 'react';
import * as THREE from 'three';
import { registerDecor, pColor, pNum } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, str } from '../util';
import { Box, Cyl, Lines, Mass, sagLine, type Pt, type V3 } from '../parts';

// Lighting and fabric. Lights here are self-lit meshes (no real light sources), which keeps the scene fast on a phone.

// ---------- fairy lights (line) ----------

function fairy(item: SceneItem) {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const sag = num(item, 'sag');
  const strands = Math.round(num(item, 'strands'));
  const dens = num(item, 'density');
  const wire: number[] = [];
  const bulbs: Pt[] = [];
  for (let s = 0; s < strands; s++) {
    const z = (s - (strands - 1) / 2) * 0.55;
    const a: V3 = [-L / 2, H, z];
    const b: V3 = [L / 2, H, z];
    wire.push(...sagLine(a, b, sag, 24));
    const n = Math.max(2, Math.floor(L * dens));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      bulbs.push({ x: -L / 2 + L * t, y: H - sag * 4 * t * (1 - t) - 0.05, z, r: 0.035 });
    }
  }
  return { L, H, strands, wire, bulbs };
}

registerDecor({
  id: 'fairyLights',
  name: 'Fairy lights',
  category: 'Lights & Drapes',
  blurb: 'Warm string lights hung between two poles',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [6, 0],
  params: [
    pNum('height', 'Hanging height', 2, 6, 0.1, 3.2, ' m'),
    pNum('sag', 'Sag', 0.1, 1.5, 0.05, 0.5, ' m'),
    pNum('strands', 'Strands', 1, 6, 1, 3),
    pNum('density', 'Bulbs per metre', 2, 10, 1, 5),
    pColor('color', 'Bulb colour', '#ffd9a0'),
  ],
  render: (item) => {
    const { L, H, strands, wire, bulbs } = fairy(item);
    const c = str(item, 'color');
    const zEnd = ((strands - 1) / 2) * 0.55;
    return (
      <group>
        {[-L / 2, L / 2].map((x) => (
          <group key={x}>
            <Cyl p={[x, H / 2, 0]} r={0.03} h={H} c="#3b3b3b" m={0.5} rough={0.5} />
            {strands > 1 && <Box p={[x, H, 0]} s={[0.03, 0.03, zEnd * 2 + 0.1]} c="#3b3b3b" />}
          </group>
        ))}
        <Lines pts={wire} color="#1c1c1c" />
        <Mass pts={bulbs} colors={[c]} glow={c} low cast={false} />
        <Mass pts={bulbs.map((b) => ({ ...b, r: 0.06 }))} colors={[c]} unlit additive opacity={0.1} />
      </group>
    );
  },
  quote: (item) => [{ label: `Fairy lights, ${fairy(item).bulbs.length} bulbs`, amount: 18 + fairy(item).bulbs.length * 0.5 }],
  summary: (item) => `${item.span[0].toFixed(1)} m, ${fairy(item).bulbs.length} bulbs`,
});

// ---------- drape curtain (line) ----------

function DrapeView({ item }: { item: SceneItem }) {
  const L = Math.max(1, item.span[0]);
  const H = num(item, 'height');
  const pleats = num(item, 'pleats');
  const amp = num(item, 'depth');
  const geo = useMemo(() => {
    const g = new THREE.PlaneGeometry(L, H, Math.max(12, Math.round(L * pleats * 6)), 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, amp * Math.sin(p.getX(i) * pleats * Math.PI * 2));
    g.computeVertexNormals();
    return g;
  }, [L, H, pleats, amp]);
  const val = useMemo(() => {
    const g = new THREE.PlaneGeometry(L, 0.45, Math.max(12, Math.round(L * pleats * 6)), 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, amp * 1.6 * Math.sin(p.getX(i) * pleats * 0.5 * Math.PI * 2) + 0.03);
    g.computeVertexNormals();
    return g;
  }, [L, pleats, amp]);
  return (
    <group>
      <mesh geometry={geo} position={[0, H / 2, 0]} castShadow receiveShadow>
        <meshPhysicalMaterial color={str(item, 'color')} roughness={0.5} sheen={0.9} sheenRoughness={0.3} sheenColor="#fff2dc" side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={val} position={[0, H - 0.2, 0.02]} castShadow>
        <meshPhysicalMaterial color={str(item, 'valance')} roughness={0.45} sheen={0.9} sheenRoughness={0.3} sheenColor="#ffc9a0" side={THREE.DoubleSide} />
      </mesh>
      {[-L / 2 - 0.05, L / 2 + 0.05].map((x) => (
        <Cyl key={x} p={[x, (H + 0.1) / 2, 0]} r={0.03} h={H + 0.1} c="#8a8a8a" m={0.8} rough={0.3} />
      ))}
      <Cyl p={[0, H + 0.05, 0]} r={0.025} h={L + 0.1} c="#8a8a8a" m={0.8} rough={0.3} rot={[0, 0, Math.PI / 2]} />
    </group>
  );
}

registerDecor({
  id: 'drapeCurtain',
  name: 'Drape curtain',
  category: 'Lights & Drapes',
  blurb: 'Pleated fabric backdrop on pipe stands',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [6, 0],
  params: [
    pNum('height', 'Height', 2, 6, 0.1, 3.2, ' m'),
    pNum('pleats', 'Pleats per metre', 1, 6, 0.25, 3),
    pNum('depth', 'Pleat depth', 0.03, 0.3, 0.01, 0.12, ' m'),
    pColor('color', 'Fabric', '#f4ecdd'),
    pColor('valance', 'Top valance', '#b01e3a'),
  ],
  render: (item) => <DrapeView item={item} />,
  quote: (item) => {
    const a = Math.max(1, item.span[0]) * num(item, 'height');
    return [{ label: `Drape, ${a.toFixed(0)} m² with pipe stands`, amount: a * 11 + 40 }];
  },
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall`,
});

// ---------- uplighters (line) ----------

function upl(item: SceneItem) {
  const L = Math.max(1, item.span[0]);
  const sp = num(item, 'spacing');
  const n = Math.max(2, Math.floor(L / sp) + 1);
  return Array.from({ length: n }, (_, i) => -L / 2 + (i * L) / (n - 1));
}

registerDecor({
  id: 'uplighters',
  name: 'Uplighters',
  category: 'Lights & Drapes',
  blurb: 'Row of floor lights washing the wall with colour',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [8, 0],
  params: [
    pNum('spacing', 'Spacing', 0.8, 5, 0.1, 2, ' m'),
    pNum('beam', 'Beam height', 1, 5, 0.1, 2.8, ' m'),
    pColor('color', 'Light colour', '#ff4fa3'),
  ],
  render: (item) => {
    const c = str(item, 'color');
    const beam = num(item, 'beam');
    return (
      <group>
        {upl(item).map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <Cyl p={[0, 0.14, 0]} r={0.11} h={0.28} c="#26262b" rough={0.5} m={0.4} />
            <mesh position={[0, 0.29, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.09, 20]} />
              <meshBasicMaterial color={c} toneMapped={false} />
            </mesh>
            <mesh position={[0, 0.29 + beam / 2, 0]} rotation={[Math.PI, 0, 0]}>
              <coneGeometry args={[0.75, beam, 28, 1, true]} />
              <meshBasicMaterial color={c} transparent opacity={0.16} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
            </mesh>
          </group>
        ))}
      </group>
    );
  },
  quote: (item) => [{ label: `LED uplighters x ${upl(item).length}`, amount: upl(item).length * 22 }],
  summary: (item) => `${upl(item).length} lights, ${item.span[0].toFixed(1)} m`,
});

// ---------- chandelier (point) ----------

function chandelier(item: SceneItem) {
  const H = num(item, 'height');
  const R = num(item, 'size') / 2;
  const tiers = [
    { r: R, y: H, arms: 12 },
    { r: R * 0.6, y: H + R * 0.55, arms: 8 },
    { r: R * 0.3, y: H + R * 1.0, arms: 6 },
  ];
  const wire: number[] = [];
  const bulbs: Pt[] = [];
  const drops: Pt[] = [];
  for (const t of tiers)
    for (let i = 0; i < t.arms; i++) {
      const a = (i / t.arms) * Math.PI * 2;
      const at = (k: number): V3 => [Math.cos(a) * t.r * k, t.y, Math.sin(a) * t.r * k];
      bulbs.push({ x: at(1)[0], y: t.y + 0.1, z: at(1)[2], r: 0.028, sy: 1.6 });
      // strings of crystal beads swag from arm to arm
      const b = ((i + 1) / t.arms) * Math.PI * 2;
      for (let j = 1; j < 8; j++) {
        const u = j / 8;
        const ang = a + (b - a) * u;
        drops.push({ x: Math.cos(ang) * t.r, y: t.y - R * 0.28 * 4 * u * (1 - u), z: Math.sin(ang) * t.r, r: 0.016 });
      }
      for (let j = 1; j <= 3; j++) drops.push({ x: at(1)[0], y: t.y - j * 0.05, z: at(1)[2], r: 0.012 + (j === 3 ? 0.012 : 0), sy: 1.5 });
      wire.push(0, t.y + R * 0.25, 0, ...at(1));
    }
  return { H, R, tiers, wire, bulbs, drops };
}

registerDecor({
  id: 'chandelier',
  name: 'Chandelier',
  category: 'Lights & Drapes',
  blurb: 'Three gold tiers with crystal beads and warm candles',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [1.4, 1.4],
  params: [pNum('height', 'Hanging height', 2.4, 7, 0.1, 3.6, ' m'), pNum('size', 'Width', 0.6, 2.4, 0.1, 1.3, ' m'), pColor('color', 'Metal', '#d9a63f')],
  render: (item) => {
    const { H, R, tiers, wire, bulbs, drops } = chandelier(item);
    const c = str(item, 'color');
    return (
      <group>
        <Cyl p={[0, H + R * 0.9, 0]} r={0.018} h={R * 2.2} c={c} m={0.9} rough={0.2} />
        {tiers.map((t) => (
          <mesh key={t.y} position={[0, t.y, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
            <torusGeometry args={[t.r, 0.022, 10, 48]} />
            <meshStandardMaterial color={c} metalness={1} roughness={0.18} />
          </mesh>
        ))}
        {tiers.map((t) =>
          Array.from({ length: t.arms }, (_, i) => {
            const a = (i / t.arms) * Math.PI * 2;
            return <Cyl key={`${t.y}:${i}`} p={[Math.cos(a) * t.r, t.y + 0.04, Math.sin(a) * t.r]} r={0.02} rt={0.032} h={0.07} c={c} m={0.9} rough={0.2} seg={10} />;
          }),
        )}
        <Lines pts={wire} color={c} />
        <Mass pts={drops} colors={['#fff6e6']} rough={0.05} metal={0.6} low cast={false} />
        <Mass pts={bulbs} colors={['#ffd9a0']} glow="#ffc978" low cast={false} />
      </group>
    );
  },
  quote: (item) => [{ label: 'Chandelier hire', amount: Math.round(90 + num(item, 'size') * 60) }],
  summary: (item) => `${num(item, 'size').toFixed(1)} m wide, hung at ${num(item, 'height').toFixed(1)} m`,
});
