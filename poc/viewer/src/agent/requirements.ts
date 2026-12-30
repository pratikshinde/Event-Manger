// Turns what the model read from a message into answers to the planner's questions. Everything is checked as words
// heard in a video are; what the model made up outside the allowed choices is dropped.

import type { Direction } from '../venue/compass';
import { readBrief } from '../planner/eventFile';
import { areaFrom, type Answered, type Question } from '../planner/questions';

const SIDES: Record<string, Direction> = { front: 'north', right: 'east', back: 'south', left: 'west' };
const LISTS = ['traditional', 'florals', 'balloons', 'lights', 'atEntrance', 'catering'] as const;
export type Language = 'en' | 'hi' | 'kn';

/** the script a message is written in; Hindi or Kannada typed in English letters is only known to the model */
export const scriptOf = (text: string): Language | null => (/[\u0c80-\u0cff]/.test(text) ? 'kn' : /[\u0900-\u097f]/.test(text) ? 'hi' : null);

/**
 * @param said the fields the model filled in
 * @param now the question the person was answering
 * @param so_far everything known before this message
 */
export function answersFrom(said: Record<string, unknown>, now: Question | undefined, so_far: Answered): Answered {
  const brief = readBrief({ ...said, stage: { type: said.stage, wall: SIDES[said.stage_side as string] }, cateringSide: SIDES[said.cateringSide as string] });
  // an empty list from the model means it had nothing to put there, not that the person wants none
  for (const key of LISTS) if (!brief[key]?.length) delete brief[key];
  const out: Answered = { ...brief };
  if (brief.stage) {
    out.stage = { ...so_far.stage, ...Object.fromEntries(Object.entries(brief.stage).filter(([, v]) => v !== undefined)) };
    if (brief.stage.wall) out.side = brief.stage.wall;
  }
  if (typeof said.venue === 'string' && said.venue.trim()) out.venue = said.venue.trim().slice(0, 40);
  const area = typeof said.area === 'string' ? areaFrom(said.area) : null;
  if (area) {
    const [width, length] = area.split('x').map(Number);
    Object.assign(out, { area, hall: { width, length, height: 3 } });
  }
  // "no" and "you decide" answer the question that was asked, unless the message gave that answer itself
  if (now && !(now.id in out)) {
    if (said.none_wanted === true && now.many) Object.assign(out, now.answer([], { ...so_far, ...out }));
    else if (said.usual === true && (now.usual.length || now.many)) Object.assign(out, now.answer(now.usual, { ...so_far, ...out }));
  }
  return out;
}
