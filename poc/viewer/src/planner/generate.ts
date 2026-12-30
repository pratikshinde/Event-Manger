// Turns the planner's answers into a design: the hall plus a list of items, ready for the editor.
//
// This is plain geometry, not a language model: the same answers always give the same layout, seat counts are exact,
// and nothing is placed through a pillar or across a door. An AI model can later fill in `Answers` from free text.
//
// World coordinates: stage wall at -Z, entrance wall at +Z, the hall centred on the origin.

import type { SceneItem } from '../scene/schema';
import { capital, degreesOf, hallBearing, opposite, wallDirection, wallTowards, type Direction } from '../venue/compass';
import { WALL_NAMES, WALL_T, mainDoorX, onWall, parseHall, planToWorld, stageRect, wallFrame, wallLength, type HallSpec, type WallName } from '../venue/hall';

export type EventType = 'Wedding' | 'Reception' | 'Engagement' | 'Haldi' | 'Mehendi' | 'Sangeet' | 'Birthday' | 'Naming ceremony' | 'Corporate';
export type Seating = 'rows' | 'round' | 'banquet' | 'floor' | 'standing';
export type StageType = 'none' | 'platform' | 'mandap' | 'royal' | 'jhoola' | 'cradle' | 'sweetheart' | 'led' | 'round' | 'runway';

export interface Answers {
  eventType: EventType;
  /** 'current' = the hall already built in the editor */
  hall: 'current' | { width: number; length: number; height: number };
  seating: Seating;
  guests: number;
  stage: StageType;
  balloons: string[];
  florals: string[];
  lights: string[];
  entrance: string[];
  /** Indian touches: toran, rangoli, brass lamps, kalash, banana plants and so on */
  traditional?: string[];
  theme: ThemeName;
  message: string;
  /** compass side the stage should be on; default: the wall facing the main door */
  stageSide?: Direction;
  /** compass side of the main door; only used when a new hall is being made */
  entranceSide?: Direction;
  /** compass side wished for a photo wall */
  photoSide?: Direction;
  /** food and water for the guests: 'counter', 'water' */
  catering?: string[];
  /** compass side or corner for them; default: the right-hand wall near the entrance */
  cateringSide?: Direction;
}

export const THEMES = {
  'Rani pink & gold': { p: '#d81b78', s: '#ffd166', a: '#c9a24d', deep: '#8a0f4a', chair: '#c9a24d', cloth: '#fde8f1' },
  'Maroon & ivory': { p: '#8e1b2f', s: '#fff3dc', a: '#c9a24d', deep: '#6a1024', chair: '#c9a24d', cloth: '#fbf3e4' },
  'Haldi yellow': { p: '#ffab00', s: '#ffe066', a: '#3f7d3a', deep: '#d9620f', chair: '#c9a24d', cloth: '#fff4c2' },
  'Mehendi green': { p: '#4c8c2b', s: '#ffd21f', a: '#e0457b', deep: '#1f5130', chair: '#c9a24d', cloth: '#f1f6dd' },
  'Peacock blue': { p: '#0f7c8c', s: '#ffd27a', a: '#c9a24d', deep: '#123c5a', chair: '#c9a24d', cloth: '#eaf5f6' },
  'Pink & white': { p: '#ff8fab', s: '#fff0f3', a: '#c9a24d', deep: '#8c2f39', chair: '#c9a24d', cloth: '#fdf1f4' },
  'Red & gold': { p: '#b01e3a', s: '#ffd27a', a: '#c9a24d', deep: '#7a1f3d', chair: '#c9a24d', cloth: '#f4efe6' },
  'Blue & silver': { p: '#2563c9', s: '#e8eef7', a: '#9fb4cc', deep: '#1d3461', chair: '#3d5a80', cloth: '#eef3fa' },
  Pastel: { p: '#ffc8dd', s: '#bde0fe', a: '#caffbf', deep: '#8d7bb8', chair: '#e8e0d2', cloth: '#fbf7ef' },
  'Marigold & green': { p: '#ff8f1f', s: '#ffc61a', a: '#3f7d3a', deep: '#8a2f12', chair: '#b5651d', cloth: '#fff3d6' },
} as const;
export type ThemeName = keyof typeof THEMES;

/** What is usually wanted for each kind of event; the manager can change any of it. */
export const USUAL: Record<EventType, { stage: StageType; theme: ThemeName; seating: Seating; balloons: string[]; florals: string[]; lights: string[]; entrance: string[]; traditional: string[] }> = {
  Wedding: { stage: 'mandap', theme: 'Red & gold', seating: 'rows', balloons: [], florals: ['arch', 'stands'], lights: ['fairy'], entrance: ['carpet', 'sign'], traditional: ['toran', 'rangoli', 'lamps', 'kalash', 'banana', 'urli'] },
  Reception: { stage: 'royal', theme: 'Rani pink & gold', seating: 'round', balloons: [], florals: ['arch'], lights: ['fairy'], entrance: ['carpet', 'sign'], traditional: ['toran', 'rangoli', 'urli', 'pandal'] },
  Engagement: { stage: 'royal', theme: 'Maroon & ivory', seating: 'rows', balloons: [], florals: ['arch', 'stands'], lights: ['fairy'], entrance: ['carpet', 'sign'], traditional: ['toran', 'rangoli', 'lamps', 'urli'] },
  Haldi: { stage: 'jhoola', theme: 'Haldi yellow', seating: 'floor', balloons: [], florals: [], lights: [], entrance: ['sign'], traditional: ['toran', 'rangoli', 'banana', 'urli', 'umbrellas'] },
  Mehendi: { stage: 'jhoola', theme: 'Mehendi green', seating: 'floor', balloons: [], florals: [], lights: [], entrance: ['sign'], traditional: ['toran', 'rangoli', 'urli', 'umbrellas', 'lanterns'] },
  Sangeet: { stage: 'royal', theme: 'Peacock blue', seating: 'round', balloons: [], florals: [], lights: ['fairy', 'uplighters'], entrance: ['carpet', 'sign'], traditional: ['toran', 'lamps', 'lanterns'] },
  Birthday: { stage: 'platform', theme: 'Pastel', seating: 'round', balloons: ['arch', 'garland', 'columns'], florals: [], lights: ['fairy'], entrance: ['sign'], traditional: [] },
  'Naming ceremony': { stage: 'cradle', theme: 'Pink & white', seating: 'rows', balloons: ['arch'], florals: [], lights: ['fairy'], entrance: ['sign'], traditional: ['toran', 'rangoli', 'lamps', 'banana', 'urli'] },
  Corporate: { stage: 'led', theme: 'Blue & silver', seating: 'rows', balloons: [], florals: [], lights: ['uplighters'], entrance: ['sign', 'planters'], traditional: [] },
};

