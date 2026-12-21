// A model of one real place, built from simple shapes: the game-like version of a scan. It comes in a venue file next to
// the hall size, so that walls at odd angles, stairs, gates and the street outside can be shown as they really are.
//
// Metres, floor at y = 0, the hall centred on the origin with its entrance side at +Z (as in hall.ts).

export type V2 = [number, number]; // [x, z] on the floor
export type V3 = [number, number, number];

interface Base {
  /** ceiling and anything above or around it: hidden while you look in from outside or above */
  roof?: boolean;
  /** which way this wall faces outwards [x, z]: it is hidden while the camera is on that side of it */
  out?: V2;
  /** light it gives off by itself, 0..2: lamps, daylight windows, a ceiling lit from below */
  glow?: number;
  /** casts no shadow, so that a roof does not leave the whole hall in the dark */
  flat?: boolean;
}

export type Part = Base &
  (
    | { t: 'box'; at: V3; size: V3; ry?: number; color: string }
    | { t: 'cyl'; at: V3; r: number; r2?: number; h: number; axis?: 'x' | 'z'; color: string }
    | { t: 'rod'; from: V3; to: V3; r: number; color: string }
    | { t: 'slab'; points: V2[]; y0: number; y1: number; color: string }
    | { t: 'tiles'; points: V2[]; y: number; size: number; origin: V2; colors: [string, string] }
    /** a grille or a slatted gate: evenly spaced bars between two floor points, upright ('v') or lying ('h') */
    | { t: 'bars'; from: V2; to: V2; y0: number; y1: number; pitch: number; bar: number; dir: 'v' | 'h'; color: string }
    /** a flat picture cut from the video: a door, a sign, a carved panel */
    | { t: 'picture'; at: V3; size: V2; ry?: number; tex: string }
    /** a side outline [along, up] given thickness `w` across: a sloped hull, a track run. `at` is its local origin */
    | { t: 'prism'; at: V3; ry?: number; points: V2[]; w: number; color: string }
    /** a flat four-cornered face, listed bottom left, bottom right, top right, top left as seen from the front */
    | { t: 'quad'; p: [V3, V3, V3, V3]; color: string; tex?: string; repeat?: V2 }
    | { t: 'group'; at: V3; ry?: number; parts: Part[] }
  );

/** One glide of a guided walk-through (see present/stops.ts, which plays it). */
export interface TourStop {
  title: string;
  text: string;
  secs: number;
  /** look in from outside and above, without the roof */
  open: boolean;
  from: V3;
  to: V3;
  look: V3;
  lookTo: V3;
  /** instead of one glide: follow these [camera, looks at] points at an even pace, e.g. the path of the video */
  path?: [V3, V3][];
}

export interface SpaceModel {
  tour?: TourStop[];
  /** the walk-through was made for the decorated room, so it is used with decorations too */
  tourWithItems?: boolean;
  /** picture name -> data:image URL (never a web address: a venue file must not make the viewer call out) */
  textures: Record<string, string>;
  parts: Part[];
  /** what you cannot walk through: [x1, z1, x2, z2, thickness] */
  solids: [number, number, number, number, number][];
  lights: V3[];
}

const COLOUR = /^#[0-9a-f]{6}$/i;
const nums = (v: unknown, n: number) => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 500);
const points = (v: unknown) => Array.isArray(v) && v.length >= 3 && v.length <= 64 && v.every((p) => nums(p, 2));
const positive = (...v: unknown[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 500);

function validPart(p: any, textures: Record<string, string>, depth: number): boolean {
  if (!p || typeof p !== 'object' || (p.out !== undefined && !nums(p.out, 2))) return false;
  const colour = COLOUR.test(p.color);
  const turned = p.ry === undefined || Number.isFinite(p.ry);
  switch (p.t) {
    case 'box':
      return colour && turned && nums(p.at, 3) && nums(p.size, 3);
    case 'cyl':
      return colour && nums(p.at, 3) && positive(p.r, p.h) && (p.r2 === undefined || p.r2 >= 0);
    case 'rod':
      return colour && nums(p.from, 3) && nums(p.to, 3) && positive(p.r);
    case 'slab':
      return colour && points(p.points) && Number.isFinite(p.y0) && Number.isFinite(p.y1) && p.y1 > p.y0;
    case 'tiles':
      return points(p.points) && Number.isFinite(p.y) && positive(p.size) && p.size > 0.05 && nums(p.origin, 2) && Array.isArray(p.colors) && p.colors.length === 2 && p.colors.every((c: string) => COLOUR.test(c));
    case 'bars':
      return colour && nums(p.from, 2) && nums(p.to, 2) && Number.isFinite(p.y0) && Number.isFinite(p.y1) && p.y1 > p.y0 && positive(p.pitch, p.bar) && p.pitch >= 0.03 && (p.dir === 'v' || p.dir === 'h');
    case 'picture':
      return turned && nums(p.at, 3) && nums(p.size, 2) && Object.hasOwn(textures, p.tex);
    case 'prism':
      return colour && turned && nums(p.at, 3) && points(p.points) && positive(p.w);
    case 'quad':
      return colour && Array.isArray(p.p) && p.p.length === 4 && p.p.every((c: unknown) => nums(c, 3)) && (p.tex === undefined || Object.hasOwn(textures, p.tex)) && (p.repeat === undefined || nums(p.repeat, 2));
    case 'group':
      return turned && nums(p.at, 3) && depth < 3 && Array.isArray(p.parts) && p.parts.length <= 400 && p.parts.every((q: unknown) => validPart(q, textures, depth + 1));
    default:
      return false;
  }
}

/** The model in a venue file, or undefined when there is none or it cannot be drawn. */
const validStop = (s: any) =>
  !!s && typeof s.title === 'string' && typeof s.text === 'string' && typeof s.open === 'boolean' && typeof s.secs === 'number' && s.secs >= 1 && s.secs <= 60 &&
  [s.from, s.to, s.look, s.lookTo].every((v) => nums(v, 3)) &&
  (s.path === undefined || (Array.isArray(s.path) && s.path.length >= 2 && s.path.length <= 1000 && s.path.every((q: unknown) => Array.isArray(q) && q.length === 2 && q.every((v) => nums(v, 3)))));

export function parseModel(input: unknown): SpaceModel | undefined {
  const d = input as any;
  if (!d || !Array.isArray(d.parts) || d.parts.length > 12000) return undefined;
  const textures = Object.fromEntries(
    Object.entries((d.textures ?? {}) as Record<string, unknown>)
      .filter(([, url]) => typeof url === 'string' && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(url))
      .slice(0, 32),
  ) as Record<string, string>;
  const parts = (d.parts as unknown[]).filter((p) => validPart(p, textures, 0)) as Part[];
  if (!parts.length) return undefined;
  const tour = (Array.isArray(d.tour) ? d.tour : []).filter(validStop).slice(0, 20) as TourStop[];
  return {
    ...(tour.length ? { tour, ...(d.tourWithItems === true ? { tourWithItems: true } : {}) } : {}),
    textures,
    parts,
    solids: Array.isArray(d.solids) ? d.solids.filter((s: unknown) => nums(s, 5)).slice(0, 800) : [],
    lights: Array.isArray(d.lights) ? d.lights.filter((l: unknown) => nums(l, 3)).slice(0, 6) : [],
  };
}

/** True when a person of radius `r` standing at (x, z) is clear of everything solid. */
export function clearOfModel(m: SpaceModel, x: number, z: number, r: number): boolean {
  return m.solids.every(([x1, z1, x2, z2, thick]) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - x1 - t * dx, z - z1 - t * dz) > thick / 2 + r;
  });
}
