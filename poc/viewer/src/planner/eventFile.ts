// Reads the file the video step writes (pipeline/video_to_event.ps1): what was asked for out loud, the room's size and
// the filmed path. The speech model can be wrong or incomplete, so everything is checked and then shown for review.

import { parseHall, type HallSpec } from '../venue/hall';
import type { DesignBrief } from './brief';
import { THEMES, USUAL, type EventType } from './generate';
import { readLook, type RoomLook } from './roomLook';
import { readPhotos, type Photo } from './photos';

type V3 = [number, number, number];

export interface EventFile {
  name: string;
  /** what was heard, in English */
  heard: string;
  /** only what was actually said; the rest is left to the usual choices */
  said: Partial<DesignBrief>;
  /** estimated room size in metres */
  room?: { width: number; length: number; height: number };
  filmed: [V3, V3][];
  /** what the room looked like */
  look?: RoomLook;
  /** the room itself, built from the video; used in place of one drawn from `look` */
  venue?: HallSpec;
  /** real pictures from the video, as the camera saw them */
  photos?: Photo[];
  /** the middle of the room [x, z] in the camera's frame, when the walls were found */
  middle?: [number, number];
  /** the room could not be followed well, so its size is probably wrong */
  unsure?: boolean;
}

const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const LISTS = {
  balloons: ['arch', 'garland', 'columns', 'heart', 'wall'],
  florals: ['arch', 'stands', 'marigold', 'wall'],
  lights: ['fairy', 'drape', 'uplighters'],
  traditional: ['toran', 'rangoli', 'lamps', 'kalash', 'banana', 'urli', 'umbrellas', 'lanterns', 'pandal'],
  atEntrance: ['carpet', 'sign', 'gate', 'planters', 'lamps'],
  catering: ['counter', 'water'],
} as const;
const STAGES = ['none', 'platform', 'mandap', 'royal', 'jhoola', 'cradle', 'sweetheart', 'led', 'round', 'runway'];
const SEATING = ['rows', 'round', 'banquet', 'floor', 'standing'];

/* eslint-disable @typescript-eslint/no-explicit-any */
const one = <T extends string>(v: unknown, allowed: readonly T[]) => (allowed.includes(v as T) ? (v as T) : undefined);
const within = (v: unknown, min: number, max: number) => (Number.isFinite(Number(v)) && v !== null ? Math.round(Math.min(max, Math.max(min, Number(v))) * 10) / 10 : undefined);

export function readBrief(b: any): Partial<DesignBrief> {
  const out: any = {
    event: one(b?.event, Object.keys(USUAL) as EventType[]),
    guests: Number(b?.guests) > 0 ? Math.min(5000, Math.round(Number(b.guests))) : undefined,
    entrance: one(b?.entrance, DIRECTIONS),
    seating: one(b?.seating, SEATING),
    theme: one(b?.theme, Object.keys(THEMES)),
    cateringSide: one(b?.cateringSide, DIRECTIONS),
    message: typeof b?.message === 'string' && b.message.trim() ? b.message.trim().slice(0, 40) : undefined,
  };
  const stage = { type: one(b?.stage?.type, STAGES), wall: one(b?.stage?.wall, DIRECTIONS), facing: one(b?.stage?.facing, DIRECTIONS) };
  if (stage.type || stage.wall || stage.facing) out.stage = stage;
  const photo = one(b?.photoWall?.kind, ['flowers', 'balloons']);
  if (photo) out.photoWall = { kind: photo, wall: one(b.photoWall.wall, DIRECTIONS) };
  for (const [key, allowed] of Object.entries(LISTS)) if (Array.isArray(b?.[key])) out[key] = allowed.filter((v) => b[key].includes(v));
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export function parseEventFile(input: unknown): EventFile | { error: string } {
  const d = input as any;
  if (!d || d.format !== 'venue3d-event') return { error: 'That is not an event file from a video (<name>.event.json).' };
  const w = within(d.hall?.width, 3, 80);
  const l = within(d.hall?.length, 3, 80);
  const h = within(d.hall?.height, 3, 15);
  const point = (p: unknown): p is V3 => Array.isArray(p) && p.length === 3 && p.every((v) => Number.isFinite(v));
  const built = d.venue ? parseHall(d.venue) : null;
  return {
    ...(built && 'hall' in built && built.hall.model && { venue: built.hall }),
    name: String(d.name || 'Video').slice(0, 60),
    heard: String(d.heard || '').slice(0, 4000),
    said: readBrief(d.brief),
    ...(w && l && h && { room: { width: w, length: l, height: h } }),
    ...(d.unsure === true && { unsure: true }),
    ...(readLook(d.look) && { look: readLook(d.look) }),
    ...(Array.isArray(d.middle) && d.middle.length === 2 && d.middle.every((v: unknown) => Number.isFinite(v)) && { middle: d.middle as [number, number] }),
    ...(readPhotos(d.photos).length && { photos: readPhotos(d.photos) }),
    filmed: Array.isArray(d.filmed) ? d.filmed.filter((s: any) => Array.isArray(s) && s.length === 2 && point(s[0]) && point(s[1])).slice(0, 400) : [],
  };
}

/** The filmed walk moved to the middle of the hall and kept inside its walls, so the preview never goes through one.
 *  The camera is held high: the walk was filmed in an empty place, and at phone height it would pass through the furniture. */
type Size = NonNullable<EventFile['room']>;

/**
 * The room's size from the estimate and whatever was measured for real. One measured side puts the other right by the
 * same amount, since the video gets the shape of a room better than its scale. The height stays as estimated.
 */
export function withMeasured(guess: Size, typed: Partial<Size>): Size {
  const ratio = (side: 'width' | 'length') => ((typed[side] ?? 0) >= 1 ? typed[side]! / guess[side] : 1);
  const two = (v: number) => Math.round(v * 100) / 100;
  return {
    width: typed.width ?? two(guess.width * ratio('length')),
    length: typed.length ?? two(guess.length * ratio('width')),
    height: typed.height ?? guess.height,
  };
}

export function pathInHall(filmed: [V3, V3][], hall: HallSpec): [V3, V3][] {
  if (filmed.length < 2) return [];
  const { width, length, height } = hall.size;
  const middle = (axis: 0 | 2) => (Math.min(...filmed.map((s) => s[0][axis])) + Math.max(...filmed.map((s) => s[0][axis]))) / 2;
  const [mx, mz] = [middle(0), middle(2)];
  const clamp = (v: number, a: number, b: number) => Math.round(Math.max(a, Math.min(b, v)) * 100) / 100;
  return filmed.map(([eye, look]) => [
    [clamp(eye[0] - mx, 0.4 - width / 2, width / 2 - 0.4), clamp(height - 0.4, 2.2, height - 0.3), clamp(eye[2] - mz, 0.4 - length / 2, length / 2 - 0.4)],
    [clamp(look[0] - mx, -width, width), clamp(look[1], 0, height), clamp(look[2] - mz, -length, length)],
  ]);
}
