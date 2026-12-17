import { registerDecor, pColor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { str } from '../util';
import { LongCloth } from '../furniture';
import { Box, Cyl } from '../parts';

// Food and water for the guests. Both stand on a skirted table and keep the middle of the hall free.

const STEEL = '#cfd3d8';
const TOP = 0.775; // top of a cloth-covered table

// ---------- catering counter (line) ----------

/** A rectangular chafing dish with its domed lid. */
function ChafingDish({ x }: { x: number }) {
  return (
    <group position={[x, TOP, 0]}>
      {[-0.24, 0.24].flatMap((dx) => [-0.14, 0.14].map((dz) => <Cyl key={`${dx}${dz}`} p={[dx, 0.05, dz]} r={0.012} h={0.1} c={STEEL} m={0.8} rough={0.25} seg={8} />))}
      <Box p={[0, 0.13, 0]} s={[0.56, 0.07, 0.36]} c={STEEL} m={0.85} r={0.22} />
      <mesh position={[0, 0.165, 0]} scale={[0.55, 0.3, 0.35]} castShadow>
        <sphereGeometry args={[0.5, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshStandardMaterial color={STEEL} metalness={0.9} roughness={0.18} />
      </mesh>
      <Box p={[0, 0.325, 0]} s={[0.12, 0.025, 0.03]} c="#b8893a" m={0.8} r={0.3} />
    </group>
  );
}

const dishesOn = (length: number) => Math.max(1, Math.floor((length - 0.45) / 0.62));

function CounterView({ item }: { item: SceneItem }) {
  const L = Math.max(1.2, item.span[0]);
  const n = dishesOn(L);
  const first = -L / 2 + 0.45 + 0.31; // the plates take the left end
  return (
    <group>
      <LongCloth length={L} width={0.7} color={str(item, 'clothColor')} />
      <Box p={[0, TOP + 0.005, 0]} s={[L - 0.1, 0.008, 0.56]} c={str(item, 'runnerColor')} r={0.6} cast={false} />
      {Array.from({ length: n }, (_, i) => (
        <ChafingDish key={i} x={n === 1 ? 0.22 : first + (i * (L - 0.45 - 0.62)) / (n - 1)} />
      ))}
      <group position={[-L / 2 + 0.24, TOP, 0]}>
        {Array.from({ length: 12 }, (_, i) => (
          <Cyl key={i} p={[0, 0.012 + i * 0.011, 0]} r={0.14} h={0.008} c="#f7f5ef" rough={0.25} seg={28} />
        ))}
      </group>
    </group>
  );
}

registerDecor({
  id: 'cateringCounter',
  name: 'Catering counter',
  category: 'Catering',
  blurb: 'Serving table with covered dishes and plates',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [3, 0],
  params: [pColor('clothColor', 'Tablecloth', '#f6f1e7'), pColor('runnerColor', 'Table top', '#8e1b2f')],
  render: (item) => <CounterView item={item} />,
  quote: (item) => {
    const L = Math.max(1.2, item.span[0]);
    return [
      { label: `Counter + linen, ${L.toFixed(1)} m`, amount: L * 18 },
      { label: `Chafing dish x ${dishesOn(L)}`, amount: dishesOn(L) * 15 },
    ];
  },
  summary: (item) => `${Math.max(1.2, item.span[0]).toFixed(1)} m, ${dishesOn(Math.max(1.2, item.span[0]))} dishes`,
});

// ---------- water station (point) ----------

registerDecor({
  id: 'waterStation',
  name: 'Water station',
  category: 'Catering',
  blurb: 'Table with water cans and cups',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [pColor('clothColor', 'Tablecloth', '#f6f1e7')],
  render: (item) => (
    <group>
      <LongCloth length={1.2} width={0.6} color={str(item, 'clothColor')} />
      {[-0.32, 0.06].map((x) => (
        <group key={x} position={[x, TOP, -0.03]}>
          <Cyl p={[0, 0.03, 0]} r={0.15} h={0.06} c="#e9edf1" rough={0.4} />
          <mesh position={[0, 0.27, 0]} castShadow>
            <cylinderGeometry args={[0.135, 0.135, 0.42, 24]} />
            <meshStandardMaterial color="#5fa8e8" roughness={0.12} metalness={0.1} transparent opacity={0.72} />
          </mesh>
          <Cyl p={[0, 0.515, 0]} r={0.135} rt={0.05} h={0.07} c="#5fa8e8" rough={0.15} />
          <Cyl p={[0, 0.575, 0]} r={0.045} h={0.05} c="#2563c9" />
          <Box p={[0, 0.05, 0.16]} s={[0.035, 0.03, 0.06]} c="#2563c9" />
        </group>
      ))}
      {[0.34, 0.46].flatMap((x) =>
        [-0.08, 0.08].map((z) => (
          <group key={`${x}${z}`} position={[x, TOP, z]}>
            <Cyl p={[0, 0.08, 0]} r={0.03} rt={0.038} h={0.16} c="#f4f6f8" rough={0.3} seg={16} />
          </group>
        )),
      )}
    </group>
  ),
  quote: () => [{ label: 'Water station (table, 2 cans, cups)', amount: 35 }],
  summary: () => '2 water cans and cups',
});