export interface Plan {
  hall: HallSpec;
  newHall: boolean;
  items: SceneItem[];
  /** chairs actually placed (standing events: guests the tables cater for) */
  seats: number;
  notes: string[];
}

type P2 = [number, number];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const uid = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** A plain rectangular hall from three numbers: one main door in the middle of the entrance wall. */
export function simpleHall(name: string, width: number, length: number, height: number): { hall: HallSpec } | { error: string } {
  const door = Math.min(2.4, width - 1);
  return parseHall({
    name,
    size: { width, length, height },
    walls: { entrance: [{ type: 'door', name: 'Main door', fromLeft: (width - door) / 2, width: door, height: Math.min(2.6, height - 0.2) }] },
  });
}

/** Parts of [from, to] that are left after cutting out the given ranges. */
function freeRanges(from: number, to: number, cuts: P2[]): P2[] {
  let out: P2[] = [[from, to]];
  for (const [a, b] of cuts) out = out.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y] as P2] : ([[x, a], [b, y]] as P2[]).filter(([u, v]) => v - u > 0.05)));
  return out;
}

/** Doors in a side wall, as ranges of world z, with some clearance. */
function doorRanges(h: HallSpec, wall: WallName): P2[] {
  return h.walls[wall]
    .filter((o) => o.type === 'door')
    .map((o) => {
      const z1 = onWall(h, wall, o.fromLeft)[1];
      const z2 = onWall(h, wall, o.fromLeft + o.width)[1];
      return [Math.min(z1, z2) - 0.4, Math.max(z1, z2) + 0.4] as P2;
    });
}

// ---------- turning the layout towards another wall ----------
//
// The layout below is always worked out with the stage at -Z (the "room frame"). When the manager wants the stage on
// a side wall, the hall is turned so that wall is at -Z, laid out, and the items are turned back.

type SideStage = 'left' | 'right';
const TURN: Record<'stage' | SideStage, number> = { stage: 0, left: Math.PI / 2, right: -Math.PI / 2 };
/** which wall of the turned hall each real wall becomes */
const TURNED: Record<'stage' | SideStage, Record<WallName, WallName>> = {
  stage: { stage: 'stage', entrance: 'entrance', left: 'left', right: 'right' },
  left: { left: 'stage', right: 'entrance', entrance: 'left', stage: 'right' },
  right: { right: 'stage', left: 'entrance', stage: 'left', entrance: 'right' },
};

/** rotate a floor point about the middle of the hall, the same way three.js turns an object by `angle` */
const spin = (x: number, z: number, angle: number): P2 => [x * Math.cos(angle) + z * Math.sin(angle), -x * Math.sin(angle) + z * Math.cos(angle)];

/** The same hall as seen with the chosen side wall as the stage wall. */
function turnHall(h: HallSpec, side: SideStage): HallSpec {
  const back = -TURN[side];
  const size = { width: h.size.length, length: h.size.width, height: h.size.height };
  const room: HallSpec = { ...h, size, walls: { entrance: [], stage: [], left: [], right: [] }, pillars: [], stage: null, services: [] };
  for (const w of WALL_NAMES) {
    const to = TURNED[side][w];
    const f = wallFrame(room, to);
    room.walls[to] = h.walls[w].map((o) => {
      const ends = [o.fromLeft, o.fromLeft + o.width].map((d) => {
        const [x, z] = spin(...onWall(h, w, d), back);
        return (x - f.origin[0]) * f.dir[0] + (z - f.origin[1]) * f.dir[1];
      });
      return { ...o, fromLeft: Math.min(...ends) };
    });
  }
  room.fixtures = h.fixtures?.map((f) => {
    const [x, z] = spin(...planToWorld(h, f.x + f.width / 2, f.y + f.depth / 2), back);
    const [width, depth] = [f.depth, f.width];
    return { ...f, width, depth, x: x + size.width / 2 - width / 2, y: size.length / 2 - z - depth / 2, wall: TURNED[side][f.wall] };
  });
  room.pillars = h.pillars.map((p) => {
    const [x, z] = spin(...planToWorld(h, p.x, p.y), back);
    return { x: x + size.width / 2, y: size.length / 2 - z, size: p.size };
  });
  return room;
}

