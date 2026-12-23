// A finished, fully dressed hall that can be opened in one click and shown to a customer.
// It is made with the same layout engine as "Plan an event", so every piece stays editable and priced.

import type { SceneItem } from '../scene/schema';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { parseHall, type Opening } from '../venue/hall';
import { generatePlan } from './generate';

const WIDTH = 16;
const LENGTH = 26;
const HEIGHT = 6;

/** Five tall windows down a side wall. */
const windows = (): Partial<Opening>[] =>
  [2.4, 7, 11.6, 16.2, 20.8].map((fromLeft, i) => ({ type: 'window', name: `Window ${i + 1}`, fromLeft, width: 2.6, sill: 0.4, height: 4.2 }));

export function sampleDesign() {
  const parsed = parseHall({
    name: 'Sample banquet hall',
    size: { width: WIDTH, length: LENGTH, height: HEIGHT },
    walls: {
      entrance: [{ type: 'door', name: 'Main door', fromLeft: (WIDTH - 2.8) / 2, width: 2.8, height: 3 }],
      left: windows(),
      right: windows(),
    },
  });
  if ('error' in parsed) return parsed;

  const plan = generatePlan(
    {
      eventType: 'Reception',
      guests: 96,
      hall: 'current',
      seating: 'round',
      stage: 'royal',
      theme: 'Pink & white',
      balloons: ['columns'],
      florals: ['arch', 'stands', 'wall'],
      lights: ['fairy'],
      entrance: ['carpet'],
      traditional: ['urli'],
      message: '',
    },
    parsed.hall,
  );
  if ('error' in plan) return plan;

  // chandeliers hang down the middle and over the tables, between the strands of fairy lights
  const chandelier = (x: number, z: number, size: number): SceneItem => ({
    id: `sample-chandelier-${x}-${z}`,
    typeId: 'chandelier',
    pos: [x, z],
    rotY: 0,
    span: [size, size],
    params: { height: HEIGHT - size, size, color: '#d9a63f' },
  });
  const chandeliers = [-2.5, 2.5, 7.5].flatMap((z) => [chandelier(0, z, 1.8), chandelier(-5, z, 1.2), chandelier(5, z, 1.2)]);

  // keep every other aisle stand, so the stage can be seen from the door
  const aisle = plan.items.filter((i) => i.typeId === 'flowerStand').map((i) => i.pos[1]).sort((p, q) => p - q);
  const kept = [...new Set(aisle)].filter((_, i) => i % 2 === 0);
  const items = plan.items.filter((i) => i.typeId !== 'flowerStand' || kept.includes(i.pos[1]));

  // curtains across the stage wall and between the windows
  const curtain = (id: string, pos: [number, number], length: number, height: number, rotY = 0): SceneItem => ({
    id: `sample-curtain-${id}`,
    typeId: 'drapeCurtain',
    pos,
    rotY,
    span: [length, 0],
    params: { height, pleats: 3, depth: 0.12, color: '#f6dfe3', valance: '#c9a24d' },
  });
  // the flower photo wall stands against a side wall: no curtain behind it
  const photo = items.find((i) => i.typeId === 'floralWall');
  const curtains = [
    curtain('back', [0, -LENGTH / 2 + 0.15], WIDTH - 0.4, 5.2),
    ...[-1, 1].flatMap((side) =>
      [1.2, 6, 10.6, 15.2, 19.8, 24.6]
        // measured from the entrance end of the left wall, and from the stage end of the right wall
        .map((along) => (side < 0 ? LENGTH / 2 - along : along - LENGTH / 2))
        .filter((z) => !(photo && Math.sign(photo.pos[0]) === side && Math.abs(photo.pos[1] - z) < 3))
        .map((z) => curtain(`${side}:${z}`, [side * (WIDTH / 2 - 0.2), z], 1.6, 4.8, -side * (Math.PI / 2))),
    ),
  ];

  return { hall: plan.hall, items: [...items, ...curtains, ...chandeliers] };
}

/** Replace what is on screen with the sample hall and stand just inside its door. */
export function openSampleHall(): string | null {
  const sample = sampleDesign();
  if ('error' in sample) return sample.error;
  useScan.getState().remove();
  const st = useEditor.getState();
  st.load({ schemaVersion: 1, units: 'm', hall: sample.hall, items: sample.items, entrance: { pos: [0, LENGTH / 2 - 1.2], yaw: 0 } });
  useEditor.getState().goWalk();
  return null;
}
