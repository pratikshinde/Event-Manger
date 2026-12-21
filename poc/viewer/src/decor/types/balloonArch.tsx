import { registerDecor } from '../registry';
import type { SceneItem } from '../../scene/schema';
import { FINISHES, Balloons, balloonCount, type BalloonShape } from '../balloons';
import { num, str } from '../util';

// Line type: the manager drags a line on the floor; the arch spans it.

const shapeOf = (item: SceneItem): BalloonShape => ({
  shape: 'arch',
  length: Math.max(0.5, item.span[0]),
  height: num(item, 'height'),
  sag: 0,
});

function ArchView({ item }: { item: SceneItem }) {
  return (
    <Balloons
      {...shapeOf(item)}
      density={num(item, 'density')}
      size={num(item, 'size')}
      spread={num(item, 'spread')}
      colors={[str(item, 'color1'), str(item, 'color2'), str(item, 'color3')]}
      seed={item.id}
      finish={str(item, 'finish')}
    />
  );
}

registerDecor({
  id: 'balloonArch',
  name: 'Balloon arch',
  category: 'Balloons',
  blurb: 'Classic arch over a path or stage',
  hint: 'Drag a line',
  placement: 'line',
  defaultSpan: [4, 0],
  params: [
    { key: 'height', label: 'Arch height', kind: 'number', min: 1.5, max: 5, step: 0.1, default: 2.6, unit: ' m' },
    { key: 'size', label: 'Balloon radius', kind: 'number', min: 0.1, max: 0.4, step: 0.01, default: 0.2, unit: ' m' },
    { key: 'density', label: 'Density per metre', kind: 'number', min: 6, max: 30, step: 1, default: 14 },
    { key: 'spread', label: 'Cluster spread', kind: 'number', min: 0.05, max: 0.6, step: 0.01, default: 0.25, unit: ' m' },
    { key: 'finish', label: 'Finish', kind: 'select', options: FINISHES, default: 'Glossy' },
    { key: 'color1', label: 'Colour 1', kind: 'color', default: '#e63946' },
    { key: 'color2', label: 'Colour 2', kind: 'color', default: '#f1faee' },
    { key: 'color3', label: 'Colour 3', kind: 'color', default: '#ffb703' },
  ],
  render: (item) => <ArchView item={item} />,
  // Demo prices only.
  quote: (item) => {
    const n = balloonCount(shapeOf(item), num(item, 'density'));
    return [
      { label: `Arch frame, ${item.span[0].toFixed(1)} m`, amount: item.span[0] * 25 },
      { label: `Balloons x ${n}`, amount: n * 0.4 },
    ];
  },
  summary: (item) => `${item.span[0].toFixed(1)} m wide, ${num(item, 'height').toFixed(1)} m tall, ~${balloonCount(shapeOf(item), num(item, 'density'))} balloons`,
});
