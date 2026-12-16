import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { registerDecor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, str } from '../util';
import { ChairMaterials, chairGeometry } from '../furniture';

// Area type: the manager drags a rectangle and it fills with rows of chairs (with optional aisles).
// Local frame: chairs face -Z. Rotate the item to face them at the stage.

const AISLE = 1.0;

export function chairLayout(item: SceneItem) {
  const [L, D] = item.span;
  const spacing = num(item, 'seatSpacing');
  const rowGap = num(item, 'rowSpacing');
  const aisleEvery = Math.round(num(item, 'aisleEvery'));
  const xs: number[] = [];
  let x = -L / 2 + spacing / 2;
  let sinceAisle = 0;
  while (x <= L / 2 - spacing / 2 + 1e-6) {
    xs.push(x);
    sinceAisle++;
    x += spacing;
    if (aisleEvery > 0 && sinceAisle === aisleEvery) {
      x += AISLE;
      sinceAisle = 0;
    }
  }
  const zs: number[] = [];
  for (let z = -D / 2 + rowGap / 2; z <= D / 2 - rowGap / 2 + 1e-6; z += rowGap) zs.push(z);
  return { xs, zs, count: xs.length * zs.length };
}

function ChairRowsView({ item }: { item: SceneItem }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const geo = useMemo(() => chairGeometry(), []);
  const { matrices } = useMemo(() => {
    const { xs, zs } = chairLayout(item);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    const one = new THREE.Vector3(1, 1, 1);
    const out: THREE.Matrix4[] = [];
    for (const z of zs) for (const x of xs) out.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, one));
    return { matrices: out };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.span, item.params]);

  useLayoutEffect(() => {
    const m = ref.current;
    matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [matrices]);

  return (
    <group>
      {/* faint footprint so an empty or tiny block is still easy to see and select */}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[item.span[0], item.span[1]]} />
        <meshBasicMaterial color={str(item, 'chairColor')} transparent opacity={0.12} depthWrite={false} />
      </mesh>
      <instancedMesh key={matrices.length} ref={ref} args={[geo, undefined, Math.max(1, matrices.length)]} count={matrices.length} castShadow receiveShadow userData={{ seat: true }}>
        <ChairMaterials color={str(item, 'chairColor')} />
      </instancedMesh>
    </group>
  );
}

registerDecor({
  id: 'chairRows',
  name: 'Chair rows',
  category: 'Seating',
  blurb: 'Theatre-style rows with optional aisles',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [8, 5],
  params: [
    { key: 'seatSpacing', label: 'Seat spacing', kind: 'number', min: 0.4, max: 0.8, step: 0.01, default: 0.5, unit: ' m' },
    { key: 'rowSpacing', label: 'Row spacing', kind: 'number', min: 0.7, max: 1.4, step: 0.01, default: 0.9, unit: ' m' },
    { key: 'aisleEvery', label: 'Aisle every N seats (0 = none)', kind: 'number', min: 0, max: 20, step: 1, default: 8 },
    { key: 'chairColor', label: 'Chair colour', kind: 'color', default: '#3d5a80' },
  ],
  render: (item) => <ChairRowsView item={item} />,
  // Demo prices only.
  quote: (item) => {
    const { count } = chairLayout(item);
    return [{ label: `Chairs x ${count}`, amount: count * 2.2 }];
  },
  summary: (item) => {
    const { xs, zs, count } = chairLayout(item);
    return `${zs.length} rows × ${xs.length} = ${count} chairs`;
  },
});
