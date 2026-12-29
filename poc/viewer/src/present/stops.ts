// Works out, from whatever is in the design, the handful of views that explain it to a customer.

import { totalOf } from '../pricing/rates';
import { currentPrices } from '../pricing/store';
import { chairLayout } from '../decor/types/chairRows';
import { baithakLayout } from '../decor/types/indian';
import { getDecor } from '../decor/registry';
import { num } from '../decor/util';
import type { SceneItem } from '../scene/schema';
import { floorY, venueFrame } from '../editor/shared';
import { mainDoorX, stageRect, type HallSpec } from '../venue/hall';

type V3 = [number, number, number];

export interface Stop {
  title: string;
  text: string;
  secs: number;
  /** look from outside and above: no roof, see-through walls */
  open: boolean;
  /** draw the measurements */
  drawing?: boolean;
  /** frame this footprint from above, whatever the screen shape; `tilt` 0 is straight down */
  fit?: { cx: number; cz: number; w: number; d: number; tilt: number };
  /** otherwise the camera glides from `from` to `to` while looking from `look` to `lookTo` */
  from?: V3;
  to?: V3;
  look?: V3;
  lookTo?: V3;
  /** or follows these [camera, looks at] points */
  path?: [V3, V3][];
}

/** Floor position of every chair in the design. */
export function seatPositions(items: SceneItem[]): [number, number][] {
  const out: [number, number][] = [];
  for (const it of items) {
    const cos = Math.cos(it.rotY);
    const sin = Math.sin(it.rotY);
    const at = (x: number, z: number) => out.push([it.pos[0] + x * cos + z * sin, it.pos[1] - x * sin + z * cos]);
    if (it.typeId === 'chairRows') {
      const { xs, zs } = chairLayout(it);
      for (const z of zs) for (const x of xs) at(x, z);
    } else if (it.typeId === 'baithak') {
      for (const [x, z] of baithakLayout(it).seats) at(x, z);
    } else if (it.typeId === 'roundTable') {
      const n = Math.round(num(it, 'seats'));
      const r = num(it, 'diameter') / 2 + 0.34;
      for (let i = 0; i < n; i++) at(Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r);
    } else if (it.typeId === 'banquetTable') {
      const len = Math.max(1.2, it.span[0]);
      const n = Math.max(1, Math.floor((len - 0.3) / num(it, 'spacing')));
      for (const side of [1, -1]) for (let i = 0; i < n; i++) at(-len / 2 + ((i + 0.5) * len) / n, side * (num(it, 'width') / 2 + 0.3));
    }
  }
  return out;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const nameOf = (it: SceneItem) => getDecor(it.typeId)?.name ?? it.typeId;

export function buildStops(items: SceneItem[], hall: HallSpec | null): Stop[] {
  // a model of a real place brings its own walk-through; with decorations added, the usual arrangement views apply,
  // unless the walk-through was made for them
  if (hall?.model?.tour?.length && (!items.length || hall.model.tourWithItems)) return hall.model.tour;

  const f = venueFrame();
  const { w: W, d: L, cx, cz } = f;
  const doorX = (hall && mainDoorX(hall)) ?? cx;
  const front = cz + L / 2;
  const names = (list: SceneItem[]) => [...new Set(list.map(nameOf))].join(', ');

  const stage = items.find((i) => getDecor(i.typeId)?.category === 'Stages' && i.typeId !== 'stageRunway');
  const fixed = hall ? stageRect(hall) : null;
  const sx = stage ? stage.pos[0] : fixed ? (fixed.minX + fixed.maxX) / 2 : cx;
  const sz = stage ? stage.pos[1] : fixed ? (fixed.minZ + fixed.maxZ) / 2 : cz - L / 2 + 1;
  const sy = floorY(sx, sz);
  const stageWidth = !stage
    ? fixed
      ? fixed.maxX - fixed.minX
      : 6
    : stage.span[0] > 0
      ? stage.span[0]
      : stage.typeId === 'stageMandap'
        ? num(stage, 'size')
        : stage.typeId === 'stageRound'
          ? num(stage, 'diameter')
          : (stage.typeId === 'stageJhoola' || stage.typeId === 'stageCradle' ? 4.3 : 3.6) * num(stage, 'scale');

  // Views are described as the stage sees them: `fwd` metres out in front of it and `side` metres to the right
  // (as seen by someone looking at it), so they work whichever wall the stage stands against.
  const turn = stage?.rotY ?? 0;
  const facing: [number, number] = [Math.sin(turn), Math.cos(turn)];
  const across: [number, number] = [Math.cos(turn), -Math.sin(turn)];
  const sideways = Math.abs(facing[1]) >= Math.abs(facing[0]);
  const span = sideways ? W : L;
  const rel = (side: number, fwd: number): [number, number] => [sx + across[0] * side + facing[0] * fwd, sz + across[1] * side + facing[1] * fwd];
  const at = (side: number, y: number, fwd: number): V3 => {
    const [x, z] = rel(side, fwd);
    return [x, y, z];
  };
  /** metres from the stage to the wall it faces */
  const reach = sideways ? (facing[1] > 0 ? front - sz : sz - (cz - L / 2)) : facing[0] > 0 ? cx + W / 2 - sx : sx - (cx - W / 2);
  const opposite: V3 = sideways ? [cx, 1, cz + Math.sign(facing[1]) * (L / 2)] : [cx + Math.sign(facing[0]) * (W / 2), 1, cz];

  const where = hall ? `${hall.name} · ${hall.size.width} × ${hall.size.length} m` : 'The whole venue';
  const stops: Stop[] = [
    { title: 'The whole arrangement', text: where, secs: 5, open: true, fit: { cx, cz: cz + Math.min(1, L * 0.08), w: W + 2, d: L + Math.min(6, L * 0.4), tilt: 0.75 } },
    { title: 'Floor plan', text: 'Seen from straight above, to scale', secs: 6, open: true, drawing: true, fit: { cx, cz, w: W + 7, d: L + 7, tilt: 0 } },
  ];

  const outside = items.filter((i) => i.pos[1] > front - 0.1);
  const back = clamp(W * 0.6, 5, 13);
  stops.push({
    title: 'Arrival',
    text: outside.length ? names(outside) : 'The main door',
    secs: 6,
    open: false,
    from: [doorX, 2.6, front + back],
    to: [doorX, 1.7, front + Math.min(3.5, back * 0.5)],
    look: [doorX, 1.8, front - 3],
  });

  // the swing stands on a wide round platform, so stop further back from it
  const walkEnd = Math.min(reach - 2, clamp(stageWidth * 0.6, 2.5, 6) + (stage?.typeId === 'stageJhoola' || stage?.typeId === 'stageCradle' ? 1.8 : 0));
  stops.push({
    title: 'Walking in',
    text: stage ? 'From the door towards the stage' : 'From the door into the hall',
    secs: 8,
    open: false,
    from: [Math.abs(doorX - cx) < 1 ? cx : doorX, 1.7, front - 0.8],
    to: at(0, 1.7, walkEnd),
    look: [sx, 1.3 + sy, sz],
  });

  if (stage || fixed) {
    // far enough back to see the whole of it, roof and all, as far as the room allows
    const dist = Math.min(clamp(stageWidth * 0.9 + 4.5, 5, 16), Math.max(1.5, reach - 0.6));
    const swing = Math.min(dist * 0.3, span * 0.12);
    const eye = sy + clamp(stageWidth * 0.25, 1.6, 2.6);
    stops.push({
      title: 'The stage',
      text: stage ? nameOf(stage) : 'The fixed stage',
      secs: 6,
      open: false,
      from: at(swing, eye, dist),
      to: at(-swing, eye, dist),
      look: [sx, sy + clamp(dist * 0.25, 0.9, 1.8), sz],
    });
  }

  const seats = seatPositions(items);
  if (seats.length) {
    // a seat near the middle of the audience, just off the aisle
    const depthOf = (p: [number, number]) => (p[0] - sx) * facing[0] + (p[1] - sz) * facing[1];
    const offsetOf = (p: [number, number]) => (p[0] - sx) * across[0] + (p[1] - sz) * across[1];
    const mid = seats.reduce((s, p) => s + depthOf(p), 0) / seats.length;
    const score = (p: [number, number]) => Math.abs(offsetOf(p) - Math.min(2, span / 6)) + Math.abs(depthOf(p) - mid);
    const seat = seats.reduce((a, b) => (score(b) < score(a) ? b : a));
    const eye = floorY(seat[0], seat[1]) + 1.25;
    stops.push({
      title: 'A guest’s view',
      text: stage || fixed ? 'Seated, looking at the stage' : 'Seated among the guests',
      secs: 6,
      open: false,
      from: [seat[0], eye, seat[1]],
      to: [seat[0], eye, seat[1]],
      look: at(-1, sy + 1.2, 0),
      lookTo: at(1, sy + 1.2, 0),
    });
  }

  if (stage || fixed) {
    stops.push({
      title: 'From the stage',
      text: 'What the hosts see',
      secs: 5,
      open: false,
      from: at(-0.6, sy + 1.7, 0.6),
      to: at(0.6, sy + 1.7, 0.6),
      look: opposite,
    });
  }

  const photo = items.find((i) => i.typeId === 'balloonWall' || i.typeId === 'floralWall');
  if (photo) {
    const [x, z] = photo.pos;
    // stand in front of it, on whichever face looks into the hall
    let out: [number, number] = [Math.sin(photo.rotY), Math.cos(photo.rotY)];
    if (out[0] * (cx - x) + out[1] * (cz - z) < 0) out = [-out[0], -out[1]];
    const along: [number, number] = [Math.abs(out[1]), Math.abs(out[0])];
    const dist = clamp((Math.abs(out[0]) > Math.abs(out[1]) ? W : L) - 1.2, 1.5, 3.8);
    stops.push({
      title: 'Photo spot',
      text: nameOf(photo),
      secs: 5,
      open: false,
      from: [x + out[0] * dist + along[0], 1.6, z + out[1] * dist + along[1]],
      to: [x + out[0] * dist - along[0], 1.6, z + out[1] * dist - along[1]],
      look: [x, 1.3, z],
    });
  }
  // the walk from the video comes last: it was filmed in an empty place, so it is not always a flattering view
  const filmed = hall?.filmed;
  if (filmed) {
    stops.push({
      title: 'As you filmed it',
      text: 'The path and angles of your video',
      secs: clamp(filmed.length / 8, 10, 30),
      open: false,
      from: filmed[0][0],
      to: filmed[filmed.length - 1][0],
      look: filmed[0][1],
      lookTo: filmed[filmed.length - 1][1],
      path: filmed,
    });
  }
  return stops;
}

/** What is in the design, for the summary card. */
export function summarise(items: SceneItem[]) {
  const counts = new Map<string, number>();
  for (const it of items) {
    const type = getDecor(it.typeId);
    if (!type) continue;
    const group = type.category === 'Stages' ? 'Stage' : type.category === 'Seating' ? 'Seating' : 'Decor';
    const key = `${group}|${type.name}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const groups = (['Stage', 'Seating', 'Decor'] as const).map((g) => ({
    name: g,
    lines: [...counts].filter(([k]) => k.startsWith(`${g}|`)).map(([k, n]) => (n > 1 ? `${k.split('|')[1]} × ${n}` : k.split('|')[1])),
  }));
  return { groups: groups.filter((g) => g.lines.length), seats: seatPositions(items).length, total: totalOf(items, currentPrices().rates) };
}
