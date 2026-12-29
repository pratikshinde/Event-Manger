// Ready themes: a finished set of answers for the planner, so one click dresses the hall that is open.
// The layout is worked out afresh for each hall, which is why the same theme fits a small room and a large one.

import type { HallSpec } from '../venue/hall';
import { THEMES, USUAL, type Answers, type EventType } from './generate';

/** used when no hall has been built or loaded yet */
const DEFAULT_HALL = { width: 16, length: 24, height: 6 };

export const READY: { event: EventType; name: string; message: string }[] = [
  { event: 'Wedding', name: 'Mandap wedding', message: 'Welcome to our wedding' },
  { event: 'Reception', name: 'Royal reception', message: 'Welcome to our reception' },
  { event: 'Engagement', name: 'Engagement', message: 'Welcome to our engagement' },
  { event: 'Haldi', name: 'Haldi', message: 'Welcome to our haldi' },
  { event: 'Mehendi', name: 'Mehendi', message: 'Welcome to our mehendi' },
  { event: 'Sangeet', name: 'Sangeet night', message: 'Welcome to our sangeet' },
  { event: 'Birthday', name: 'Balloon birthday', message: 'Happy Birthday' },
  { event: 'Naming ceremony', name: 'Naming ceremony', message: 'Welcome to our naming ceremony' },
  { event: 'Corporate', name: 'Corporate event', message: 'Welcome' },
];

export const themeColours = (event: EventType) => {
  const t = THEMES[USUAL[event].theme];
  return [t.p, t.s, t.a];
};

export function themeAnswers(event: EventType, hall: HallSpec | null, guests = 100): Answers {
  const { traditional, ...usual } = USUAL[event];
  return {
    ...usual,
    traditional: [...traditional],
    eventType: event,
    hall: hall ? 'current' : DEFAULT_HALL,
    guests,
    message: READY.find((r) => r.event === event)!.message,
  };
}
