// What the design chat can do to a design. The model only chooses what to change; the exact placing is done by the
// same layout rules as a new design (planner/generate.ts), so nothing lands across a door or through a pillar.
// Every tool takes the design and returns the changed one with a sentence on what really happened.

import { defaultParams, getDecor } from '../decor/registry';
import { THEMES, generatePlan, type Answers, type Seating, type StageType, type ThemeName } from '../planner/generate';
import type { SceneItem } from '../scene/schema';
import { wallDirection, hallBearing } from '../venue/compass';
import type { HallSpec } from '../venue/hall';

export interface Result {
  items: SceneItem[];
  said: string;
  changed: boolean;
}

/** what the model calls a thing: its type here, and how the layout rules are asked for one */
const THINGS: Record<string, { type: string; ask?: [keyof Answers, string] }> = {
  balloon_arch: { type: 'balloonArch', ask: ['balloons', 'arch'] },
  balloon_garland: { type: 'balloonGarland', ask: ['balloons', 'garland'] },
  balloon_columns: { type: 'balloonColumn', ask: ['balloons', 'columns'] },
  balloon_heart: { type: 'balloonShape', ask: ['balloons', 'heart'] },
  balloon_wall: { type: 'balloonWall', ask: ['balloons', 'wall'] },
  flower_arch: { type: 'floralArch', ask: ['florals', 'arch'] },
  flower_stands: { type: 'flowerStand', ask: ['florals', 'stands'] },
  marigold_curtain: { type: 'garlandCurtain', ask: ['florals', 'marigold'] },
  flower_wall: { type: 'floralWall', ask: ['florals', 'wall'] },
  fairy_lights: { type: 'fairyLights', ask: ['lights', 'fairy'] },
  drape_curtain: { type: 'drapeCurtain', ask: ['lights', 'drape'] },
  uplighters: { type: 'uplighters', ask: ['lights', 'uplighters'] },
  red_carpet: { type: 'redCarpet', ask: ['entrance', 'carpet'] },
  welcome_sign: { type: 'welcomeSign', ask: ['entrance', 'sign'] },
  entrance_gate: { type: 'entranceGate', ask: ['entrance', 'gate'] },
  planters: { type: 'planters', ask: ['entrance', 'planters'] },
  lamp_posts: { type: 'lampPosts', ask: ['entrance', 'lamps'] },
  toran: { type: 'toranGate', ask: ['traditional', 'toran'] },
  rangoli: { type: 'rangoli', ask: ['traditional', 'rangoli'] },
  brass_lamps: { type: 'brassLamps', ask: ['traditional', 'lamps'] },
  kalash: { type: 'kalash', ask: ['traditional', 'kalash'] },
  banana_plants: { type: 'bananaPlants', ask: ['traditional', 'banana'] },
  urli: { type: 'urli', ask: ['traditional', 'urli'] },
  umbrellas: { type: 'umbrellas', ask: ['traditional', 'umbrellas'] },
  lanterns: { type: 'lanterns', ask: ['traditional', 'lanterns'] },
  pandal: { type: 'pandal', ask: ['traditional', 'pandal'] },
  catering_counter: { type: 'cateringCounter', ask: ['catering', 'counter'] },
  water_station: { type: 'waterStation', ask: ['catering', 'water'] },
};

const SEATING: Record<string, Seating> = { chairRows: 'rows', roundTable: 'round', banquetTable: 'banquet', baithak: 'floor', cocktailTable: 'standing' };
const STAGES: Record<string, StageType> = { stage: 'platform', stageMandap: 'mandap', stageRoyal: 'royal', stageJhoola: 'jhoola', stageCradle: 'cradle', stageSweetheart: 'sweetheart', stageLed: 'led', stageRound: 'round' };

const category = (i: SceneItem) => getDecor(i.typeId)?.category;
const isSeating = (i: SceneItem) => i.typeId in SEATING;
const isStage = (i: SceneItem) => category(i) === 'Stages';

const GROUPS: Record<string, (i: SceneItem) => boolean> = {
  arches: (i) => ['balloonArch', 'floralArch'].includes(i.typeId),
  balloons: (i) => category(i) === 'Balloons',
  flowers: (i) => category(i) === 'Florals',
  lights: (i) => ['fairyLights', 'uplighters', 'chandelier', 'lanterns'].includes(i.typeId),
  traditional: (i) => category(i) === 'Indian' && !isSeating(i),
  seating: isSeating,
  stage: isStage,
  everything: () => true,
};

