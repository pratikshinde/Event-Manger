// The room as the video showed it (pipeline/scripts/room_look.py), built as an ordinary hall: clean walls in their
// colours, the doors and windows where they were seen, pillars and furniture. A side the camera never faced is made up.

import { wallTowards, type Direction } from '../venue/compass';
import { ITEM_KINDS, PHOTO, PHOTO_MAX, WALL_NAMES, wallLength, type Fixture, type HallSpec, type ItemKind, type Opening, type WallName, type WallPhoto } from '../venue/hall';

export interface Seen {
  kind: string;
  /** metres along the wall from its middle, to the right as seen from inside */
  at: number;
  width: number;
  color?: string;
  /** metres above the floor */
  bottom?: number;
  top?: number;
  /** how it looked: a small JPEG cut from the video */
  photo?: string;
}

export interface RoomLook {
  wallColor?: string;
  pillarColor?: string;
  floorColor?: string;
  floor?: 'checker' | 'plain';
  walls: Partial<Record<Direction, Seen[]>>;
  imagined: Direction[];
  /** each filmed wall as one flat picture cut from the video (pipeline/scripts/wall_pictures.py) */
  surfaces?: Partial<Record<Direction, string>>;
}

const SIDES = ['north', 'east', 'south', 'west'] as const;
const picture = (v: unknown) => (typeof v === 'string' && PHOTO.test(v) && v.length <= PHOTO_MAX ? v : undefined);
const metres = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 40 ? v : undefined);
const colour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);

/** Checks what came from the vision model: only known walls, numbers and colours get through. */
export function readLook(input: unknown): RoomLook | undefined {
  const d = input as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!d || typeof d.walls !== 'object' || !d.walls) return undefined;
  const walls: RoomLook['walls'] = {};
  for (const side of SIDES) {
    if (!Array.isArray(d.walls[side])) continue;
    walls[side] = d.walls[side]
      .filter((o: Seen) => typeof o?.kind === 'string' && Number.isFinite(o.at) && Number.isFinite(o.width) && o.width > 0)
      .slice(0, 12)
      .map((o: Seen) => ({ kind: o.kind, at: o.at, width: o.width, color: colour(o.color), bottom: metres(o.bottom), top: metres(o.top), photo: picture(o.photo) }));
  }
  if (!Object.keys(walls).length) return undefined;
  const surfaces: RoomLook['walls'] | Record<string, string> = {};
  for (const side of SIDES) {
    const tex = picture(d.surfaces?.[side]);
    if (tex) (surfaces as Record<string, string>)[side] = tex;
  }
  return {
    ...(Object.keys(surfaces).length && { surfaces: surfaces as Record<string, string> }),
    wallColor: colour(d.wallColor),
    pillarColor: colour(d.pillarColor),
    floorColor: colour(d.floorColor),
    floor: d.floor === 'checker' ? 'checker' : 'plain',
    walls,
    imagined: SIDES.filter((s) => !walls[s]),
  };
}

/** how deep and high each thing stands */
const SHAPE: Record<string, [depth: number, height: number]> = {
  cabinet: [0.5, 1], table: [0.7, 0.8], chair: [0.5, 0.9], plant: [0.4, 0.8], bookcase: [0.4, 1.9], tv: [0.1, 0.8], painting: [0.05, 0.9],
  clock: [0.08, 0.45], curtain: [0.1, 2.4], sofa: [0.8, 0.9], bed: [1.9, 0.6], box: [0.5, 0.9], stairs: [1, 2.4],
};
const HUNG: Record<string, number> = { painting: 1.6, clock: 2, tv: 1.2 };

