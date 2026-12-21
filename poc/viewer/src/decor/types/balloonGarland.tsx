import { registerDecor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { FINISHES, Balloons, balloonCount, type BalloonShape } from '../balloons';
import { num, str } from '../util';

// Line type: a balloon garland hung between two posts along the dragged line.

const shapeOf = (item: SceneItem): BalloonShape => ({
  shape: 'garland',
  length: Math.max(0.5, item.span[0]),
  height: num(item, 'height'),
  sag: num(item, 'sag'),
});

function GarlandView({ item }: { item: SceneItem }) {
  const L = Math.max(0.5, item.span[0]);
  const h = num(item, 'height');
  return (
    <group>
      {[-L / 2, L / 2].map((x) => (
        <mesh key={x} position={[x, h / 2, 0]} castShadow>
          <cylinderGeometry args={[0.03, 0.03, h, 10]} />
          <meshStandardMaterial color="#9aa0a8" metalness={0.5} roughness={0.4} />
        </mesh>
      ))}
      <Balloons
        {...shapeOf(item)}
        density={num(item, 'density')}
        size={num(item, 'size')}
        spread={num(item, 'spread')}
        colors={[str(item, 'color1'), str(item, 'color2'), str(item, 'color3')]}
        seed={item.id}
        finish={str(item, 'finish')}
      />
    </group>
  );
}

registerDecor({
  id: 'balloonGarland',
  name: 'Balloon garland',
  category: 'Balloons',
  blurb: 'Hanging swag between two posts',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [6, 0],
  params: [
    { key: 'height', label: 'Post height', kind: 'number', min: 0.6, max: 4, step: 0.1, default: 2.2, unit: ' m' },
    { key: 'sag', label: 'Sag', kind: 'number', min: 0, max: 1.5, step: 0.05, default: 0.6, unit: ' m' },
    { key: 'size', label: 'Balloon radius', kind: 'number', min: 0.08, max: 0.3, step: 0.01, default: 0.14, unit: ' m' },
    { key: 'density', label: 'Density per metre', kind: 'number', min: 6, max: 30, step: 1, default: 16 },
    { key: 'spread', label: 'Cluster spread', kind: 'number', min: 0.05, max: 0.5, step: 0.01, default: 0.18, unit: ' m' },
    { key: 'finish', label: 'Finish', kind: 'select', options: FINISHES, default: 'Glossy' },
    { key: 'color1', label: 'Colour 1', kind: 'color', default: '#118ab2' },
    { key: 'color2', label: 'Colour 2', kind: 'color', default: '#ffffff' },
    { key: 'color3', label: 'Colour 3', kind: 'color', default: '#06d6a0' },
  ],
  render: (item) => <GarlandView item={item} />,
  // Demo prices only.
  quote: (item) => {
    const n = balloonCount(shapeOf(item), num(item, 'density'));
    return [
      { label: `Garland rig, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * 12 },
      { label: `Balloons x ${n}`, amount: n * 0.4 },
    ];
  },
  summary: (item) => `${item.span[0].toFixed(1)} m long, ~${balloonCount(shapeOf(item), num(item, 'density'))} balloons`,
});
