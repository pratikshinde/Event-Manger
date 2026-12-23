// How the design is priced: every kind of item has one rate in rupees, per piece, metre, square metre or chair.
// Chairs at tables and in rows are counted and priced on their own line, as decorators quote them.

import { allDecor, defaultParams, getDecor, type DecorType } from '../decor/registry';
import type { SceneItem } from '../scene/schema';
import { seatPositions } from '../present/stops';

export interface Prices {
  /** rupees, by decor type id, plus "chair" */
  rates: Record<string, number>;
  /** percent */
  gst: number;
  business: string;
  phone: string;
  terms: string;
}

export type Unit = 'piece' | 'metre' | 'sq m' | 'chair' | 'seat';

const CHAIRED = new Set(['roundTable', 'banquetTable', 'chairRows']);

export function unitOf(type: DecorType): Unit {
  if (type.id === 'chairRows') return 'chair';
  if (type.id === 'baithak') return 'seat';
  return type.placement === 'line' ? 'metre' : type.placement === 'area' ? 'sq m' : 'piece';
}

const withDefaults = (type: DecorType, item: SceneItem): SceneItem => ({ ...item, params: { ...defaultParams(type), ...item.params } });

/** how much of its unit one item is */
function quantity(type: DecorType, item: SceneItem): number {
  const unit = unitOf(type);
  if (unit === 'piece') return 1;
  if (unit === 'metre') return Math.round(item.span[0] * 10) / 10;
  if (unit === 'sq m') return Math.round(item.span[0] * item.span[1] * 10) / 10;
  return seatPositions([item]).length;
}

/** 2 significant figures */
const tidy = (n: number) => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1);
  return Math.round(n / step) * step;
};

/** Made-up starting rates, so a new company sees a filled list. Every one is meant to be replaced. */
export function sampleRates(): Record<string, number> {
  const rates: Record<string, number> = { chair: 250 };
  for (const type of allDecor()) {
    if (type.id === 'chairRows') continue;
    if (type.id === 'roundTable') rates[type.id] = 2500;
    else if (type.id === 'banquetTable') rates[type.id] = 1200;
    else {
      const item: SceneItem = { id: 'rate', typeId: type.id, pos: [0, 0], rotY: 0, span: [...type.defaultSpan], params: defaultParams(type) };
      const demo = type.quote(item).reduce((s, l) => s + l.amount, 0);
      rates[type.id] = tidy((demo * 85) / (quantity(type, item) || 1));
    }
  }
  return rates;
}

export interface Line {
  key: string;
  name: string;
  unit: Unit;
  qty: number;
  rate: number;
  amount: number;
}

/** One line for each kind of item in the design, and one for all the chairs. */
export function quoteLines(items: SceneItem[], rates: Record<string, number>): Line[] {
  const qty = new Map<string, { name: string; unit: Unit; qty: number }>();
  const add = (key: string, name: string, unit: Unit, n: number) => {
    const line = qty.get(key) ?? { name, unit, qty: 0 };
    line.qty += n;
    qty.set(key, line);
  };
  let chairs = 0;
  for (const raw of items) {
    const type = getDecor(raw.typeId);
    if (!type) continue;
    const item = withDefaults(type, raw);
    if (CHAIRED.has(type.id)) chairs += seatPositions([item]).length;
    if (type.id !== 'chairRows') add(type.id, type.name, unitOf(type), quantity(type, item));
  }
  if (chairs) add('chair', 'Chair', 'chair', chairs);
  return [...qty].map(([key, l]) => {
    const rate = rates[key] ?? 0;
    const n = Math.round(l.qty * 10) / 10;
    return { key, ...l, qty: n, rate, amount: Math.round(n * rate) };
  });
}

export function totals(lines: Line[], gst: number) {
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const tax = Math.round((subtotal * gst) / 100);
  return { subtotal, tax, total: subtotal + tax };
}

export const totalOf = (items: SceneItem[], rates: Record<string, number>) => totals(quoteLines(items, rates), 0).subtotal;
