// A design brief: what a manager asked for, in a fixed shape. It is written by hand today; the voice agent (Phase 2)
// will produce the same thing from speech. It never holds coordinates: the layout engine works those out.

import { pathInHall, type EventFile } from './eventFile';
import { opposite, type Direction } from '../venue/compass';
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
export function planFromVideo(b: DesignBrief, filmed: EventFile['filmed'], currentHall: HallSpec | null): { plan: Plan; filmed: EventFile['filmed'] } | { error: string } {
  let plan = planFromBrief(b, currentHall);
  if ('error' in plan) return plan;
  if (!b.hall) return { plan, filmed: [] }; // an existing hall: the filmed walk does not belong to it
  const turn = (Math.round((plan.hall.bearing ?? 0) / 90) * 90) % 360;
  if (turn % 180) {
    plan = planFromBrief({ ...b, hall: { ...b.hall, width: b.hall.length, length: b.hall.width } }, currentHall);
    if ('error' in plan) return plan;
  }
  const c = Math.round(Math.cos((turn * Math.PI) / 180));
  const s = Math.round(Math.sin((turn * Math.PI) / 180));
  const turned = ([x, y, z]: [number, number, number]): [number, number, number] => [x * c + z * s, y, z * c - x * s];
  return { plan, filmed: pathInHall(filmed.map(([eye, look]) => [turned(eye), turned(look)]), plan.hall) };
}
