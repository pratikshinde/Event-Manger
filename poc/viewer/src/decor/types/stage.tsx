import { registerDecor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { num, str } from '../util';
import { Curtain } from '../fabric';

// Area type: the manager drags a rectangle, the stage fills it.
// Local frame: centred on the item, the backdrop sits on the -Z edge.

function StageView({ item }: { item: SceneItem }) {
  const [L, D] = item.span;
  const h = num(item, 'height');
  const bh = num(item, 'backdropHeight');
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[L, h, D]} />
        <meshStandardMaterial color={str(item, 'color')} roughness={0.85} />
      </mesh>
      <mesh position={[0, h - 0.04, D / 2 + 0.011]}>
        <boxGeometry args={[L, 0.06, 0.02]} />
        <meshStandardMaterial color="#ffd27a" emissive="#ffb347" emissiveIntensity={1.4} />
      </mesh>
      {bh > 0 && (
        <group>
          <mesh position={[0, h + bh / 2, -D / 2 + 0.06]} castShadow receiveShadow>
            <boxGeometry args={[L, bh, 0.06]} />
            <meshStandardMaterial color={str(item, 'backdropColor')} roughness={0.8} />
          </mesh>
          <Curtain width={L} height={bh} color={str(item, 'backdropColor')} position={[0, h + bh, -D / 2 + 0.19]} />
        </group>
      )}
    </group>
  );
}

registerDecor({
  id: 'stage',
  name: 'Platform stage',
  category: 'Stages',
  blurb: 'Raised platform with a solid backdrop',
  hint: 'Drag a rectangle',
  placement: 'area',
  defaultSpan: [8, 5],
  params: [
    { key: 'height', label: 'Platform height', kind: 'number', min: 0.2, max: 1.5, step: 0.05, default: 0.8, unit: ' m' },
    { key: 'backdropHeight', label: 'Backdrop height', kind: 'number', min: 0, max: 6, step: 0.1, default: 3, unit: ' m' },
    { key: 'color', label: 'Platform colour', kind: 'color', default: '#2b2f3a' },
    { key: 'backdropColor', label: 'Backdrop colour', kind: 'color', default: '#7a1f3d' },
  ],
  render: (item) => <StageView item={item} />,
  // Demo prices only.
  quote: (item) => {
    const area = item.span[0] * item.span[1];
    const lines = [{ label: `Stage platform, ${area.toFixed(0)} m²`, amount: area * 45 }];
    const bh = num(item, 'backdropHeight');
    if (bh > 0) lines.push({ label: `Backdrop, ${(item.span[0] * bh).toFixed(0)} m²`, amount: item.span[0] * bh * 18 });
    return lines;
  },
  summary: (item) => `${item.span[0].toFixed(1)} × ${item.span[1].toFixed(1)} m, ${num(item, 'height').toFixed(2)} m high`,
});
