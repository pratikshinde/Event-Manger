// What the chat agent asks, and how a tapped or typed answer becomes part of the design brief. No page code, so it is
// tested on its own.

import type { DesignBrief } from './brief';
import type { Direction } from '../venue/compass';
import { THEMES, USUAL, type EventType, type Seating, type StageType, type ThemeName } from './generate';

/** `side` only notes that the stage's side was asked; the side itself is in `stage` */
export type Answered = Partial<DesignBrief> & { venue?: string; side?: string; area?: string };

export interface Option {
  value: string;
  label: string;
  /** other words a person may type for it */
  also?: string[];
}

export interface Question {
  id: keyof Answered;
  text: string;
  hint?: string;
  many?: boolean;
  options: Option[];
  /** ticked or marked before the person answers: the usual choice for the event */
  usual: string[];
  /** already said in the video */
  known: (said: Partial<DesignBrief>) => boolean;
  answer: (values: string[], so_far: Answered) => Answered;
  /** the person's reply as shown in the conversation */
  shown: (a: Answered) => string;
  /** words typed in reply that are none of the options: a number, a name */
  free?: (text: string) => string | null;
}

const list = (pairs: [string, string, ...string[]][]): Option[] => pairs.map(([value, label, ...also]) => ({ value, label, also }));
const label = (options: Option[], value: unknown) => options.find((o) => o.value === value)?.label ?? String(value ?? '');
const names = (options: Option[], values: unknown) => (Array.isArray(values) && values.length ? values.map((v) => label(options, v)).join(', ') : 'None');

const VENUES = list([['Marriage hall', 'Marriage hall', 'kalyana mantapa'], ['Function hall', 'Function hall'], ['Party hall', 'Party hall', 'banquet'], ['Home', 'Home or a room', 'house'], ['Office', 'Office']]);
const GUESTS = list([['10', '10'], ['25', '25'], ['50', '50'], ['100', '100'], ['200', '200'], ['300', '300'], ['500', '500']]);
const SEATING = list([['rows', 'Chairs in rows', 'chairs'], ['round', 'Round tables'], ['banquet', 'Long dining tables'], ['floor', 'Floor seating', 'baithak'], ['standing', 'Standing tables']]);
const STAGES = list([
  ['platform', 'Platform with backdrop', 'platform', 'simple'],
  ['mandap', 'Mandap'],
  ['royal', 'Royal stage', 'throne'],
  ['jhoola', 'Flower swing', 'jhoola', 'swing'],
  ['cradle', 'Cradle'],
  ['sweetheart', 'Sweetheart sofa', 'sofa'],
  ['led', 'LED screen', 'led', 'screen'],
  ['round', 'Round stage'],
  ['runway', 'Platform with runway', 'runway', 'ramp'],
  ['none', 'No stage'],
]);
// north is the way the camera faced when the recording started
const SIDES = list([['north', 'Ahead (north)', 'ahead', 'front'], ['east', 'To the right (east)', 'right'], ['south', 'Behind (south)', 'behind', 'back'], ['west', 'To the left (west)', 'left']]);
const CORNERS = list([...SIDES.map((o) => [o.value, o.label, ...o.also!] as [string, string, ...string[]]), ['north-east', 'North-east'], ['north-west', 'North-west'], ['south-east', 'South-east'], ['south-west', 'South-west']]);
const COLOURS = list(Object.keys(THEMES).map((t) => [t, t] as [string, string]));
const TRADITIONAL = list([['toran', 'Marigold toran', 'toran'], ['rangoli', 'Rangoli'], ['lamps', 'Brass lamps', 'diya', 'deepa'], ['kalash', 'Kalash pots', 'kalash', 'kalasha'], ['banana', 'Banana plants', 'banana'], ['urli', 'Urli bowls', 'urli'], ['umbrellas', 'Umbrellas', 'umbrella'], ['lanterns', 'Hanging lanterns', 'lantern'], ['pandal', 'Pandal ceiling drapes', 'pandal']]);
const FLOWERS = list([['arch', 'Aisle arch', 'arch'], ['stands', 'Aisle flower stands', 'stands'], ['marigold', 'Flower curtain', 'curtain', 'marigold'], ['wall', 'Flower photo wall', 'wall']]);
const BALLOONS = list([['arch', 'Arch at the door', 'arch'], ['garland', 'Garland behind stage', 'garland'], ['columns', 'Columns at stage', 'column', 'columns'], ['heart', 'Heart'], ['wall', 'Balloon photo wall', 'wall']]);
const LIGHTS = list([['fairy', 'Fairy lights', 'fairy'], ['drape', 'Drapes behind stage', 'drape', 'drapes', 'curtains'], ['uplighters', 'Uplighters', 'uplighter']]);
const ENTRANCE = list([['carpet', 'Red carpet', 'carpet'], ['sign', 'Welcome board', 'welcome', 'sign', 'board'], ['gate', 'Entrance gate', 'gate'], ['planters', 'Planters', 'plants'], ['lamps', 'Lamp posts', 'lamp']]);
const CATERING = list([['counter', 'Food counter', 'food'], ['water', 'Water', 'drinking water']]);

