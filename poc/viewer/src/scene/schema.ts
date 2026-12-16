// The design is plain data: a list of items (type + placement + parameters) plus the saved camera views.
// It never contains geometry, so it stays small, can be versioned, and can be rebuilt on any device.

import type { HallSpec } from '../venue/hall';

export interface SceneItem {
  id: string;
  typeId: string;
  /** floor position, metres: [x, z] */
  pos: [number, number];
  /** rotation about the vertical axis, radians */
  rotY: number;
  /** line types: [length, 0]; area types: [width, depth]; point types: [0, 0] */
  span: [number, number];
  params: Record<string, number | string>;
}

/** A named camera position the manager saves; the guided tour flies through them in order. */
export interface SavedView {
  id: string;
  name: string;
  pos: [number, number, number];
  target: [number, number, number];
}

/** Where guests arrive: the walk-through starts here, looking into the venue. */
export interface Entrance {
  pos: [number, number];
  /** 0 = looking toward -Z; positive turns left */
  yaw: number;
}

export interface SceneDoc {
  schemaVersion: 1;
  units: 'm';
  items: SceneItem[];
  views?: SavedView[];
  entrance?: Entrance;
  /** measured venue; absent means the placeholder building */
  hall?: HallSpec;
}
