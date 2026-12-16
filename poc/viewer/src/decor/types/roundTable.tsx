import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { registerDecor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, str } from '../util';
import { Centrepiece, ChairMaterials, RoundCloth, Settings, chairGeometry } from '../furniture';

// Point type: one click places a table with its chairs.

function RoundTableView({ item }: { item: SceneItem }) {
  const seats = Math.round(num(item, 'seats'));
  const d = num(item, 'diameter');
  const chairs = useRef<THREE.InstancedMesh>(null!);
  const geo = useMemo(() => chairGeometry(), []);

  const matrices = useMemo(() => {
    const ring = d / 2 + 0.34;
    return Array.from({ length: seats }, (_, i) => {
      const a = (i / seats) * Math.PI * 2;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-Math.cos(a), -Math.sin(a)));
      return new THREE.Matrix4().compose(
        new THREE.Vector3(Math.cos(a) * ring, 0, Math.sin(a) * ring),
        q,
        new THREE.Vector3(1, 1, 1),
      );
    });
  }, [seats, d]);

  const places = useMemo(
    () =>
      Array.from({ length: seats }, (_, i) => {
        const a = (i / seats) * Math.PI * 2;
        const r = d / 2 - 0.2;
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, rot: Math.atan2(Math.cos(a), Math.sin(a)) };
      }),
    [seats, d],
  );

  useLayoutEffect(() => {
    const m = chairs.current;
    matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [matrices]);

  return (
    <group>
      <RoundCloth radius={d / 2} color={str(item, 'clothColor')} />
      <Settings places={places} />
      <Centrepiece seed={item.id} position={[0, 0.772, 0]} />
      <instancedMesh key={seats} ref={chairs} args={[geo, undefined, seats]} castShadow receiveShadow userData={{ seat: true }}>
        <ChairMaterials color={str(item, 'chairColor')} />
      </instancedMesh>
    </group>
  );
}

registerDecor({
  id: 'roundTable',
  name: 'Round table',
  category: 'Seating',
  blurb: 'Banquet table with 4 to 12 chairs',
  hint: 'Click to place',
  placement: 'point',
  defaultSpan: [0, 0],
  params: [
    { key: 'seats', label: 'Seats', kind: 'number', min: 4, max: 12, step: 1, default: 8 },
    { key: 'diameter', label: 'Table diameter', kind: 'number', min: 1.2, max: 2.4, step: 0.1, default: 1.8, unit: ' m' },
    { key: 'clothColor', label: 'Tablecloth', kind: 'color', default: '#f4efe6' },
    { key: 'chairColor', label: 'Chairs', kind: 'color', default: '#c9a24d' },
  ],
  render: (item) => <RoundTableView item={item} />,
  // Demo prices only.
  quote: (item) => {
    const seats = Math.round(num(item, 'seats'));
    return [
      { label: 'Table + linen', amount: 30 },
      { label: `Chairs x ${seats}`, amount: seats * 4 },
    ];
  },
  summary: (item) => `${Math.round(num(item, 'seats'))} seats, Ø${num(item, 'diameter').toFixed(1)} m`,
});
