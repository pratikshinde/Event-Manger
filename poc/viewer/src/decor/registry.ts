import type { ReactElement } from 'react';
import type { SceneItem } from '../scene/schema';

// A decor type is a small plug-in: it declares its editable parameters, how it is placed,
// how to draw it and how to price it. Adding a new kind of decor = registering one more of these.
// The palette shows one category at a time, so every variant must declare which category it belongs to.

export const CATEGORIES = ['Indian', 'Stages', 'Balloons', 'Seating', 'Catering', 'Florals','Lights & Drapes', 'Entrance & Outdoor'] as const;
export type Category = (typeof CATEGORIES)[number];

export type ParamSpec =
  | { key: string; label: string; kind: 'number'; min: number; max: number; step: number; default: number; unit?: string }
  | { key: string; label: string; kind: 'color'; default: string }
  | { key: string; label: string; kind: 'select'; options: string[]; default: string }
  | { key: string; label: string; kind: 'text'; default: string };

export interface QuoteLine {
  label: string;
  amount: number;
}

export interface DecorType {
  id: string;
  name: string;
  category: Category;
  /** one line shown on the palette card so managers can tell the variants apart */
  blurb?: string;
  hint: string;
  /** point = click once, line = drag a line, area = drag a rectangle */
  placement: 'point' | 'line' | 'area';
  defaultSpan: [number, number];
  params: ParamSpec[];
  render: (item: SceneItem) => ReactElement;
  quote: (item: SceneItem) => QuoteLine[];
  summary: (item: SceneItem) => string;
}

const types = new Map<string, DecorType>();

export const registerDecor = (t: DecorType) => {
  types.set(t.id, t);
};
export const getDecor = (id: string) => types.get(id);
export const allDecor = () => [...types.values()];
export const defaultParams = (t: DecorType): Record<string, number | string> =>
  Object.fromEntries(t.params.map((p) => [p.key, p.default]));

// Short builders so a decor type's parameter list stays readable.
export const pNum = (key: string, label: string, min: number, max: number, step: number, def: number, unit?: string): ParamSpec => ({
  key, label, kind: 'number', min, max, step, default: def, unit,
});
export const pColor = (key: string, label: string, def: string): ParamSpec => ({ key, label, kind: 'color', default: def });
export const pSelect = (key: string, label: string, options: string[], def?: string): ParamSpec => ({
  key, label, kind: 'select', options, default: def ?? options[0],
});
export const pText = (key: string, label: string, def: string): ParamSpec => ({ key, label, kind: 'text', default: def });
