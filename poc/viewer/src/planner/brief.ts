// A design brief: what a manager asked for, in a fixed shape. It is written by hand today; the voice agent (Phase 2)
// will produce the same thing from speech. It never holds coordinates: the layout engine works those out.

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
