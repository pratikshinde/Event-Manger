// The agent's look over its own design, by measurement and not by guesswork: doors kept clear, nothing standing in
// anything else or through a pillar or a wall, enough seats, and nothing tall between the chairs and the stage.
// A fix only ever moves or sets out again; it never takes something away.

import type { SceneItem } from '../scene/schema';
import { WALL_NAMES, onWall, planToWorld, type HallSpec } from '../venue/hall';
import { reseat, seatCount } from './designTools';

export interface Problem {
  /** what is wrong, for the person */
  text: string;
  /** the items that could be moved to put it right */
  ids: string[];
}

type Box = { x0: number; x1: number; z0: number; z1: number };
/** `seat`: chairs and tables. `stage`. `stand`: on the floor by a wall. `post`: tall and part of the dressing */
type Kind = 'seat' | 'stage' | 'stand' | 'post';

const n = (i: SceneItem, key: string, usual: number) => (typeof i.params[key] === 'number' ? (i.params[key] as number) : usual);

/** what an item takes of the floor, before it is turned: [across, deep] and what it is */
function size(i: SceneItem): [number, number, Kind] | null {
  const [a, b] = i.span;
  switch (i.typeId) {
    case 'chairRows':
    case 'baithak':
      return [a, b, 'seat'];
    case 'roundTable': {
      const d = n(i, 'diameter', 1.8) + 1;
      return [d, d, 'seat'];
    }
    case 'banquetTable':
      return [a, 2.15, 'seat'];
    case 'cocktailTable':
      return [1.2, 1.2, 'seat'];
    case 'stage':
    case 'stageLed':
    case 'stageRoyal':
      return [a, b, 'stage'];
    case 'stageMandap':
      return [n(i, 'size', 3.5), n(i, 'size', 3.5), 'stage'];
    case 'stageRound':
      return [n(i, 'diameter', 4), n(i, 'diameter', 4), 'stage'];
    case 'stageSweetheart':
      return [3.6 * n(i, 'scale', 1), 2.4 * n(i, 'scale', 1), 'stage'];
    case 'stageJhoola':
    case 'stageCradle':
      return [4.2 * n(i, 'scale', 1), 3.8 * n(i, 'scale', 1), 'stage'];
    case 'stageRunway':
      return [a, n(i, 'width', 1.5), 'stage'];
    case 'cateringCounter':
      return [a, 0.7, 'stand'];
    case 'waterStation':
      return [1.2, 0.7, 'stand'];
    case 'balloonWall':
    case 'floralWall':
      return [a, 0.5, 'stand'];
    case 'flowerStand':
      return [0.45, 0.45, 'post'];
    case 'balloonColumn':
      return [0.6, 0.6, 'post'];
    case 'balloonShape':
      return [n(i, 'size', 2), 0.4, 'post'];
  }
  return null;
}

export function boxOf(i: SceneItem): (Box & { kind: Kind }) | null {
  const s = size(i);
  if (!s) return null;
  const [a, b, kind] = s;
  const [c, t] = [Math.abs(Math.cos(i.rotY)), Math.abs(Math.sin(i.rotY))];
  const [w, d] = [(c * a + t * b) / 2, (t * a + c * b) / 2];
  return { x0: i.pos[0] - w, x1: i.pos[0] + w, z0: i.pos[1] - d, z1: i.pos[1] + d, kind };
}

/** touching is not overlapping */
const hits = (a: Box, b: Box, slack = 0.08) => a.x0 < b.x1 - slack && a.x1 > b.x0 + slack && a.z0 < b.z1 - slack && a.z1 > b.z0 + slack;

const NAMES: Record<string, string> = {
  chairRows: 'the chairs', roundTable: 'a round table', banquetTable: 'a dining table', baithak: 'the floor seating', cocktailTable: 'a standing table',
  stage: 'the stage', stageLed: 'the stage', stageRoyal: 'the stage', stageMandap: 'the mandap', stageRound: 'the stage', stageSweetheart: 'the sofa', stageJhoola: 'the swing', stageCradle: 'the cradle', stageRunway: 'the runway',
  cateringCounter: 'the food counter', waterStation: 'the water station', balloonWall: 'the balloon wall', floralWall: 'the flower wall', flowerStand: 'a flower stand', balloonColumn: 'a balloon column', balloonShape: 'the balloon heart',
};
const name = (i: SceneItem) => NAMES[i.typeId] ?? 'a decoration';
/** "the chairs are", "the stage is" */
const verb = (i: SceneItem, one: string, many: string) => (i.typeId === 'chairRows' ? many : one);