/** the items meant by a name, or nothing when the name is not known */
const meant = (name: unknown): ((i: SceneItem) => boolean) | undefined => {
  if (typeof name !== 'string') return;
  if (Object.hasOwn(GROUPS, name)) return GROUPS[name];
  if (Object.hasOwn(THINGS, name)) return (i) => i.typeId === THINGS[name].type;
};
const words = (name: string) => name.replace(/_/g, ' ');

const seatsOf = (i: SceneItem) => {
  if (!isSeating(i)) return 0;
  if (i.typeId === 'cocktailTable') return 6;
  const found = getDecor(i.typeId)?.summary(i).match(/(\d+)\s*(chairs|seats)/);
  return found ? Number(found[1]) : 0;
};
export const seatCount = (items: SceneItem[]) => items.reduce((n, i) => n + seatsOf(i), 0);

const hexes = (name: ThemeName) => Object.values(THEMES[name]) as string[];
/** the theme whose colours the design uses most */
export function themeOf(items: SceneItem[]): ThemeName {
  const used = items.flatMap((i) => Object.values(i.params).filter((v): v is string => typeof v === 'string'));
  let best: ThemeName = 'Rani pink & gold';
  let most = 0;
  for (const name of Object.keys(THEMES) as ThemeName[]) {
    const mine = hexes(name);
    const n = used.filter((v) => mine.includes(v)).length;
    if (n > most) [best, most] = [name, n];
  }
  return best;
}

function stageSide(items: SceneItem[]): 'front' | 'left' | 'right' {
  const stage = items.find((i) => i.typeId in STAGES);
  if (!stage || Math.abs(stage.pos[1]) >= Math.abs(stage.pos[0])) return 'front';
  return stage.pos[0] < 0 ? 'left' : 'right';
}

/** the layout rules run on the hall as it is, with the stage and seating the design has now */
function layout(hall: HallSpec, items: SceneItem[], changes: Partial<Answers> & { side?: 'front' | 'left' | 'right' }) {
  const { side = stageSide(items), ...rest } = changes;
  const stage = items.find((i) => i.typeId in STAGES);
  const seat = items.find(isSeating);
  return generatePlan(
    {
      eventType: 'Birthday',
      hall: 'current',
      seating: seat ? SEATING[seat.typeId] : 'rows',
      guests: seatCount(items),
      stage: stage ? STAGES[stage.typeId] : 'none',
      balloons: [],
      florals: [],
      lights: [],
      entrance: [],
      traditional: [],
      catering: [],
      theme: themeOf(items),
      message: 'Welcome',
      ...(side !== 'front' && { stageSide: wallDirection(hallBearing(hall), side) }),
      ...rest,
    },
    hall,
  );
}

/** a room built from a video is decorated within its own walls */
function inside(hall: HallSpec, items: SceneItem[]) {
  if (!hall.model) return items;
  const half = [hall.size.width / 2 - 0.3, hall.size.length / 2 - 0.3];
  return items.map((i) => ({ ...i, pos: i.pos.map((v, k) => Math.max(-half[k], Math.min(half[k], v))) as [number, number] }));
}

function moveTo(hall: HallSpec, item: SceneItem, where: string): SceneItem {
  const [w, l] = [hall.size.width, hall.size.length];
  let [x, z] = item.pos;
  let { rotY, span } = item;
  if (where === 'front') z = -l / 2 + 0.6;
  else if (where === 'back') z = l / 2 - 0.6;
  else if (where === 'middle') [x, z] = [0, 0];
  else {
    x = (where === 'left' ? -1 : 1) * (w / 2 - 0.4);
    // a long thing is turned to run along the side wall
    if (span[0] > 1 && !span[1]) {
      rotY = where === 'left' ? Math.PI / 2 : -Math.PI / 2;
      span = [Math.min(span[0], l * 0.6), 0];
      z = 0;
    }
  }
  return { ...item, pos: [Math.round(x * 100) / 100, Math.round(z * 100) / 100], rotY, span };
}

const COLOURS: Record<string, string> = { red: '#c62828', maroon: '#8e1b2f', pink: '#ff6fa5', orange: '#ff8f1f', yellow: '#ffd21f', gold: '#c9a24d', green: '#3f7d3a', blue: '#2563c9', purple: '#7b3fa0', white: '#ffffff', ivory: '#fff3dc', silver: '#c0c7d1', black: '#222222' };

