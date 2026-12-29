// A venue built from measurements: the same data as docs/sample-venue-pack/venue.json.
//
// Measurement convention: stand inside and face a wall, `fromLeft` is measured from that wall's left corner.
// Pillars and the stage use plan coordinates: x from the left wall, y from the entrance wall.
// In the 3D world the hall is centred on the origin, floor at y = 0, entrance wall at +Z, stage wall at -Z.

import { parseModel, type SpaceModel } from './model';

export const WALL_NAMES = ['entrance', 'stage', 'left', 'right'] as const;
export type WallName = (typeof WALL_NAMES)[number];
export const WALL_T = 0.3;

export interface Opening {
  type: 'door' | 'window';
  name: string;
  fromLeft: number;
  width: number;
  height: number;
  /** bottom of a window above the floor; 0 for doors */
  sill: number;
  /** how it looks: a shut door, an open two-leaf gate, or bars. Default: open doorway, glazed window. */
  style?: 'closed' | 'gate' | 'grille';
  color?: string;
}

/** A flat picture on a wall: a door, a sign or a hanging as the video saw it. */
export interface WallPhoto {
  wall: WallName;
  fromLeft: number;
  width: number;
  /** its lower edge above the floor */
  sill: number;
  height: number;
  /** a data: URL only, so that a venue file never makes the viewer call out */
  tex: string;
}
export const PHOTO = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
export const PHOTO_MAX = 200_000;