/** the floor to keep clear inside each door */
function doorways(hall: HallSpec) {
  return WALL_NAMES.flatMap((wall) =>
    hall.walls[wall]
      .filter((o) => o.type === 'door')
      .map((o) => {
        const half = Math.min(o.width, 1.2) / 2;
        const mid = o.fromLeft + o.width / 2;
        const [ax, az] = onWall(hall, wall, mid - half);
        const [bx, bz] = onWall(hall, wall, mid + half);
        const DEPTH = 0.8;
        const inward = { left: [DEPTH, 0], right: [-DEPTH, 0], entrance: [0, -DEPTH], stage: [0, DEPTH] }[wall];
        const xs = [ax, bx, ax + inward[0], bx + inward[0]];
        const zs = [az, bz, az + inward[1], bz + inward[1]];
        return { name: o.name, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
      }),
  );
}

/** pillars, stairs and built-in cabinets */
function solids(hall: HallSpec): (Box & { name: string })[] {
  return [
    ...hall.pillars.map((p) => {
      const [x, z] = planToWorld(hall, p.x, p.y);
      return { name: 'a pillar', x0: x - p.size / 2, x1: x + p.size / 2, z0: z - p.size / 2, z1: z + p.size / 2 };
    }),
    ...(hall.fixtures ?? [])
      .filter((f) => f.type !== 'item')
      .map((f) => {
        const [x, z] = planToWorld(hall, f.x, f.y);
        return { name: f.type === 'stairs' ? 'the stairs' : 'a cabinet', x0: x, x1: x + f.width, z0: z - f.depth, z1: z };
      }),
  ];
}

const clash = (a: Kind, b: Kind) => (a === 'seat' || b === 'seat' ? true : a === 'stand' && b !== 'post' ? true : b === 'stand' && a !== 'post');

export function checkDesign(hall: HallSpec, items: SceneItem[], wanted?: number): Problem[] {
  const out: Problem[] = [];
  const add = (text: string, ids: string[]) => {
    const same = out.find((p) => p.text === text);
    if (same) same.ids.push(...ids.filter((id) => !same.ids.includes(id)));
    else out.push({ text, ids });
  };
  const floor = items.flatMap((item) => {
    const box = boxOf(item);
    return box ? [{ item, box }] : [];
  });
  const [W, L] = [hall.size.width / 2, hall.size.length / 2];
  const doors = doorways(hall);
  const fixed = solids(hall);
  for (const [k, { item, box }] of floor.entries()) {
    for (const d of doors) if (hits(box, d)) add(`${name(item)} ${verb(item, 'is', 'are')} in the way of the ${d.name.toLowerCase()}.`, [item.id]);
    // a stage's footprint is its whole set, which may brush the wall behind it
    const spare = box.kind === 'stage' ? 0.3 : 0.05;
    if (box.x0 < -W - spare || box.x1 > W + spare || box.z0 < -L - spare || box.z1 > L + spare) add(`${name(item)} ${verb(item, 'goes', 'go')} through a wall.`, [item.id]);
    for (const s of fixed) if (hits(box, s)) add(`${name(item)} ${verb(item, 'stands', 'stand')} in ${s.name}.`, [item.id]);
    for (const other of floor.slice(k + 1))
      if (clash(box.kind, other.box.kind) && hits(box, other.box)) {
        // the decoration is moved rather than the chairs, and the chairs rather than the stage
        const order: Kind[] = ['post', 'stand', 'seat', 'stage'];
        const [first, second] = order.indexOf(box.kind) <= order.indexOf(other.box.kind) ? [item, other.item] : [other.item, item];
        add(`${name(first)} and ${name(second)} are on top of each other.`, [first.id]);
      }
  }
  // tall things between the chairs and the middle of the stage
  const stage = floor.find((f) => f.box.kind === 'stage' && f.item.typeId !== 'stageRunway');
  const seats = floor.filter((f) => f.box.kind === 'seat');
  if (stage && seats.length) {
    const mid = { x: (stage.box.x0 + stage.box.x1) / 2, z: (stage.box.z0 + stage.box.z1) / 2 };
    const sx = seats.reduce((s, f) => s + f.item.pos[0], 0) / seats.length - mid.x;
    const sz = seats.reduce((s, f) => s + f.item.pos[1], 0) / seats.length - mid.z;
    const far = Math.hypot(sx, sz);
    if (far > 2) {
      for (const f of floor) {
        if (f.box.kind !== 'post' && f.box.kind !== 'stand') continue;
        if (f.item.typeId === 'flowerStand' || f.item.typeId === 'cateringCounter' || f.item.typeId === 'waterStation') continue; // low
        const [dx, dz] = [f.item.pos[0] - mid.x, f.item.pos[1] - mid.z];
        const along = (dx * sx + dz * sz) / far;
        // from the middle of the view to its nearest edge, not to its middle: a long wall reaches far
        const reach = ((Math.abs(sz) * (f.box.x1 - f.box.x0) + Math.abs(sx) * (f.box.z1 - f.box.z0)) / 2) / far;
        const aside = Math.abs(dx * sz - dz * sx) / far - reach;
        if (along > 1.5 && along < far && aside < (stage.box.x1 - stage.box.x0) / 4) add(`${name(f.item)} hides the stage from the chairs.`, [f.item.id]);
      }
    }
  }
  const got = wanted ? seatCount(items) : 0;
  if (wanted && got < wanted) add(`Only ${got} of the ${wanted} seats are there.`, []);
  return out.map((p) => ({ ...p, text: p.text[0].toUpperCase() + p.text.slice(1) }));
}

/** the nearest place where an item is in no one's way, or nothing */
function freeSpot(hall: HallSpec, items: SceneItem[], item: SceneItem): SceneItem | undefined {
  const others = items.filter((i) => i.id !== item.id);
  const clear = (moved: SceneItem) => !checkDesign(hall, [...others, moved]).some((p) => p.ids.includes(moved.id));
  const steps: [number, number][] = [];
  for (let x = -16; x <= 16; x++) for (let z = -16; z <= 16; z++) if (x || z) steps.push([x / 4, z / 4]);
  steps.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const [dx, dz] of steps) {
    const moved: SceneItem = { ...item, pos: [Math.round((item.pos[0] + dx) * 100) / 100, Math.round((item.pos[1] + dz) * 100) / 100] };
    if (clear(moved)) return moved;
  }
}

