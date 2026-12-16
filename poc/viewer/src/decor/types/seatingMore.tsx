import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { registerDecor, pColor, pNum } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, str } from '../util';
import { ChairMaterials, LongCloth, Settings, chairGeometry, type Setting } from '../furniture';
import { Box, Cyl } from '../parts';

// More seating variants. Banquet-table chairs are clickable seats, like the round-table chairs.

// ---------- long banquet table (line) ----------

function BanquetView({ item }: { item: SceneItem }) {
  const L = Math.max(1.2, item.span[0]);
  const w = num(item, 'width');
  const spacing = num(item, 'spacing');
  const n = Math.max(1, Math.floor((L - 0.3) / spacing));
  const geo = useMemo(() => chairGeometry(), []);
  const ref = useRef<THREE.InstancedMesh>(null!);
  const mats = useMemo(() => {
    const out: THREE.Matrix4[] = [];
    const one = new THREE.Vector3(1, 1, 1);
    for (const side of [1, -1])
      for (let i = 0; i < n; i++) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side > 0 ? Math.PI : 0); // chair front faces the table
        out.push(new THREE.Matrix4().compose(new THREE.Vector3(-L / 2 + ((i + 0.5) * L) / n, 0, side * (w / 2 + 0.3)), q, one));
      }
    return out;
  }, [L, w, n]);
  const places = useMemo<Setting[]>(
    () => [1, -1].flatMap((side) => Array.from({ length: n }, (_, i) => ({ x: -L / 2 + ((i + 0.5) * L) / n, z: side * (w / 2 - 0.19), rot: side > 0 ? 0 : Math.PI }))),
    [L, w, n],
  );
  useLayoutEffect(() => {
    const m = ref.current;
    mats.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [mats]);
  return (
    <group>
      <LongCloth length={L} width={w} color={str(item, 'clothColor')} />
      <Box p={[0, 0.776, 0]} s={[L - 0.2, 0.008, 0.34]} c={str(item, 'runnerColor')} r={0.6} cast={false} />
      <Settings places={places} />
      <instancedMesh key={mats.length} ref={ref} args={[geo, undefined, mats.length]} castShadow receiveShadow userData={{ seat: true }}>
        <ChairMaterials color={str(item, 'chairColor')} />
      </instancedMesh>
    </group>
  );
}

registerDecor({
  id: 'banquetTable',
  name: 'Banquet table',
  category: 'Seating',
  blurb: 'Long dining table with chairs on both sides',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [6, 0],
  params: [
    pNum('width', 'Table width', 0.8, 1.5, 0.05, 1.05, ' m'),
    pNum('spacing', 'Space per seat', 0.55, 0.9, 0.01, 0.65, ' m'),
    pColor('clothColor', 'Tablecloth', '#f6f1e7'),
    pColor('runnerColor', 'Table runner', '#9d2f45'),
    pColor('chairColor', 'Chairs', '#c9a24d'),
  ],
  render: (item) => <BanquetView item={item} />,
  quote: (item) => {
    const n = Math.max(1, Math.floor((Math.max(1.2, item.span[0]) - 0.3) / num(item, 'spacing'))) * 2;
    return [{ label: `Table + linen, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * 14 }, { label: `Chairs x ${n}`, amount: n * 4 }];
  },
  summary: (item) => `${item.span[0].toFixed(1)} m, ${Math.max(1, Math.floor((Math.max(1.2, item.span[0]) - 0.3) / num(item, 'spacing'))) * 2} seats`,
});

// ---------- lounge set (point) ----------

function LoungeView({ item }: { item: SceneItem }) {
  const sofa = str(item, 'sofaColor');
  const acc = str(item, 'accentColor');
  const armchair = (x: number, z: number, ry: number) => (
    <group position={[x, 0, z]} rotation={[0, ry, 0]}>
      <Box p={[0, 0.27, 0]} s={[0.85, 0.38, 0.8]} c={acc} r={0.85} round={0.06} />
      <Box p={[0, 0.62, -0.32]} s={[0.85, 0.5, 0.16]} c={acc} r={0.85} round={0.06} />
      <Box p={[-0.4, 0.45, 0]} s={[0.13, 0.28, 0.8]} c={acc} r={0.85} round={0.06} />
      <Box p={[0.4, 0.45, 0]} s={[0.13, 0.28, 0.8]} c={acc} r={0.85} round={0.06} />
    </group>
  );
  return (
    <group>
      <Box p={[0, 0.27, -1.1]} s={[2.3, 0.38, 0.95]} c={sofa} r={0.85} round={0.07} />
      <Box p={[0, 0.68, -1.5]} s={[2.3, 0.55, 0.17]} c={sofa} r={0.85} round={0.07} />
      <Box p={[-1.1, 0.46, -1.1]} s={[0.15, 0.3, 0.95]} c={sofa} r={0.85} round={0.07} />
      <Box p={[1.1, 0.46, -1.1]} s={[0.15, 0.3, 0.95]} c={sofa} r={0.85} round={0.07} />
      {[-0.7, 0, 0.7].map((x) => (
        <Box key={x} p={[x, 0.51, -1.05]} s={[0.66, 0.14, 0.72]} c={sofa} r={0.9} round={0.07} />
      ))}
      {armchair(-1.75, 0.3, Math.PI / 2.6)}
      {armchair(1.75, 0.3, -Math.PI / 2.6)}
      <Cyl p={[0, 0.2, -0.1]} r={0.5} h={0.4} c={str(item, 'tableColor')} m={0.5} rough={0.25} seg={32} />
    </group>
  );
}

registerDecor({
  id: 'loungeSet',
  name: 'Lounge set',
  category: 'Seating',
  blurb: 'Sofa, two armchairs and a coffee table',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [pColor('sofaColor', 'Sofa', '#5b6b7d'), pColor('accentColor', 'Armchairs', '#c9a24d'), pColor('tableColor', 'Coffee table', '#2b2b2b')],
  render: (item) => <LoungeView item={item} />,
  quote: () => [{ label: 'Lounge set (sofa, 2 chairs, table)', amount: 160 }],
  summary: () => '3-seat sofa, 2 armchairs, coffee table',
});

// ---------- cocktail table (point) ----------

registerDecor({
  id: 'cocktailTable',
  name: 'Cocktail table',
  category: 'Seating',
  blurb: 'Tall standing table with stretch cloth',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [pNum('height', 'Height', 0.9, 1.3, 0.05, 1.1, ' m'), pColor('clothColor', 'Cloth', '#2b2f3a')],
  render: (item) => {
    const h = num(item, 'height');
    return (
      <group>
        <Cyl p={[0, 0.02, 0]} r={0.3} h={0.04} c="#8a8a8a" m={0.7} rough={0.3} />
        <Cyl p={[0, h / 2, 0]} r={0.55} rt={0.2} h={h} c={str(item, 'clothColor')} rough={0.9} seg={28} />
        <Cyl p={[0, h + 0.01, 0]} r={0.4} h={0.03} c="#8a8a8a" m={0.7} rough={0.3} seg={32} />
      </group>
    );
  },
  quote: () => [{ label: 'Cocktail table + stretch cloth', amount: 28 }],
  summary: (item) => `${num(item, 'height').toFixed(2)} m high`,
});
