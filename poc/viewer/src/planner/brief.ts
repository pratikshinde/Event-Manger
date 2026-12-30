// A design brief: what a manager asked for, in a fixed shape. It is written by hand today; the voice agent (Phase 2)
// will produce the same thing from speech. It never holds coordinates: the layout engine works those out.

import { pathInHall, type EventFile } from './eventFile';
import { degreesOf, opposite, type Direction } from '../venue/compass';
import { hallFromLook, type RoomLook } from './roomLook';
import type { HallSpec } from '../venue/hall';
import { USUAL, generatePlan, type Answers, type EventType, type Plan, type Seating, type StageType, type ThemeName } from './generate';

export interface DesignBrief {
  event: EventType;
  guests: number;
  /** leave out to use the hall already built */
  hall?: { width: number; length: number; height: number };
  /** `wall`: the side the stage stands on. `facing`: the way people on it look. Either is enough. */
  stage?: { type?: StageType; wall?: Direction; facing?: Direction };
  /** side of the main door (new halls only) */
  entrance?: Direction;
  photoWall?: { kind: 'flowers' | 'balloons'; wall?: Direction };
  seating?: Seating;
  theme?: ThemeName;
  florals?: string[];
  lights?: string[];
  balloons?: string[];
  traditional?: string[];
  atEntrance?: string[];
  message?: string;
  /** food and water, and the side or corner of the hall for them */
  catering?: ('counter' | 'water')[];
  cateringSide?: Direction;
}

/** Fill in whatever the brief does not say with the usual choices for that kind of event. */
export function briefToAnswers(b: DesignBrief): Answers {
  const u = USUAL[b.event];
  const balloons = [...(b.balloons ?? u.balloons)];
  const florals = [...(b.florals ?? u.florals)];
  if (b.photoWall) {
    const list = b.photoWall.kind === 'flowers' ? florals : balloons;
    if (!list.includes('wall')) list.push('wall');
  }
  return {
    eventType: b.event,
    guests: b.guests,
    hall: b.hall ?? 'current',
    stage: b.stage?.type ?? u.stage,
    seating: b.seating ?? u.seating,
    theme: b.theme ?? u.theme,
    balloons,
    florals,
    lights: b.lights ?? u.lights,
    entrance: b.atEntrance ?? u.entrance,
    traditional: b.traditional ?? u.traditional,
    message: b.message ?? '',
    stageSide: b.stage?.wall ?? (b.stage?.facing && opposite(b.stage.facing)),
    entranceSide: b.entrance,
    photoSide: b.photoWall?.wall,
    catering: b.catering,
    cateringSide: b.cateringSide,
  };
}

export function planFromBrief(b: DesignBrief, currentHall: HallSpec | null): Plan | { error: string } {
  const plan = generatePlan(briefToAnswers(b), currentHall);
  const { wall, facing } = b.stage ?? {};
  if (!('error' in plan) && wall && facing && facing !== opposite(wall)) plan.notes.push(`A stage on the ${wall} side faces ${opposite(wall)}, not ${facing}. I kept it on the ${wall} side.`);
  return plan;
}

/** A design from a video. North is the way the camera faced when the recording started, so the filmed room and path are
 *  in those directions. A hall turned to put its stage east or west has its width and length the other way round. */
export function planFromVideo(b: DesignBrief, filmed: EventFile['filmed'], currentHall: HallSpec | null, look?: RoomLook, venue?: HallSpec): { plan: Plan; filmed: EventFile['filmed']; turn: number } | { error: string } {
  // a filmed room is a new one: north stays the way the camera faced, whatever the hall open before was turned to
  const open = b.hall ? null : currentHall;
  if (b.hall && venue) {
    // the room as built from the video stays as it is: it is not turned, so the stage goes on the side north faced
    const plan = planFromBrief({ ...b, hall: undefined }, venue);
    if ('error' in plan) return plan;
    plan.items = keepInside(plan.items, plan.hall);
    return { plan, filmed: pathInHall(filmed, plan.hall), turn: 0 };
  }
  if (b.hall && look) {
    // the room as filmed, turned so that the wall asked for is the stage wall
    const side = b.entrance ? opposite(b.entrance) : (b.stage?.wall ?? (b.stage?.facing && opposite(b.stage.facing)) ?? 'north');
    const bearing = (Math.round(degreesOf(side) / 90) * 90) % 360;
    const across = bearing % 180 !== 0;
    const room = hallFromLook(across ? { ...b.hall, width: b.hall.length, length: b.hall.width } : b.hall, bearing, look);
    // loose tables, pots and boxes are moved out for a function; stairs and built-in cabinets stay where they are
    room.fixtures = room.fixtures?.filter((f) => f.type !== 'item');
    const plan = planFromBrief({ ...b, hall: undefined }, room);
    if ('error' in plan) return plan;
    plan.items = keepInside(plan.items, plan.hall);
    return { plan, filmed: pathInHall(turnedPath(filmed, bearing), plan.hall), turn: bearing };
  }
  let plan = planFromBrief(b, open);
  if ('error' in plan) return plan;
  if (!b.hall) return { plan, filmed: [], turn: 0 }; // an existing hall: the filmed walk does not belong to it
  const turn = (Math.round((plan.hall.bearing ?? 0) / 90) * 90) % 360;
  if (turn % 180) {
    plan = planFromBrief({ ...b, hall: { ...b.hall, width: b.hall.length, length: b.hall.width } }, open);
    if ('error' in plan) return plan;
  }
  return { plan, filmed: pathInHall(turnedPath(filmed, turn), plan.hall), turn };
}

/** how much room each thing outside the door needs from the wall once it is brought in */
const CLEAR: Record<string, number> = { rangoli: 0.8, balloonArch: 0.3, toranGate: 0.3, welcomeSign: 0.35, brassLamps: 0.4, bananaPlants: 0.45 };

/** things at the door which a small room has no space for, and which hide the room from view */
const AT_DOOR = ['rangoli', 'brassLamps', 'urli', 'bananaPlants', 'balloonArch'];

/** A filmed room is decorated within its own walls: what would stand out in the road comes in through the door. */
export function keepInside<T extends { typeId: string; pos: [number, number]; span?: [number, number] }>(items: T[], hall: HallSpec): T[] {
  const half = [hall.size.width / 2, hall.size.length / 2];
  const small = Math.min(hall.size.width, hall.size.length) < 6;
  const kept = small ? items.filter((item) => !(AT_DOOR.includes(item.typeId) && item.pos[1] > 0)) : items;
  for (const item of kept) {
    const clear = CLEAR[item.typeId] ?? 0.3;
    if (item.span && item.span[0] > hall.size.width - 0.4) item.span = [hall.size.width - 0.4, item.span[1]];
    item.pos = item.pos.map((v, i) => Math.max(-half[i] + clear, Math.min(half[i] - clear, v))) as [number, number];
  }
  return kept;
}

/** the filmed walk in the frame of a hall turned this far from north */
function turnedPath(filmed: EventFile['filmed'], turn: number): EventFile['filmed'] {
  const c = Math.round(Math.cos((turn * Math.PI) / 180));
  const s = Math.round(Math.sin((turn * Math.PI) / 180));
  const turned = ([x, y, z]: [number, number, number]): [number, number, number] => [x * c + z * s, y, z * c - x * s];
  return filmed.map(([eye, look]) => [turned(eye), turned(look)]);
}