/** What a loose piece of furniture or a feature of the room is, so that it can be drawn as that thing. */
export const ITEM_KINDS = ['table', 'chair', 'sofa', 'armchair', 'bed', 'fireplace', 'bookcase', 'piano', 'clock', 'painting', 'mirror',
  'chandelier', 'lamp', 'rug', 'curtain', 'plant', 'tv', 'desk', 'bench', 'stage', 'mandap', 'arch', 'box'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** Something built into the space that guests and decor must keep off. Plan coordinates, like the stage. */
export interface Fixture {
  /** `item` is any other furniture or feature seen in the real space: `kind` says what it is */
  type: 'stairs' | 'cabinet' | 'item';
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  /** the wall the stairs climb towards, or the wall a cabinet or item stands against (its back is to that wall) */
  wall: WallName;
  kind?: ItemKind;
  name?: string;
  /** height of the underside above the floor: 0 for things that stand, more for pictures and chandeliers */
  elev?: number;
  color?: string;
  /** for a block of chair rows: measured distance between rows and between chairs in a row, metres */
  pitch?: number;
  gap?: number;
}

export interface HallSpec {
  name: string;
  size: { width: number; length: number; height: number };
  /** compass direction, degrees from north, faced when standing at the main door looking in; see compass.ts */
  bearing?: number;
  walls: Record<WallName, Opening[]>;
  pillars: { x: number; y: number; size: number }[];
  stage: { x: number; y: number; width: number; depth: number; height: number } | null;
  services: { name: string; wall: WallName; fromLeft: number }[];
  rules: string[];
  fixtures?: Fixture[];
  /** 'checker' draws small red and cream tiles */
  floor?: 'checker';
  /** plain floor colour (used with a photo detail layer) */
  floorColor?: string;
  pillarColor?: string;
  wallColor?: string;
  photos?: WallPhoto[];
  /** the real place built from shapes: drawn instead of the four plain walls */
  model?: SpaceModel;
  /** [camera, looks at] points along the walk in the video the design was made from; the preview repeats it */
  filmed?: [V3, V3][];
}

export type V2 = [number, number];
type V3 = [number, number, number];

export const wallLength = (h: HallSpec, w: WallName) => (w === 'entrance' || w === 'stage' ? h.size.width : h.size.length);

/** For each wall: its left corner (seen from inside), the direction to the right, and the direction out of the hall. */
export function wallFrame(h: HallSpec, w: WallName): { origin: V2; dir: V2; out: V2 } {
  const x = h.size.width / 2;
  const z = h.size.length / 2;
  if (w === 'entrance') return { origin: [x, z], dir: [-1, 0], out: [0, 1] };
  if (w === 'stage') return { origin: [-x, -z], dir: [1, 0], out: [0, -1] };
  if (w === 'left') return { origin: [-x, z], dir: [0, -1], out: [-1, 0] };
  return { origin: [x, -z], dir: [0, 1], out: [1, 0] };
}

/** World [x, z] of the point `along` metres from a wall's left corner, pushed `out` metres outwards. */
export function onWall(h: HallSpec, w: WallName, along: number, out = 0): V2 {
  const f = wallFrame(h, w);
  return [f.origin[0] + f.dir[0] * along + f.out[0] * out, f.origin[1] + f.dir[1] * along + f.out[1] * out];
}

export const planToWorld = (h: HallSpec, x: number, y: number): V2 => [x - h.size.width / 2, h.size.length / 2 - y];

/** World rectangle of the fixed stage. */
export function stageRect(h: HallSpec) {
  const s = h.stage;
  if (!s) return null;
  const [minX, maxZ] = planToWorld(h, s.x, s.y);
  return { minX, maxX: minX + s.width, minZ: maxZ - s.depth, maxZ, height: s.height };
}

/** Centre of the main door (the widest door in the entrance wall), as world x. */
export function mainDoorX(h: HallSpec): number | null {
  const doors = h.walls.entrance.filter((o) => o.type === 'door').sort((a, b) => b.width - a.width);
  return doors.length ? onWall(h, 'entrance', doors[0].fromLeft + doors[0].width / 2)[0] : null;
}

type Result = { hall: HallSpec } | { error: string };

const isColour = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** Read and check venue data from a file or the form. Returns a message a manager can act on when it is wrong. */
export function parseHall(input: unknown): Result {
  const d = input as any;
  if (!d || typeof d !== 'object' || !d.size) return { error: 'This is not a venue file: it has no hall size.' };
  const problems: string[] = [];
  const num = (v: unknown, label: string, min: number, max: number) => {
    const n = typeof v === 'string' && v.trim() === '' ? NaN : Number(v);
    if (v === null || v === undefined || !Number.isFinite(n) || n < min || n > max) {
      problems.push(`${label} must be between ${min} and ${max} m.`);
      return min;
    }
    return n;
  };

  const size = {
    width: num(d.size.width, 'Hall width', 3, d.model ? 300 : 80),
    length: num(d.size.length, 'Hall length', 3, d.model ? 300 : 80),
    height: num(d.size.height, 'Ceiling height', 2.2, d.model ? 40 : 15),
  };
  if (problems.length) return { error: problems.join(' ') };

  const hall: HallSpec = {
    name: String(d.name || 'My hall').slice(0, 60),
    size,
    walls: { entrance: [], stage: [], left: [], right: [] },
    pillars: [],
    stage: null,
    services: [],
    rules: Array.isArray(d.rules) ? d.rules.map(String).slice(0, 20) : [],
  };
  if (Number.isFinite(Number(d.bearing))) hall.bearing = ((Number(d.bearing) % 360) + 360) % 360;

  for (const w of WALL_NAMES) {
    const len = wallLength(hall, w);
    const list: any[] = Array.isArray(d.walls?.[w]) ? d.walls[w] : [];
    for (const [i, o] of list.entries()) {
      const type = o?.type === 'window' ? 'window' : 'door';
      const name = String(o?.name || `${type === 'door' ? 'Door' : 'Window'} ${i + 1}`).slice(0, 40);
      const label = `${name} (${w} wall)`;
      const before = problems.length;
      const fromLeft = num(o?.fromLeft, `${label}: distance from left`, 0, len);
      const width = num(o?.width, `${label}: width`, 0.2, len);
      const sill = type === 'window' ? num(o?.sill ?? 0, `${label}: sill height`, 0, size.height) : 0;
      const height = num(o?.height, `${label}: height`, 0.2, size.height);
      if (problems.length > before) continue;
      if (fromLeft + width > len + 1e-6) problems.push(`${label} does not fit: it ends ${(fromLeft + width).toFixed(2)} m along a ${len} m wall.`);
      else if (sill + height > size.height + 1e-6) problems.push(`${label} is taller than the ceiling.`);
      else {
        const style = (['closed', 'gate', 'grille'] as const).find((s) => s === o?.style);
        hall.walls[w].push({ type, name, fromLeft, width, height, sill, ...(style && { style }), ...(isColour(o?.color) && { color: o.color }) });
      }
    }
    hall.walls[w].sort((a, b) => a.fromLeft - b.fromLeft);
    hall.walls[w].forEach((o, i, all) => {
      if (i && o.fromLeft < all[i - 1].fromLeft + all[i - 1].width - 1e-6) problems.push(`${all[i - 1].name} and ${o.name} overlap on the ${w} wall.`);
    });
  }

  for (const [i, p] of (Array.isArray(d.pillars) ? (d.pillars as any[]) : []).entries()) {
    const before = problems.length;
    const x = num(p?.x, `Pillar ${i + 1}: from left wall`, 0, size.width);
    const y = num(p?.y, `Pillar ${i + 1}: from entrance wall`, 0, size.length);
    const s = num(p?.size ?? 0.5, `Pillar ${i + 1}: size`, 0.1, 3);
    if (problems.length === before) hall.pillars.push({ x, y, size: s });
  }

  if (d.stage) {
    const before = problems.length;
    const s = {
      x: num(d.stage.x, 'Stage: from left wall', 0, size.width),
      y: num(d.stage.y, 'Stage: from entrance wall', 0, size.length),
      width: num(d.stage.width, 'Stage width', 0.5, size.width),
      depth: num(d.stage.depth, 'Stage depth', 0.5, size.length),
      height: num(d.stage.height, 'Stage height', 0.05, 3),
    };
    if (problems.length === before) {
      if (s.x + s.width > size.width + 1e-6 || s.y + s.depth > size.length + 1e-6) problems.push('The fixed stage does not fit inside the hall.');
      else hall.stage = s;
    }
  }

  for (const s of Array.isArray(d.services) ? (d.services as any[]) : []) {
    const w = WALL_NAMES.find((n) => n === s?.wall);
    if (w && Number.isFinite(Number(s.fromLeft))) hall.services.push({ name: String(s.name || 'Service').slice(0, 40), wall: w, fromLeft: Math.max(0, Math.min(wallLength(hall, w), Number(s.fromLeft))) });
  }

  for (const [i, f] of (Array.isArray(d.fixtures) ? (d.fixtures as any[]) : []).entries()) {
    const before = problems.length;
    const type = f?.type === 'cabinet' ? 'cabinet' : f?.type === 'item' ? 'item' : 'stairs';
    const kind = type === 'item' ? (ITEM_KINDS.find((k) => k === f?.kind) ?? 'box') : undefined;
    const label = type === 'item' ? `${String(f?.name || kind)} ${i + 1}` : `${type === 'cabinet' ? 'Cabinet' : 'Stairs'} ${i + 1}`;
    const small = type === 'item' ? 0.03 : 0.2;
    const s = {
      x: num(f?.x, `${label}: from left wall`, 0, size.width),
      y: num(f?.y, `${label}: from entrance wall`, 0, size.length),
      width: num(f?.width, `${label}: width`, small, size.width),
      depth: num(f?.depth, `${label}: depth`, small, size.length),
      height: num(f?.height, `${label}: height`, small, size.height),
    };
    if (problems.length > before) continue;
    if (s.x + s.width > size.width + 1e-6 || s.y + s.depth > size.length + 1e-6) problems.push(`${label} does not fit inside the hall.`);
    else {
      const extra = type === 'item'
        ? { kind, ...(typeof f?.name === 'string' && { name: f.name.slice(0, 40) }), ...(Number.isFinite(Number(f?.elev)) && Number(f.elev) > 0 && { elev: Math.min(Number(f.elev), size.height) }), ...(isColour(f?.color) && { color: f.color }), ...(Number(f?.pitch) >= 0.3 && Number(f?.pitch) <= 3 && { pitch: Number(f.pitch) }), ...(Number(f?.gap) >= 0.25 && Number(f?.gap) <= 2 && { gap: Number(f.gap) }) }
        : {};
      (hall.fixtures ??= []).push({ type, ...s, wall: WALL_NAMES.find((n) => n === f?.wall) ?? 'right', ...extra });
    }
  }
  if (d.floor === 'checker') hall.floor = 'checker';
  if (isColour(d.floorColor)) hall.floorColor = d.floorColor;
  if (isColour(d.pillarColor)) hall.pillarColor = d.pillarColor;
  if (isColour(d.wallColor)) hall.wallColor = d.wallColor;
  for (const p of (Array.isArray(d.photos) ? (d.photos as any[]) : []).slice(0, 24)) {
    const wall = WALL_NAMES.find((n) => n === p?.wall);
    if (!wall || typeof p.tex !== 'string' || p.tex.length > PHOTO_MAX || !PHOTO.test(p.tex)) continue;
    const [fromLeft, width, sill, height] = [p.fromLeft, p.width, p.sill, p.height].map(Number);
    if (fromLeft >= 0 && width > 0 && sill >= 0 && height > 0 && fromLeft + width <= wallLength(hall, wall) + 1e-6 && sill + height <= size.height + 1e-6) (hall.photos ??= []).push({ wall, fromLeft, width, sill, height, tex: p.tex });
  }
  if (d.model) hall.model = parseModel(d.model);
  const point = (p: unknown) => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v));
  if (Array.isArray(d.filmed)) {
    const filmed = d.filmed.slice(0, 400).filter((s: unknown) => Array.isArray(s) && s.length === 2 && s.every(point));
    if (filmed.length > 1) hall.filmed = filmed as [V3, V3][];
  }

  return problems.length ? { error: problems.slice(0, 4).join(' ') } : { hall };
}