/** The hall of that size, turned to `bearing`, with everything seen in the video put where it was. */
export function hallFromLook(size: HallSpec['size'], bearing: number, look: RoomLook): HallSpec {
  const hall: HallSpec = {
    name: 'Your room',
    size,
    bearing,
    walls: { entrance: [], stage: [], left: [], right: [] },
    pillars: [],
    stage: null,
    services: [],
    rules: [],
    fixtures: [],
    ...(look.floor === 'checker' && { floor: 'checker' as const }),
    ...(look.floorColor && { floorColor: look.floorColor }),
    ...(look.wallColor && { wallColor: look.wallColor }),
    ...(look.pillarColor && { pillarColor: look.pillarColor }),
  };

  const openings: Record<WallName, Opening[]> = hall.walls;
  const photos: WallPhoto[] = [];
  const open = (wall: WallName, kind: string, at: number, width: number, color?: string, seen?: Seen) => {
    const len = wallLength(hall, wall);
    // slats or bars seen standing on a half wall start where it ends
    const half = kind === 'grille' && (seen?.bottom ?? 0) > 0.5;
    const window = kind === 'window' || half;
    const w = Math.min(Math.max(width, window ? 0.6 : 0.8), kind === 'grille' ? len - 0.2 : 2.6);
    const fromLeft = Math.round(Math.max(0.05, Math.min(len - w - 0.05, len / 2 + at - w / 2)) * 100) / 100;
    if (openings[wall].some((o) => fromLeft < o.fromLeft + o.width + 0.05 && o.fromLeft < fromLeft + w + 0.05)) return;
    const sill = half ? Math.min(Math.round(seen!.bottom! * 100) / 100, 1.5) : window ? 0.9 : 0;
    const height = Math.round(Math.min(half ? Math.max(0.8, (seen!.top ?? 3) - sill) : window ? 1.3 : kind === 'door' ? 2.2 : 2.1, size.height - sill - 0.05) * 100) / 100;
    // the way in stays open: a picture across it would shut the guests out
    if (seen?.photo && kind !== 'grille' && !(wall === 'entrance' && !window)) photos.push({ wall, fromLeft, width: Math.round(w * 100) / 100, sill, height, tex: seen.photo });
    openings[wall].push({
      type: window ? 'window' : 'door',
      name: `${kind[0].toUpperCase()}${kind.slice(1)} ${openings[wall].length + 1}`,
      fromLeft,
      width: Math.round(w * 100) / 100,
      height,
      sill,
      ...((!window || half) && { style: kind === 'door' ? 'closed' : (kind as 'gate' | 'grille') }),
      ...(color && { color }),
    });
  };

  /** a thing of this width and depth standing against a wall, as a rectangle on the floor plan */
  const against = (wall: WallName, at: number, width: number, depth: number) => {
    const len = wallLength(hall, wall);
    const along = Math.max(0, Math.min(len - width, len / 2 + at - width / 2));
    const { width: W, length: L } = size;
    // plan coordinates: x from the left wall, y from the entrance wall
    if (wall === 'stage') return { x: along, y: L - depth, width, depth };
    if (wall === 'entrance') return { x: W - along - width, y: 0, width, depth };
    if (wall === 'left') return { x: 0, y: along, width: depth, depth: width };
    return { x: W - depth, y: L - along - width, width: depth, depth: width };
  };

  for (const side of SIDES) {
    const wall = wallTowards(bearing, side);
    for (const o of look.walls[side] ?? []) {
      if (o.kind === 'door' || o.kind === 'window' || o.kind === 'gate' || o.kind === 'grille') {
        open(wall, o.kind, o.at, o.width, o.color, o);
      } else if (o.kind === 'pillar') {
        const s = Math.max(0.2, Math.min(0.5, o.width));
        const r = against(wall, o.at, s, s);
        const cm = (v: number) => Math.round(v * 100) / 100;
        hall.pillars.push({ x: cm(r.x + r.width / 2), y: cm(r.y + r.depth / 2), size: cm(s) });
      } else if (o.photo) {
        // something hung on the wall: its picture, where and how big it was seen
        const len = wallLength(hall, wall);
        const w = Math.round(Math.max(0.3, Math.min(o.width, 3, len - 0.1)) * 100) / 100;
        const high = Math.round(Math.max(0.3, Math.min((o.top ?? 2.2) - (o.bottom ?? 1.4), 1.6)) * 100) / 100;
        const sill = Math.round(Math.max(0.2, Math.min(o.bottom ?? 1.4, size.height - high - 0.05)) * 100) / 100;
        photos.push({ wall, fromLeft: Math.round(Math.max(0.05, Math.min(len - w - 0.05, len / 2 + o.at - w / 2)) * 100) / 100, width: w, sill, height: high, tex: o.photo });
      } else {
        const [depth, height] = SHAPE[o.kind] ?? SHAPE.box;
        const width = Math.max(0.3, Math.min(o.width, o.kind === 'stairs' ? 2 : 3, wallLength(hall, wall) - 0.1));
        const type: Fixture['type'] = o.kind === 'stairs' ? 'stairs' : o.kind === 'cabinet' ? 'cabinet' : 'item';
        hall.fixtures!.push({
          type,
          wall,
          ...against(wall, o.at, width, depth),
          height: Math.min(height, size.height - 0.1),
          ...(type === 'item' && { kind: ITEM_KINDS.includes(o.kind as ItemKind) ? (o.kind as ItemKind) : 'box' }),
          ...(HUNG[o.kind] && { elev: HUNG[o.kind] }),
          ...(o.color && { color: o.color }),
        });
      }
    }
  }

  // sides never filmed are made up: a window on each, and a door somewhere to come in by
  for (const side of look.imagined) open(wallTowards(bearing, side), 'window', 0, 1.4);
  if (!openings.entrance.some((o) => o.type === 'door')) {
    // the way in: kept from the video's other doors if the entrance side had none
    openings.entrance = openings.entrance.filter((o) => o.fromLeft + o.width < size.width / 2 - 0.8 || o.fromLeft > size.width / 2 + 0.8);
    open('entrance', 'door', 0, 1.6);
  }
  // a picture of the whole wall replaces the drawn doors, windows and cut-outs on it
  for (const side of SIDES) {
    const tex = look.surfaces?.[side];
    if (!tex) continue;
    const wall = wallTowards(bearing, side);
    for (let i = photos.length - 1; i >= 0; i--) if (photos[i].wall === wall) photos.splice(i, 1);
    photos.push({ wall, fromLeft: 0, width: wallLength(hall, wall), sill: 0, height: size.height, tex });
    hall.fixtures = hall.fixtures!.filter((f) => f.wall !== wall || f.type !== 'stairs'); // the picture shows them
  }
  if (photos.length) hall.photos = photos;
  for (const w of WALL_NAMES) openings[w].sort((a, b) => a.fromLeft - b.fromLeft);
  return hall;
}