/** which of a theme's colours each colour setting of an item takes */
function themed(item: SceneItem, key: string, t: (typeof THEMES)[ThemeName]): string | undefined {
  if (key === 'chairColor') return t.chair;
  if (key === 'clothColor') return isStage(item) ? t.deep : t.cloth;
  if (key === 'drapeColor') return item.typeId === 'stageMandap' ? t.s : t.deep;
  if (key === 'color') return item.typeId === 'redCarpet' ? t.deep : item.typeId === 'drapeCurtain' ? t.s : item.typeId === 'uplighters' ? t.p : undefined;
  if (key === 'c1') return item.typeId === 'pandal' ? t.deep : ['rangoli', 'entranceGate'].includes(item.typeId) ? t.p : undefined;
  if (key === 'c2') return item.typeId === 'pandal' ? t.cloth : item.typeId === 'entranceGate' ? t.s : undefined;
  if (['color1', 'flower1', 'flowerColor', 'ringColor', 'screenColor', 'bloom'].includes(key)) return t.p;
  if (['color2', 'flower2', 'flower2Color', 'edgeColor'].includes(key)) return t.s;
  if (['color3', 'pillarColor'].includes(key)) return t.a;
  if (['color4', 'backdropColor', 'sofaColor', 'valance', 'roofColor', 'runnerColor'].includes(key)) return t.deep;
}

const colourKeys = (i: SceneItem) => getDecor(i.typeId)?.params.filter((p) => p.kind === 'color').map((p) => p.key) ?? [];

const same = (items: SceneItem[], said: string): Result => ({ items, said, changed: false });
const done = (items: SceneItem[], said: string): Result => ({ items, said, changed: true });

type Args = Record<string, unknown>;

function seat(hall: HallSpec, items: SceneItem[], total: number, style?: Seating, side?: 'front' | 'left' | 'right'): Result {
  const plan = layout(hall, items, { guests: total, ...(style && { seating: style }), ...(side && { side }) });
  if ('error' in plan) return same(items, plan.error);
  const fresh = inside(hall, plan.items.filter(isSeating));
  const next = [...items.filter((i) => !isSeating(i)), ...fresh];
  const got = seatCount(fresh);
  return done(next, got < total ? `Only ${got} of ${total} seats fit; ${got} are set out.` : `There are now ${got} seats.`);
}

/** the chairs and tables set out again by the layout rules, for the same or a wanted number */
export function reseat(hall: HallSpec, items: SceneItem[], total: number) {
  return total > 0 ? seat(hall, items, total).items : items;
}