/** "15 x 15 feet" or "4.5 by 5 m" as metres "4.6x4.6"; feet unless metres are said, as halls here are spoken of */
export function areaFrom(text: string): string | null {
  const found = /(\d+(?:\.\d+)?)\s*(?:ft|feet|foot|m|metres?|meters?|')?\s*(?:x|×|\*|by|into)\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (!found) return null;
  const unit = /\d\s*(m\b|metres?|meters?)/i.test(text) ? 1 : 0.3048;
  const [w, l] = [Number(found[1]) * unit, Number(found[2]) * unit].map((n) => Math.round(n * 10) / 10);
  return w >= 3 && w <= 80 && l >= 3 && l <= 80 ? `${w}x${l}` : null;
}

const usualFor = (a: Answered) => USUAL[a.event ?? 'Wedding'];

function single(id: keyof Answered, text: string, options: Option[], more: Partial<Question> = {}): Question {
  return {
    id,
    text,
    options,
    usual: [],
    known: (said) => (said as Answered)[id] !== undefined,
    answer: ([v]) => ({ [id]: v }),
    shown: (a) => label(options, a[id]),
    ...more,
  };
}

const several = (id: keyof Answered, text: string, options: Option[], usual: string[]): Question =>
  single(id, text, options, { many: true, usual, answer: (values) => ({ [id]: values }), shown: (a) => names(options, a[id]) });

/** Every question that applies, in the order asked. Later ones depend on earlier answers. */
export function questionsFor(a: Answered): Question[] {
  const u = usualFor(a);
  const events = list((Object.keys(USUAL) as EventType[]).map((e) => [e, e, ...(e === 'Naming ceremony' ? ['naming', 'namkaran', 'namakarana', 'cradle ceremony'] : e === 'Wedding' ? ['marriage', 'shaadi'] : [])] as [string, string, ...string[]]));
  const stageType = a.stage?.type;
  const all: (Question | false)[] = [
    single('event', 'What is the function?', events),
    single('venue', 'What is the venue?', VENUES, { hint: 'Or type its name', free: (t) => (t.length > 1 ? t.slice(0, 40) : null) }),
    single('area', 'How big is your area? Type it like 15 x 15 feet.', list([['unsure', 'Not sure, use the video']]), {
      hint: 'e.g. 15 x 15 feet',
      free: areaFrom,
      known: (said) => !!said.hall,
      answer: ([v]) => {
        if (v === 'unsure') return { area: v };
        const [width, length] = v.split('x').map(Number);
        return { area: v, hall: { width, length, height: 3 } };
      },
      shown: (x) => (x.hall ? `${x.hall.width} × ${x.hall.length} m` : 'Not sure'),
    }),
    single('guests', 'How many guests, or seats, do you need?', GUESTS, {
      hint: 'Or type a number',
      answer: ([v]) => ({ guests: Number(v) }),
      shown: (x) => `${x.guests} guests`,
      free: (t) => {
        const n = Number(/\d+/.exec(t)?.[0]);
        return n >= 1 && n <= 5000 ? String(n) : null;
      },
    }),
    single('seating', 'How should the guests sit?', SEATING, { usual: [u.seating], answer: ([v]) => ({ seating: v as Seating }) }),
    single('stage', 'What type of stage do you need?', STAGES, {
      usual: [u.stage],
      known: (said) => !!said.stage?.type,
      answer: ([v], so_far) => ({ stage: { ...so_far.stage, type: v as StageType } }),
      shown: (x) => label(STAGES, x.stage?.type),
    }),
    stageType !== 'none' && {
      // the side shares the brief's "stage" with the type, so it has its own place in the conversation
      ...single('stage', 'Which side should the stage be on? Ahead means where the camera faced when you started recording.', SIDES),
      id: 'side' as const,
      known: (said: Partial<DesignBrief>) => !!(said.stage?.wall || said.stage?.facing),
      answer: ([v]: string[], so_far: Answered): Answered => ({ stage: { ...so_far.stage, wall: v as Direction }, side: v }),
      shown: (x: Answered) => label(SIDES, x.stage?.wall),
    },
    single('theme', 'Which colours?', COLOURS, { usual: [u.theme], answer: ([v]) => ({ theme: v as ThemeName }) }),
    several('traditional', 'Which traditional decorations should be there?', TRADITIONAL, u.traditional),
    several('florals', 'Any flower decorations?', FLOWERS, u.florals),
    several('balloons', 'Any balloons?', BALLOONS, u.balloons),
    several('lights', 'What lights and drapes?', LIGHTS, u.lights),
    several('atEntrance', 'What should be at the entrance?', ENTRANCE, u.entrance),
    (a.atEntrance ?? u.entrance).includes('sign') &&
      single('message', 'What should the welcome board say?', list([[`Welcome to our ${(a.event ?? 'function').toLowerCase()}`, `Welcome to our ${(a.event ?? 'function').toLowerCase()}`], ['Welcome', 'Welcome']]), {
        hint: 'Or type your own words',
        free: (t) => t.slice(0, 40),
      }),
    several('catering', 'Should there be food and water in the hall?', CATERING, []),
    !!a.catering?.length && single('cateringSide', 'Which side for food and water?', CORNERS),
  ];
  return all.filter((q): q is Question => !!q);
}

/** The first question neither answered in the chat nor said in the video. */
export const nextQuestion = (answers: Answered, said: Partial<DesignBrief>): Question | undefined => questionsFor({ ...said, ...answers }).find((q) => !(q.id in answers) && !q.known(said));

const plain = (t: string) => ` ${t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;

/** A typed reply turned into an answer: the options it names (or, failing that, a number or a name). */
export function answerFrom(q: Question, typed: string, so_far: Answered): Answered | null {
  const text = typed.trim();
  if (!text) return null;
  if (q.many && /^(no|none|nothing|not needed|no need)$/i.test(text)) return q.answer([], so_far);
  if (q.id === 'message') return q.answer([q.free!(text)!], so_far);
  const words = plain(text);
  const named = q.options.filter((o) => [o.label, ...(o.also ?? [])].some((w) => words.includes(plain(w))));
  if (named.length) {
    // "north east" names north and east too: the longest wording wins when only one can be chosen
    const best = [...named].sort((x, y) => y.label.length - x.label.length);
    return q.answer(q.many ? named.map((o) => o.value) : [best[0].value], so_far);
  }
  const free = q.free?.(text);
  return free ? q.answer([free], so_far) : null;
}
