// Real-world directions for a hall. A hall stores one number, its `bearing`: the compass direction you face when you
// stand at the main door and look into the hall (towards the -Z wall). Everything else follows from it.

import type { HallSpec, WallName } from './hall';

export const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const degreesOf = (d: Direction) => DIRECTIONS.indexOf(d) * 45;
/** The nearest of the eight compass directions. */
export const directionOf = (degrees: number): Direction => DIRECTIONS[((Math.round(degrees / 45) % 8) + 8) % 8];
export const opposite = (d: Direction) => directionOf(degreesOf(d) + 180);
export const capital = (d: Direction) => d[0].toUpperCase() + d.slice(1);

/** How far each wall is turned from the wall opposite the door, clockwise seen from above. */
const TURN: Record<WallName, number> = { stage: 0, right: 90, entrance: 180, left: 270 };

export const wallDirection = (bearing: number, wall: WallName) => directionOf(bearing + TURN[wall]);

/** The wall that lies in a given direction. When the walls sit at an angle to the compass, the closest one. */
export function wallTowards(bearing: number, d: Direction): WallName {
  const off = (w: WallName) => Math.abs(((((bearing + TURN[w] - degreesOf(d)) % 360) + 540) % 360) - 180);
  return (['stage', 'left', 'right', 'entrance'] as const).reduce((best, w) => (off(w) < off(best) ? w : best));
}

export const hallBearing = (hall: HallSpec | null) => hall?.bearing ?? 0;