const TOOLS: Record<string, (hall: HallSpec, items: SceneItem[], args: Args) => Result> = {
  add_item(hall, items, { item, where }) {
    const thing = typeof item === 'string' && Object.hasOwn(THINGS, item) ? THINGS[item] : undefined;
    if (!thing?.ask) return same(items, `"${item}" is not something that can be added.`);
    const name = words(item as string);
    const place = typeof where === 'string' && ['front', 'middle', 'back', 'left', 'right'].includes(where) ? where : '';
    if (items.some((i) => i.typeId === thing.type)) {
      if (!place) return same(items, `There is already a ${name} in the design.`);
      return TOOLS.move_items(hall, items, { item, where });
    }
    const plan = layout(hall, items, { guests: 0, [thing.ask[0]]: [thing.ask[1]] });
    if ('error' in plan) return same(items, plan.error);
    let fresh = plan.items.filter((i) => i.typeId === thing.type);
    if (!fresh.length) return same(items, plan.notes.join(' ') || `There is no room for a ${name}.`);
    if (place) fresh = fresh.map((i) => moveTo(hall, i, place));
    return done([...items, ...inside(hall, fresh)], `Added the ${name}${place ? ` at the ${place}` : ''}.`);
  },

  remove_items(_hall, items, { item }) {
    const match = meant(item);
    if (!match) return same(items, `"${item}" is not something in a design.`);
    const next = items.filter((i) => !match(i));
    const n = items.length - next.length;
    return n ? done(next, `Removed: ${words(item as string)} (${n}).`) : same(items, `There is no ${words(item as string)} in the design.`);
  },

  move_items(hall, items, { item, where }) {
    const match = meant(item);
    if (!match || typeof where !== 'string' || !['front', 'middle', 'back', 'left', 'right'].includes(where)) return same(items, 'That move was not understood.');
    if (!items.some(match)) return same(items, `There is no ${words(item as string)} in the design.`);
    return done(inside(hall, items.map((i) => (match(i) ? moveTo(hall, i, where) : i))), `Moved the ${words(item as string)} to the ${where}.`);
  },

  set_seating(hall, items, { total, extra, style }) {
    const now = seatCount(items);
    const kind = typeof style === 'string' && Object.values(SEATING).includes(style as Seating) ? (style as Seating) : undefined;
    const t = Number(total);
    const e = Number(extra);
    const wanted = Number.isFinite(t) && total !== undefined && total !== null ? t : Number.isFinite(e) && extra !== undefined ? now + e : now;
    if (wanted <= 0) return TOOLS.remove_items(hall, items, { item: 'seating' });
    return seat(hall, items, Math.min(2000, Math.round(wanted)), kind);
  },

  set_stage(hall, items, { style, side }) {
    const old = items.find((i) => i.typeId in STAGES);
    const kind = typeof style === 'string' && [...Object.values(STAGES), 'runway', 'none'].includes(style as StageType) ? (style as StageType) : old ? STAGES[old.typeId] : 'platform';
    const at = side === 'front' || side === 'left' || side === 'right' ? side : stageSide(items);
    const plan = layout(hall, items, { stage: kind, side: at, guests: 0 });
    if ('error' in plan) return same(items, plan.error);
    const fresh = inside(hall, plan.items.filter(isStage));
    let next = [...items.filter((i) => !isStage(i)), ...fresh];
    const said = [kind === 'none' ? 'Removed the stage.' : `The stage is now a ${kind} one on the ${at} wall.`, ...plan.notes.filter((n) => /stage|mandap|LED|runway/i.test(n))];
    // chairs face the stage, so they are set out again
    const seats = seatCount(items);
    if (seats) {
      const reseated = seat(hall, next, seats, undefined, at);
      next = reseated.items;
      said.push(reseated.said);
    }
    return done(next, said.join(' '));
  },

  set_theme(_hall, items, { theme }) {
    if (typeof theme !== 'string' || !Object.hasOwn(THEMES, theme)) return same(items, 'That set of colours is not known.');
    const t = THEMES[theme as ThemeName];
    const next = items.map((i) => ({ ...i, params: { ...i.params, ...Object.fromEntries(colourKeys(i).flatMap((k) => (themed(i, k, t) ? [[k, themed(i, k, t)!]] : []))) } }));
    return done(next, `The colours are now ${theme}.`);
  },

  paint_items(_hall, items, { item, colour }) {
    const match = item === 'balloons' || item === 'flowers' || item === 'seating' || item === 'stage' ? GROUPS[item] : meant(item);
    const hex = typeof colour === 'string' ? COLOURS[colour] : undefined;
    if (!match || !hex) return same(items, 'That colour change was not understood.');
    let n = 0;
    const next = items.map((i) => {
      const keys = colourKeys(i);
      if (!match(i) || !keys.length) return i;
      n++;
      return { ...i, params: { ...i.params, ...Object.fromEntries(keys.map((k) => [k, hex])) } };
    });
    return n ? done(next, `Painted the ${words(item as string)} ${colour}.`) : same(items, `There is no ${words(item as string)} whose colour can be changed.`);
  },

  set_welcome_text(hall, items, { text }) {
    const t = typeof text === 'string' ? text.trim().slice(0, 40) : '';
    if (!t) return same(items, 'No words were given for the sign.');
    let base = items;
    if (!base.some((i) => i.typeId === 'welcomeSign')) base = TOOLS.add_item(hall, items, { item: 'welcome_sign' }).items;
    if (!base.some((i) => i.typeId === 'welcomeSign')) return same(items, 'There is no room for a welcome sign.');
    return done(base.map((i) => (i.typeId === 'welcomeSign' ? { ...i, params: { ...defaultParams(getDecor('welcomeSign')!), ...i.params, text: t } } : i)), `The welcome sign now says "${t}".`);
  },
};

export function runTool(hall: HallSpec, items: SceneItem[], name: string, args: unknown): Result {
  if (!Object.hasOwn(TOOLS, name)) return same(items, `There is no tool called ${name}.`);
  try {
    return TOOLS[name](hall, items, (args && typeof args === 'object' ? args : {}) as Args);
  } catch {
    return same(items, 'That change could not be made.');
  }
}

/** the design in a few lines, so the model knows what it is changing */
export function describe(hall: HallSpec, items: SceneItem[]) {
  const names = new Map(Object.entries(THINGS).map(([name, t]) => [t.type, name]));
  const count = new Map<string, number>();
  for (const i of items) if (!isSeating(i) && !isStage(i)) count.set(names.get(i.typeId) ?? i.typeId, (count.get(names.get(i.typeId) ?? i.typeId) ?? 0) + 1);
  const stage = items.find((i) => i.typeId in STAGES);
  const seats = items.find(isSeating);
  return [
    `Hall ${hall.size.width} x ${hall.size.length} m.`,
    stage ? `Stage: ${STAGES[stage.typeId]} on the ${stageSide(items)} wall.` : 'No stage.',
    seats ? `Seats: ${seatCount(items)} (${SEATING[seats.typeId]}).` : 'No seats.',
    `Colours: ${themeOf(items)}.`,
    `Also there: ${[...count].map(([n, c]) => (c > 1 ? `${n} x${c}` : n)).join(', ') || 'nothing'}.`,
  ].join(' ');
}