export function fixDesign(hall: HallSpec, items: SceneItem[], wanted?: number) {
  let design = items;
  const before = checkDesign(hall, design, wanted);
  // chairs and tables are set out again by the layout rules, kept only if that is better and loses no seat
  const seatIds = new Set(design.filter((i) => boxOf(i)?.kind === 'seat').map((i) => i.id));
  const seats = seatCount(design);
  if (before.some((p) => !p.ids.length || p.ids.some((id) => seatIds.has(id)))) {
    const again = reseat(hall, design, Math.max(seats, wanted ?? 0));
    if (seatCount(again) >= seats && checkDesign(hall, again, wanted).length < before.length) design = again;
  }
  // then each decoration that is still in the way is moved as little as possible
  for (const problem of checkDesign(hall, design, wanted))
    for (const id of problem.ids) {
      const item = design.find((i) => i.id === id);
      const kind = item && boxOf(item)?.kind;
      if (!item || (kind !== 'post' && kind !== 'stand') || !checkDesign(hall, design).some((p) => p.ids.includes(id))) continue;
      const moved = freeSpot(hall, design, item);
      if (moved) design = design.map((i) => (i.id === id ? moved : i));
    }
  const left = checkDesign(hall, design, wanted);
  return { items: design, changed: design !== items, fixed: before.filter((p) => !left.some((q) => q.text === p.text)).map((p) => p.text), left };
}