export function generatePlan(a: Answers, currentHall: HallSpec | null): Plan | { error: string } {
  let hall: HallSpec;
  const newHall = a.hall !== 'current';
  if (a.hall === 'current') {
    if (!currentHall) return { error: 'No hall has been built yet. Choose a size instead.' };
    hall = currentHall;
  } else {
    const r = simpleHall(`${a.eventType} hall`, a.hall.width, a.hall.length, a.hall.height);
    if ('error' in r) return r;
    hall = r.hall;
  }

  // ---------- directions ----------
  // A new hall is oriented to suit the request; an existing one keeps its own bearing.
  const bearing = !newHall ? hallBearing(hall) : a.entranceSide ? degreesOf(opposite(a.entranceSide)) : a.stageSide ? degreesOf(a.stageSide) : hallBearing(currentHall);
  if (newHall || hall.bearing !== undefined) hall = { ...hall, bearing };
  const notes: string[] = [];
  let stageWall = a.stageSide ? wallTowards(bearing, a.stageSide) : 'stage';
  if (hall.stage && stageWall !== 'stage') {
    notes.push(`This hall has a fixed stage, so the stage stays on the ${capital(wallDirection(bearing, 'stage'))} side.`);
    stageWall = 'stage';
  }
  if (stageWall === 'entrance') return { error: `The main door is on the ${capital(wallDirection(bearing, 'entrance'))} side, so a stage there would block it. Choose another side.` };
  const angle = TURN[stageWall];
  const room = stageWall === 'stage' ? hall : turnHall(hall, stageWall);

  const t = THEMES[a.theme];
  /** the hall as the layout sees it, with the stage wall at -Z */
  const { width: W, length: L, height: H } = room.size;
  /** the real hall, for what belongs to the main door */
  const { width: realW, length: realL } = hall.size;
  const items: SceneItem[] = [];
  const push = (typeId: string, [x, z]: P2, params: Record<string, number | string>, span: P2, rotY: number) =>
    items.push({ id: uid(), typeId, pos: [Math.round(x * 100) / 100 + 0, Math.round(z * 100) / 100 + 0], rotY, span, params });
  /** place something in the room frame: stage, seating, decor around them */
  const add = (typeId: string, x: number, z: number, params: Record<string, number | string> = {}, span: P2 = [0, 0], rotY = 0) =>
    push(typeId, angle ? spin(x, z, angle) : [x, z], params, span, rotY + angle);
  /** place something at the main door or outside: it stays with the door, wherever the stage is */
  const addAtDoor = (typeId: string, x: number, z: number, params: Record<string, number | string> = {}, span: P2 = [0, 0], rotY = 0) => push(typeId, [x, z], params, span, rotY);
  /** a line item running from the stage towards the entrance */
  const TOWARDS_DOOR = -Math.PI / 2;

  const small = Math.min(W, L) < 8;
  const has = (list: string[], v: string) => list.includes(v);
  const doorX = mainDoorX(hall) ?? 0;
  const doorW = hall.walls.entrance.find((o) => o.type === 'door')?.width ?? 2;
  const fixed = stageRect(room);

  // ---------- stage ----------
  const base = fixed ? fixed.height : 0; // decor on a fixed stage starts this high
  const sw = fixed ? fixed.maxX - fixed.minX : clamp(W * 0.55, 2.4, 12);
  const sd = fixed ? fixed.maxZ - fixed.minZ : small ? clamp(L * (L < 5.5 ? 0.2 : 0.25), 1, 1.8) : clamp(L * 0.22, 1.8, 5);
  const cx = fixed ? (fixed.minX + fixed.maxX) / 2 : 0;
  const stageBack = fixed ? fixed.minZ : -L / 2 + (small ? 0.15 : 0.35);
  const stageMid = stageBack + sd / 2;
  let stageFront = fixed ? fixed.maxZ : -L / 2;
  const headroom = H - base - 0.2;
  let runway: { length: number; width: number } | null = null;
  const curtainBehind = has(a.lights, 'drape') || has(a.florals, 'marigold');

  let stage = a.stage;
  if (stage === 'led' && headroom < 2.2) {
    notes.push('The ceiling is too low for an LED wall, so I used a platform stage.');
    stage = 'platform';
  }
  const platform = (backdrop: boolean) => {
    const ph = fixed ? 0.2 : Math.min(0.6, H * 0.15);
    const bh = backdrop && !curtainBehind ? clamp(headroom - ph, 0, 3) : 0;
    add('stage', cx, stageMid, { height: ph, backdropHeight: Math.round(bh * 10) / 10, backdropColor: t.deep }, [sw, sd]);
    stageFront = Math.max(stageFront, stageMid + sd / 2);
  };
  if (stage === 'platform') platform(true);
  else if (stage === 'led') {
    const ph = fixed ? 0.2 : 0.6;
    add('stageLed', cx, stageMid, { height: ph, screenHeight: clamp(headroom - ph - 0.3, 1.5, 3.4), screenColor: t.p }, [sw, sd]);
    stageFront = Math.max(stageFront, stageMid + sd / 2);
  } else if (stage === 'sweetheart') {
    const scale = clamp(Math.min(sw / 3.6, headroom / 2.5), 0.7, 1.4);
    add('stageSweetheart', cx, stageMid, { scale: Math.round(scale * 20) / 20, sofaColor: t.deep, flowerColor: t.p, flower2Color: t.s });
    stageFront = Math.max(stageFront, stageMid + Math.min(sd / 2, 1.4 * scale));
  } else if (stage === 'royal') {
    const ph = fixed ? 0.2 : Math.min(0.5, H * 0.14);
    const bh = clamp(headroom - ph - 0.6, 2.2, 3.6);
    const depth = Math.max(sd, 2.6);
    const z = fixed ? stageMid : stageBack + depth / 2;
    add('stageRoyal', cx, z, { height: ph, backdropHeight: Math.round(bh * 10) / 10, drapeColor: t.deep, sofaColor: t.deep }, [clamp(sw, 4, 11), fixed ? sd : depth]);
    stageFront = Math.max(stageFront, z + (fixed ? sd : depth) / 2);
  } else if (stage === 'jhoola' || stage === 'cradle') {
    const scale = Math.round(clamp(Math.min(sw / 4.4, headroom / 3.3, L / 11), 0.6, 1.25) * 20) / 20;
    const z = fixed ? stageMid : Math.max(stageMid, -L / 2 + 2.2 * scale + 0.1);
    add(stage === 'cradle' ? 'stageCradle' : 'stageJhoola', cx, z, { scale, clothColor: t.deep });
    stageFront = Math.max(stageFront, z + 2.15 * scale);
  } else if (stage === 'mandap') {
    const size = clamp(Math.min(sw, sd), 3, 5);
    const low = headroom < 4.2;
    if (low) notes.push('The ceiling is low for a mandap, so it has a flat roof and short pillars.');
    const z = Math.max(stageMid, -L / 2 + size / 2 + 0.2);
    add('stageMandap', cx, z, {
      size,
      platformHeight: fixed || low ? 0.1 : 0.4,
      pillarHeight: low ? 2.4 : 3,
      roof: low ? 'Flat' : 'Dome',
      pillarColor: t.a,
      roofColor: t.deep,
      drapeColor: t.s,
    });
    stageFront = Math.max(stageFront, z + size / 2);
  } else if (stage === 'round') {
    const d = clamp(Math.min(sw, sd + 1), 2, 6);
    const z = fixed ? stageMid : stageBack + d / 2;
    add('stageRound', cx, z, { diameter: Math.round(d * 4) / 4, height: fixed ? 0.2 : 0.5, ringColor: t.p });
    stageFront = Math.max(stageFront, z + d / 2);
  } else if (stage === 'runway') {
    platform(true);
    const len = clamp((L / 2 - 1.8 - stageFront) * 0.6, 0, 8);
    if (len >= 2) runway = { length: len, width: clamp(W * 0.1, 1.2, 1.8) };
    else notes.push('The hall is too short for a runway, so there is only the platform.');
  }
  const stageTop = fixed ? base : 0;
  if (runway) add('stageRunway', cx, stageFront + runway.length / 2, { width: runway.width, height: clamp(fixed ? base : Math.min(0.6, H * 0.15), 0.2, 1.2), edgeColor: t.s }, [runway.length, 0], TOWARDS_DOOR);

  // ---------- seating ----------
  const stands = has(a.florals, 'stands');
  const carpet = has(a.entrance, 'carpet');
  let aisle = small ? 0 : stands ? 1.8 : 1.4;
  if (runway) aisle = Math.max(aisle, runway.width + 0.8);
  const side = small ? 0.2 : 0.9; // walking space along the side walls
  const front = (stage === 'none' && !fixed ? -L / 2 : stageFront) + (small ? 0.3 : 1.5);
  const back = L / 2 - (small ? 0.15 : 1.8);
  const pillars = room.pillars.map((p) => {
    const [x, z] = planToWorld(room, p.x, p.y);
    return { x, z, r: p.size / 2 };
  });
  // Floor kept free for people: in front of every side door, and a walkway from the main door to the aisle when the
  // stage is turned so that this door is at the side.
  const clear = (['left', 'right'] as const).flatMap((wall) =>
    room.walls[wall]
      .filter((o) => o.type === 'door')
      .map((o) => {
        let ends = [o.fromLeft, o.fromLeft + o.width].map((d) => onWall(room, wall, d)[1]);
        const walkway = angle && wall === TURNED[stageWall].entrance;
        // people coming through a wide gate do not need its whole width kept free
        if (walkway && o.width > 2.5) {
          const mid = (ends[0] + ends[1]) / 2;
          ends = [mid - 0.6, mid + 0.6];
        }
        // with no aisle to walk to, a small room only needs a clear step inside the door
        const depth = walkway ? (aisle > 0 ? W / 2 : 1) : 1.5;
        const x0 = wall === 'left' ? -W / 2 : W / 2 - depth;
        return { x0, x1: x0 + depth, z0: Math.min(...ends), z1: Math.max(...ends) };
      }),
  );
  // stairs and built-in cabinets: nothing is set out on them
  const built = [
    ...(room.fixtures ?? []).filter((f) => !(f.type === 'item' && ((f.elev ?? 0) >= 0.9 || f.kind === 'rug' || f.kind === 'painting' || f.kind === 'mirror'))).map((f) => {
      const [x0, z1] = planToWorld(room, f.x, f.y);
      return { x0, x1: x0 + f.width, z0: z1 - f.depth, z1 };
    }),
  ];
  clear.push(...built);
  // the floor just inside a door at the back of the seats stays free, however small the room: people must get in
  const doorsteps = room.walls.entrance
    .filter((o) => o.type === 'door')
    .map((o) => {
      const mid = o.fromLeft + o.width / 2;
      const half = Math.min(o.width, 1.2) / 2;
      const ends = [mid - half, mid + half].map((d) => onWall(room, 'entrance', d)[0]);
      return { x0: Math.min(...ends), x1: Math.max(...ends), z0: L / 2 - 0.8, z1: L / 2 };
    });
  clear.push(...doorsteps);
  /** those and the pillars, which catering must not stand in either */
  const solid = [...built, ...pillars.map((p) => ({ x0: p.x - p.r, x1: p.x + p.r, z0: p.z - p.r, z1: p.z + p.r }))];
  /** stretches of the side walls already in use, as ranges of z */
  const taken: Record<'left' | 'right', P2[]> = { left: [], right: [] };

  // ---------- catering ----------
  // In the corner or side asked for, against a side wall or the wall at the back of the seats, with room in front to
  // serve. Seating keeps out of it.
  const catering = a.catering ?? [];
  if (catering.length) {
    // degrees clockwise from the stage wall, seen from above
    const turn = a.cateringSide ? (degreesOf(a.cateringSide) - degreesOf(wallDirection(bearing, stageWall)) + 360) % 360 : 135;
    const across = Math.round(Math.sin((turn * Math.PI) / 180)); // -1 left, 1 right, 0 neither
    const along = Math.round(Math.cos((turn * Math.PI) / 180)); // 1 stage end, -1 entrance end, 0 middle
    const first: SideStage = across < 0 ? 'left' : 'right';
    const second: SideStage = first === 'left' ? 'right' : 'left';
    if (a.cateringSide && across === 0 && along >= 0) notes.push(`Catering goes along a side wall, so it is at the ${capital(a.cateringSide)} end of one.`);
    const DEPTH = 0.7;
    const SERVE = 0.6;
    const backTaken: P2[] = [];
    /** stretches of the entrance-end wall that doors need, as ranges of x */
    const backDoors = room.walls.entrance
      .filter((o) => o.type === 'door')
      .map((o) => {
        const ends = [o.fromLeft, o.fromLeft + o.width].map((d) => onWall(room, 'entrance', d)[0]);
        return [Math.min(...ends) - 0.3, Math.max(...ends) + 0.3] as P2;
      });
    /** how much of a wall a corner takes up */
    const CORNER = DEPTH + 0.15;
    const stand = (typeId: 'cateringCounter' | 'waterStation', full: number) => {
      const name = typeId === 'cateringCounter' ? 'catering counter' : 'water station';
      /** say so when it could not go where it was asked for */
      const check = (x: number, z: number) => {
        if (a.cateringSide && (across * x < -0.01 || -along * z < -0.01)) notes.push(`There was no room for the ${name} on the ${capital(a.cateringSide)} side, so it is elsewhere.`);
      };
      const colours: Record<string, string> = typeId === 'cateringCounter' ? { clothColor: t.cloth, runnerColor: t.deep } : { clothColor: t.cloth };
      // first only the half of each wall that belongs to the corner asked for, then anywhere there is room
      const walls = across === 0 && along < 0 ? (['back', first, second] as const) : ([first, ...(along < 0 ? (['back'] as const) : []), second] as const);
      // a counter may be shortened to stay on the wall asked for, rather than move across the hall
      const sizes = typeId === 'cateringCounter' && full > 1.2 ? [full, 1.2] : [full];
      for (const [wall, len, anywhere] of [false, true].flatMap((any) => walls.flatMap((w) => sizes.map((l) => [w, l, any] as const)))) {
        const span: P2 = typeId === 'cateringCounter' ? [len, 0] : [0, 0];
        const half = wall === 'back' ? W / 2 : L / 2;
        const reach = DEPTH + SERVE;
        const inFront = solid
          .filter((s) => (wall === 'back' ? s.z1 > L / 2 - reach : wall === 'left' ? s.x0 < -W / 2 + reach : s.x1 > W / 2 - reach))
          .map((s) => (wall === 'back' ? [s.x0, s.x1] : [s.z0, s.z1]) as P2);
        const used = [...(wall === 'back' ? [...backDoors, ...backTaken] : [...doorRanges(room, wall), ...taken[wall]]), ...inFront];
        const wanted = wall === 'back' ? across : -along; // which end of this wall: -1 low, 1 high
        const spots = freeRanges(-half + 0.15, half - 0.15, used).filter(([u, v]) => v - u >= len && (anywhere || wanted === 0 || (wanted > 0 ? v - len / 2 > 0 : u + len / 2 < 0)));
        if (!spots.length) continue;
        if (wall === 'back') {
          const [u, v] = across > 0 ? spots[spots.length - 1] : spots[0];
          const x = across > 0 ? v - len / 2 : across < 0 ? u + len / 2 : (u + v) / 2;
          add(typeId, x, L / 2 - DEPTH / 2 - 0.05, colours, span, Math.PI);
          backTaken.push([x - len / 2 - 0.2, x + len / 2 + 0.2]);
          for (const s of ['left', 'right'] as const) if (s === 'left' ? x - len / 2 < -W / 2 + CORNER : x + len / 2 > W / 2 - CORNER) taken[s].push([L / 2 - CORNER, L / 2]);
          check(x, L / 2);
          clear.push({ x0: x - len / 2, x1: x + len / 2, z0: L / 2 - DEPTH - SERVE, z1: L / 2 });
        } else {
          const [u, v] = along > 0 ? spots[0] : spots[spots.length - 1];
          const z = along > 0 ? u + len / 2 : along < 0 ? v - len / 2 : (u + v) / 2;
          const sign = wall === 'left' ? -1 : 1;
          add(typeId, sign * (W / 2 - DEPTH / 2 - 0.05), z, colours, span, (-sign * Math.PI) / 2);
          taken[wall].push([z - len / 2 - 0.2, z + len / 2 + 0.2]);
          if (z + len / 2 > L / 2 - CORNER) backTaken.push(sign < 0 ? [-W / 2, -W / 2 + CORNER] : [W / 2 - CORNER, W / 2]);
          check(sign, z);
          const edge = sign * (W / 2 - DEPTH - SERVE);
          clear.push({ x0: Math.min(edge, sign * (W / 2)), x1: Math.max(edge, sign * (W / 2)), z0: z - len / 2, z1: z + len / 2 });
        }
        return;
      }
      notes.push(`There was no free wall space for the ${name}.`);
    };
    if (catering.includes('counter')) stand('cateringCounter', Math.round(clamp(L * 0.3, 1.8, 4) * 10) / 10);
    if (catering.includes('water')) stand('waterStation', 1.2);
  }

  const inTheWay = (x: number, z: number, hw: number, hd: number) =>
    pillars.some((p) => Math.abs(p.x - x) < hw + p.r && Math.abs(p.z - z) < hd + p.r) || clear.some((c) => x + hw > c.x0 && x - hw < c.x1 && z + hd > c.z0 && z - hd < c.z1);
  const guests = Math.max(0, Math.round(a.guests));
  let seats = 0;

  /** x positions either side of the aisle for things `2*half` wide, nearest the middle first */
  const columns = (half: number, pitch: number, wallGap = side) => {
    const out: number[] = [];
    const inner = aisle / 2 + half;
    for (let x = inner; x + half <= W / 2 - wallGap + 1e-6; x += pitch) out.push(-x, x);
    return out.length ? out : [0];
  };

  const rows = () => {
    const SP = 0.5;
    /** the chairs with rows this far apart, added to any seats already there */
    const fill = (RG: number, from = front, to = back) => {
      const before = seats;
      const open: { x: number; n: number; z: number; rows: number }[] = [];
      for (let z = from + RG / 2; z + RG / 2 <= to + 1e-6 && seats < guests; z += RG) {
        const cuts = [
          ...pillars.filter((p) => Math.abs(p.z - z) < p.r + 0.45).map((p) => [p.x - p.r - 0.25, p.x + p.r + 0.25] as P2),
          ...clear.filter((c) => z + 0.45 > c.z0 && z - 0.45 < c.z1).map((c) => [c.x0, c.x1] as P2),
        ];
        const half = (from: number, to: number, towardsMiddle: 'low' | 'high') =>
          freeRanges(from, to, cuts)
            .map(([u, v]) => ({ u, v, cap: Math.floor((v - u) / SP + 1e-6), towardsMiddle }))
            .filter((r) => r.cap > 0);
        const edge = W / 2 - side;
        const sides = aisle > 0 ? [half(-edge, -aisle / 2, 'high'), half(aisle / 2, edge, 'low')] : [half(-edge, edge, 'low')];
        const caps = sides.map((s) => s.reduce((n, r) => n + r.cap, 0));
        let want = Math.min(guests - seats, caps.reduce((x, y) => x + y, 0));
        // a part-filled last row is shared between the two sides
        const take = caps.map((c) => 0 * c);
        for (let i = 0; want > 0; i = (i + 1) % caps.length) if (take[i] < caps[i]) (take[i]++, want--);
        sides.forEach((ranges, s) => {
          let left = take[s];
          const ordered = sides.length === 2 && s === 0 ? [...ranges].reverse() : ranges; // fill from the aisle outwards
          for (const r of ordered) {
            const n = Math.min(left, r.cap);
            if (!n) continue;
            left -= n;
            seats += n;
            const x = sides.length === 1 ? (r.u + r.v) / 2 : r.towardsMiddle === 'high' ? r.v - (n * SP) / 2 : r.u + (n * SP) / 2;
            const same = open.find((b) => Math.abs(b.x - x) < 0.001 && b.n === n && Math.abs(b.z + b.rows * RG - z) < 0.001);
            if (same) same.rows++;
            else open.push({ x, n, z, rows: 1 });
          }
        });
      }
      const total = seats;
      seats = before;
      return { open, total, RG };
    };
    let best = fill(0.9);
    // a small room takes more rows when they are set a little closer
    if (small && best.total < guests) {
      const close = fill(0.75);
      if (close.total > best.total) {
        best = close;
        notes.push('The rows are closer together than usual, so that more people can sit.');
      }
    }
    // still short: use the walking space in front of the stage and at the back, which a few guests matter more than
    if (best.total < guests) {
      const tight = fill(0.75, front - (small ? 0.2 : 1.1), L / 2 - 0.3);
      if (tight.total > best.total) {
        best = tight;
        notes.push('The space is tight, so the chairs are closer to the stage and the back wall than usual.');
      }
    }
    const { open, RG } = best;
    seats = best.total;
    for (const b of open)
      add('chairRows', b.x, b.z + ((b.rows - 1) * RG) / 2, { seatSpacing: SP, rowSpacing: RG, aisleEvery: 0, chairColor: t.chair }, [b.n * SP + 0.002, b.rows * RG + 0.002]);
  };
  if (guests > 0 && a.seating === 'round') {
    // The usual table with room to walk by the walls. Where that cannot seat everyone, the tables and walls come closer,
    // then the tables shrink: [diameter, chairs, walking space by the wall, space between columns]
    const sizes = (small ? [[1.2, 6, side, 0.5]] : [[1.8, 8, side, 0.5], [1.8, 8, 0.3, 0.3], [1.5, 7, 0.3, 0.3], [1.2, 6, 0.3, 0.3]]) as [number, number, number, number][];
    const choices = sizes.map(([d, per, wallGap, between]) => {
      const r = d / 2 + (small ? 0.55 : 0.6);
      const xs = columns(r, 2 * r + between, wallGap);
      // tables that fit between the front and the back, without doors and pillars taken into account
      let places = 0;
      for (let z = front + r; z + r <= back + 1e-6; z += 2 * r + 0.3) places += xs.filter((x) => !inTheWay(x, z, r, r)).length;
      return { d, per, r, xs, holds: places * per };
    });
    const chosen = choices.find((c) => c.holds >= guests) ?? choices.reduce((best, c) => (c.holds > best.holds ? c : best));
    const { d, per, r, xs } = chosen;
    if (chosen !== choices[0]) notes.push('The tables are closer or smaller than usual, so that more people can sit.');
    for (let z = front + r; z + r <= back + 1e-6 && seats < guests; z += 2 * r + 0.3)
      for (const x of xs) {
        if (seats >= guests || inTheWay(x, z, r, r)) continue;
        const n = clamp(guests - seats, 4, per);
        add('roundTable', x, z, { seats: n, diameter: d, clothColor: t.cloth, chairColor: t.chair });
        seats += n;
      }
  } else if (guests > 0 && a.seating === 'banquet') {
    const HALF = 1.075;
    const depth = Math.min(12, back - front);
    const perSide = Math.floor((depth - 0.3) / 0.65);
    if (perSide >= 2)
      for (const x of columns(HALF, 2 * HALF + 0.8)) {
        if (seats >= guests) break;
        const n = Math.min(perSide, Math.ceil((guests - seats) / 2));
        const len = Math.max(1.2, n * 0.65 + 0.31);
        const z = front + len / 2;
        if (inTheWay(x, z, HALF, len / 2)) continue;
        add('banquetTable', x, z, { spacing: 0.65, width: 1.05, clothColor: t.cloth, runnerColor: t.deep, chairColor: t.chair }, [len, 0], TOWARDS_DOOR);
        seats += 2 * Math.floor((len - 0.3) / 0.65);
      }
  } else if (guests > 0 && a.seating === 'floor') {
    const colours = a.eventType === 'Haldi' ? 'Haldi' : a.eventType === 'Mehendi' ? 'Mehendi' : a.theme === 'Maroon & ivory' || a.theme === 'Red & gold' ? 'Royal' : 'Festive';
    const edge = W / 2 - (small ? 0.2 : 0.7);
    const each = Math.floor((edge - aisle / 2) / 1.7 + 1e-6);
    const blocks = aisle > 0 && each >= 1 ? [-1, 1].map((s) => ({ x: s * (aisle / 2 + (each * 1.7) / 2), n: each })) : [{ x: 0, n: Math.floor((W - 0.4) / 1.7) }];
    let left = guests;
    blocks.forEach((b, i) => {
      if (b.n < 1 || left <= 0) return;
      let share = Math.ceil(left / (blocks.length - i));
      // each side is filled from the front, in as many pieces as the doors and walkways leave
      const cuts = clear.filter((c) => b.x + (b.n * 1.7) / 2 > c.x0 && b.x - (b.n * 1.7) / 2 < c.x1).map((c) => [c.z0, c.z1] as P2);
      for (const [from, to] of freeRanges(front, back, cuts)) {
        const zRows = Math.floor((to - from) / 1.3 + 1e-6);
        const want = Math.min(share, b.n * 2 * zRows);
        if (want <= 0) continue;
        const rowsNeeded = Math.ceil(want / (2 * b.n));
        add('baithak', b.x, from + (rowsNeeded * 1.3) / 2, { colours, seats: want }, [b.n * 1.7 + 0.002, rowsNeeded * 1.3 + 0.002]);
        seats += want;
        left -= want;
        share -= want;
      }
    });
  } else if (guests > 0 && a.seating === 'standing') {
    const tables = Math.ceil(guests / 6);
    let placed = 0;
    for (let z = front + 0.6; z + 0.6 <= back && placed < tables; z += 2.2)
      for (const x of columns(0.6, 2.2)) {
        if (placed >= tables || inTheWay(x, z, 0.6, 0.6)) continue;
        add('cocktailTable', x, z, { clothColor: t.deep });
        placed++;
      }
    seats = Math.min(guests, placed * 6);
  }
  if (guests > 0 && a.seating === 'rows') rows();
  else if (guests > 0 && a.seating !== 'standing' && seats === 0) {
    rows();
    if (seats > 0) notes.push('Tables do not fit in the space left, so I set out chairs instead.');
  }
  if (a.seating !== 'standing' && seats < guests) notes.push(`Only ${seats} of ${guests} seats fit with this stage and seating style, keeping the doors clear. Try rows, a smaller stage or a bigger hall.`);
  if (a.seating === 'standing' && seats < guests) notes.push(`Standing tables fit for about ${seats} of ${guests} guests.`);

  // ---------- balloons, florals, lights ----------
  const behind = stage === 'none' && !fixed ? -L / 2 + 0.3 : stageBack;
  const wide = stage === 'none' && !fixed ? Math.min(W - 1, 8) : sw;
  const over = (h: number, min: number) => Math.max(min, Math.min(h, H - stageTop - 0.25));
  const balloon = { color1: t.p, color2: t.s, color3: t.a };
  const petals = { flower1: t.p, flower2: t.s };

  if (has(a.balloons, 'arch')) addAtDoor('balloonArch', doorX, realL / 2 + 0.8, { ...balloon, height: Math.min(3, H), ...(small && { size: 0.13, spread: 0.14 }) }, [doorW + (small ? 0.2 : 0.8), 0]);
  if (has(a.balloons, 'garland')) add('balloonGarland', cx, behind + 0.35, { ...balloon, height: over(2.6, 1) }, [Math.max(1.5, wide - 0.4), 0]);
  if (has(a.balloons, 'columns')) {
    const z = stage === 'none' && !fixed ? -L / 2 + 0.6 : stageFront - 0.35;
    for (const s of [-1, 1]) add('balloonColumn', cx + s * (wide / 2 - 0.35), z, { ...balloon, height: over(2.4, 1) });
  }
  if (has(a.balloons, 'heart')) {
    const busy = stage === 'sweetheart' || stage === 'mandap' || stage === 'led';
    add('balloonShape', busy ? cx - wide / 2 + 0.9 : cx, behind + 0.55, { ...balloon, shape: 'Heart', size: Math.min(busy ? 1.4 : 2.2, over(2.2, 1.2)) });
  }
  if (has(a.florals, 'marigold')) add('garlandCurtain', cx, behind + 0.15, { flower1: t.p, flower2: t.s, height: over(3, 1.5), strandLength: clamp(H - stageTop - 1, 0.8, 2.2) }, [wide, 0]);
  if (has(a.lights, 'drape')) add('drapeCurtain', cx, behind + 0.02 - (fixed ? 0 : 0.15), { color: t.s, valance: t.deep, height: over(3.2, 2) }, [Math.min(W - 0.4, wide + 0.6), 0]);

  // photo walls go against a side wall, as near the entrance as the doors allow
  const wished = a.photoSide ? TURNED[stageWall][wallTowards(bearing, a.photoSide)] : null;
  const photoWall = (typeId: string, usual: 'left' | 'right', params: Record<string, number | string>) => {
    const prefer = wished === 'left' || wished === 'right' ? wished : usual;
    if (a.photoSide && wished !== 'left' && wished !== 'right') notes.push(`Photo walls go along a side of the hall, not the ${capital(a.photoSide)} side.`);
    const len = clamp(L * 0.3, 1.5, 4);
    for (const wall of [prefer, prefer === 'left' ? 'right' : 'left'] as const) {
      const spots = freeRanges(-wallLength(room, wall) / 2 + 0.3, L / 2 - 0.5, [...doorRanges(room, wall), ...taken[wall]]).filter(([u, v]) => v - u >= len);
      const last = spots[spots.length - 1];
      if (!last) continue;
      const z = last[1] - len / 2;
      add(typeId, (wall === 'left' ? -1 : 1) * (W / 2 - 0.35), z, params, [len, 0], wall === 'left' ? Math.PI / 2 : -Math.PI / 2);
      taken[wall].push([z - len / 2 - 0.2, z + len / 2 + 0.2]);
      if (wished && wall !== prefer) notes.push('The door was in the way, so a photo wall went on the other side.');
      return;
    }
    notes.push('There was no free wall space for a photo wall without blocking a door.');
  };
  if (has(a.balloons, 'wall')) photoWall('balloonWall', 'left', { ...balloon, color4: t.deep, height: Math.min(2.6, H - 0.3) });
  if (has(a.florals, 'wall')) photoWall('floralWall', 'right', { ...petals, height: Math.min(2.5, H - 0.3) });

  if (has(a.florals, 'arch')) add('floralArch', 0, back + (small ? 0.1 : 0.6), { ...petals, height: Math.max(1.8, Math.min(2.6, H - 0.3)) }, [Math.max(2.2, aisle + 0.8), 0]);
  if (stands) {
    const inWalkway = (x: number, z: number) => clear.some((c) => x >= c.x0 && x <= c.x1 && z > c.z0 - 0.3 && z < c.z1 + 0.3);
    if (aisle > 0 && !runway) {
      for (let z = front + 0.3; z < back - 0.3; z += 2.7) for (const s of [-1, 1]) if (!inWalkway(s * 0.7, z)) add('flowerStand', s * 0.7, z, { ...petals, size: 0.25 });
    } else for (const s of [-1, 1]) add('flowerStand', cx + s * (wide / 2 + 0.5 < W / 2 ? wide / 2 + 0.5 : W / 2 - 0.4), stageFront + 0.4, { ...petals, size: 0.3 });
  }
  if (has(a.lights, 'fairy')) {
    const from = stage === 'none' && !fixed ? -L / 2 + 1 : stageFront + 0.8;
    // one strand every few metres: more than that hides the design when you look from above
    for (let z = from; z <= L / 2 - 0.6; z += 5) add('fairyLights', 0, z, { height: clamp(H - 0.3, 2, 4), sag: 0.3, strands: 1 }, [W - 0.6, 0]);
  }
  if (has(a.lights, 'uplighters')) {
    for (const wall of ['left', 'right'] as const) {
      for (const [u, v] of freeRanges((fixed ? fixed.maxZ : -L / 2) + 0.6, L / 2 - 0.6, [...doorRanges(room, wall), ...taken[wall]])) {
        if (v - u < 1) continue;
        add('uplighters', (wall === 'left' ? -1 : 1) * (W / 2 - 0.25), (u + v) / 2, { color: t.p, spacing: 2, beam: Math.min(2.8, H - 0.5) }, [v - u, 0], Math.PI / 2);
      }
    }
  }

  // ---------- entrance and outside ----------
  const outside = realL / 2 + WALL_T;

  const extra = a.traditional ?? [];
  const marigold = { flower1: '#ff8f1f', flower2: '#ffc61a' };
  if (has(extra, 'toran')) addAtDoor('toranGate', doorX, outside + 0.4, { ...marigold, height: Math.min(3, H - 0.3) }, [doorW + 1, 0]);
  if (has(extra, 'rangoli')) {
    if (carpet) for (const s of [-1, 1]) addAtDoor('rangoli', doorX + s * (doorW / 2 + 1.5), outside + 3.4, { diameter: 1.5, c1: t.p });
    else addAtDoor('rangoli', doorX, outside + 2.6, { diameter: 2, c1: t.p });
  }
  if (has(extra, 'lamps')) {
    addAtDoor('brassLamps', doorX, outside + 1, { spacing: doorW + 1.2 }, [doorW + 1.2, 0]);
    if (stage !== 'none' && stage !== 'royal' && stage !== 'jhoola' && stage !== 'cradle') {
      const half = Math.min(wide / 2 + 0.4, W / 2 - 0.4);
      add('brassLamps', cx, stageFront + 0.3, { spacing: half * 2 }, [half * 2, 0]);
    }
  }
  if (has(extra, 'kalash')) for (const s of [-1, 1]) addAtDoor('kalash', doorX + s * (doorW / 2 + 1.15), outside + 0.4);
  if (has(extra, 'banana')) {
    addAtDoor('bananaPlants', doorX, outside + 0.5, { spacing: doorW + 3.6 }, [doorW + 3.6, 0]);
    const half = wide / 2 + 0.7;
    if (stage !== 'none' && half < W / 2 - 0.5) add('bananaPlants', cx, stageBack + 0.6, { spacing: half * 2, height: Math.min(2.4, H - 0.4) }, [half * 2, 0]);
  }
  if (has(extra, 'urli')) for (const s of [-1, 1]) addAtDoor('urli', doorX + s * Math.min(doorW / 2 + 1, realW / 2 - 0.6), realL / 2 - (small ? 0.4 : 0.9));
  if (has(extra, 'umbrellas')) for (const s of [-1, 1]) addAtDoor('umbrellas', doorX + s * 3.4, outside + 5, {}, [6, 0], TOWARDS_DOOR);
  if (has(extra, 'lanterns')) {
    const from = stage === 'none' && !fixed ? -L / 2 + 2 : stageFront + 2.2;
    for (let z = from; z <= L / 2 - 1; z += 5) add('lanterns', 0, z, { height: clamp(H - 0.35, 2.2, 4.2) }, [W - 0.8, 0]);
  }
  if (has(extra, 'pandal')) {
    const from = stage === 'none' && !fixed ? -L / 2 + 0.3 : stageFront + 0.3;
    if (H >= 3 && L / 2 - 0.3 - from >= 2) add('pandal', 0, (from + L / 2 - 0.3) / 2, { height: H - 0.12, c1: t.deep, c2: t.cloth }, [W - 0.3, L / 2 - 0.3 - from]);
    else notes.push('The hall is too low or too short for ceiling drapes.');
  }
  if (carpet) {
    const from = runway ? stageFront + runway.length + 0.2 : stage === 'none' && !fixed ? front - 0.5 : stageFront + 0.2;
    const width = clamp(aisle ? aisle - 0.6 : 1.2, 1, 1.8);
    const to = outside + 5;
    // one straight run from the stage out through the door only when the door faces the stage
    const straight = !angle && Math.abs(doorX) < 0.8;
    const end = straight ? to : angle ? L / 2 - 1.8 : L / 2 - 0.5;
    if (end - from > 1) add('redCarpet', 0, (from + end) / 2, { width: stands ? 1 : width, posts: 'No posts', color: t.deep }, [end - from, 0], TOWARDS_DOOR);
    const start = angle ? 0 : realL / 2;
    if (!straight) addAtDoor('redCarpet', doorX, (start + to) / 2, { width, color: t.deep }, [to - start, 0], TOWARDS_DOOR);
  }
  if (has(a.entrance, 'sign')) addAtDoor('welcomeSign', doorX + doorW / 2 + 1.2, outside + 2.2, { text: a.message.trim().slice(0, 40) || `Welcome to our ${a.eventType.toLowerCase()}` });
  if (has(a.entrance, 'gate')) addAtDoor('entranceGate', doorX, outside + 7, { c1: t.p, c2: t.s }, [doorW + 3, 0]);
  if (has(a.entrance, 'planters')) for (const s of [-1, 1]) addAtDoor('planters', doorX + s * (doorW / 2 + 2), outside + 0.5, { bloom: t.p }, [3, 0]);
  if (has(a.entrance, 'lamps')) for (const s of [-1, 1]) addAtDoor('lampPosts', doorX + s * 3.6, outside + 5.5, {}, [8, 0], TOWARDS_DOOR);

  return { hall, newHall, items, seats, notes };
}
