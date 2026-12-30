import { create } from 'zustand';
import { allDecor, defaultParams, getDecor } from '../decor/registry';
import type { Entrance, SavedView, SceneDoc, SceneItem } from './schema';
import { DEFAULT_ENTRANCE, camLive, canWalk, floorY, fpLive, hallEntrance, setVenueHall, venue, venueFrame, walkStart } from '../editor/shared';
import { mainDoorX, parseHall, stageRect, type HallSpec } from '../venue/hall';

const STORAGE_KEY = 'venue3d-poc-scene-v1';
const HISTORY_LIMIT = 100;
const COALESCE_MS = 700;
export const EYE_STANDING = 1.7;
export const EYE_SEATED = 1.2;

const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

type V3 = [number, number, number];
export interface Pose {
  pos: V3;
  target: V3;
}

/** design = 3D or plan (editing); walk/seat/tour = preview modes a customer would use */
export type ViewMode = '3d' | 'plan' | 'walk' | 'seat' | 'tour' | 'present';
export const isPreview = (m: ViewMode) => m === 'walk' || m === 'seat' || m === 'tour' || m === 'present';

/**
 * Which way to face when you land on a spot: toward the nearest stage (that is what guests look at). If you land on the
 * stage itself, face away from it, out over the audience. With no stage, face the middle of the venue.
 * Same yaw convention as the camera: forward = (-sin yaw, -cos yaw) on the floor.
 */
function facingFrom(pos: [number, number], items: SceneItem[]): number {
  let best = Infinity;
  let tx = 0;
  let tz = 0;
  for (const it of items) {
    if (getDecor(it.typeId)?.category !== 'Stages') continue;
    const d = Math.hypot(it.pos[0] - pos[0], it.pos[1] - pos[1]);
    if (d < best) {
      best = d;
      tx = it.pos[0];
      tz = it.pos[1];
    }
  }
  const fixed = venue.hall && !venue.scanBounds ? stageRect(venue.hall) : null;
  if (best === Infinity && fixed) {
    tx = (fixed.minX + fixed.maxX) / 2;
    tz = (fixed.minZ + fixed.maxZ) / 2;
    if (floorY(pos[0], pos[1]) > 0) return Math.PI; // standing on it: look out over the hall
  } else if (best === Infinity) {
    const f = venueFrame();
    tx = f.cx;
    tz = f.cz;
  } else if (best < 0.3) {
    return Math.atan2(tx - pos[0], tz - pos[1]); // on the stage: look the other way, at the audience
  }
  return Math.atan2(-(tx - pos[0]), -(tz - pos[1]));
}

/** Keep only items whose type we know, and fill in any missing params with defaults. */
export function sanitize(input: unknown): { items: SceneItem[]; dropped: number } {
  if (!Array.isArray(input)) return { items: [], dropped: 0 };
  const items: SceneItem[] = [];
  let dropped = 0;
  for (const raw of input as any[]) {
    const type = raw && typeof raw.typeId === 'string' ? getDecor(raw.typeId) : undefined;
    if (!type || !Array.isArray(raw.pos) || typeof raw.id !== 'string') {
      dropped++;
      continue;
    }
    items.push({
      id: raw.id,
      typeId: raw.typeId,
      pos: [Number(raw.pos[0]) || 0, Number(raw.pos[1]) || 0],
      rotY: Number(raw.rotY) || 0,
      span: [Number(raw.span?.[0]) || 0, Number(raw.span?.[1]) || 0],
      params: { ...defaultParams(type), ...(raw.params ?? {}) },
    });
  }
  return { items, dropped };
}

const isV3 = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(Number(n)));

function sanitizeViews(input: unknown): SavedView[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const out: SavedView[] = [];
  for (const v of input as any[]) {
    if (v && typeof v.name === 'string' && isV3(v.pos) && isV3(v.target))
      out.push({ id: typeof v.id === 'string' ? v.id : uid(), name: v.name, pos: v.pos.map(Number) as V3, target: v.target.map(Number) as V3 });
  }
  return out;
}

function sanitizeEntrance(input: any): Entrance | undefined {
  if (!input || !Array.isArray(input.pos)) return undefined;
  return { pos: [Number(input.pos[0]) || 0, Number(input.pos[1]) || 0], yaw: Number(input.yaw) || 0 };
}

/** Starter views for the placeholder building: gate, forecourt, door, inside, overview. */
const DEFAULT_VIEWS: SavedView[] = [
  { id: 'v-gate', name: 'Arrival at the gate', pos: [0, 1.7, 58], target: [0, 3, 10] },
  { id: 'v-fore', name: 'Entrance and forecourt', pos: [9, 2.2, 26], target: [0, 2.4, 10] },
  { id: 'v-door', name: 'At the door', pos: [0, 1.7, 15], target: [0, 1.7, -6] },
  { id: 'v-hall', name: 'Inside the hall', pos: [0, 1.7, 7], target: [0, 1.7, -10] },
  { id: 'v-over', name: 'Overview', pos: [24, 17, 32], target: [0, 0, 2] },
];

/** Starter views for a measured hall. */
function hallViews(h: HallSpec): SavedView[] {
  const { width: w, length: l, height } = h.size;
  const door = mainDoorX(h) ?? 0;
  const eye = Math.min(1.7, height - 0.3);
  const views: SavedView[] = [
    { id: 'h-door', name: 'At the main door', pos: [door, eye, l / 2 + 4], target: [door, eye, -l / 2] },
    { id: 'h-in', name: 'Just inside', pos: [door, eye, l / 2 - 1.2], target: [0, 1.4, -l / 2] },
    { id: 'h-corner', name: 'From the back corner', pos: [-w / 2 + 1, Math.min(2.8, height - 0.4), l / 2 - 1], target: [w / 6, 1, -l / 4] },
  ];
  const s = stageRect(h);
  if (s) views.push({ id: 'h-stage', name: 'From the stage', pos: [(s.minX + s.maxX) / 2, s.height + eye, (s.minZ + s.maxZ) / 2], target: [(s.minX + s.maxX) / 2, 1.2, l / 2] });
  const r = Math.max(w, l);
  views.push({ id: 'h-over', name: 'Overview', pos: [0.6 * r, 0.7 * r, l / 2 + 0.5 * r], target: [0, 0, 0] });
  return views;
}

const readHall = (input: unknown): HallSpec | null => {
  if (!input) return null;
  const r = parseHall(input);
  return 'hall' in r ? r.hall : null;
};

function readSaved(): { items: SceneItem[]; views: SavedView[]; entrance: Entrance; hall: HallSpec | null } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const doc = JSON.parse(raw) as SceneDoc;
      const hall = readHall(doc.hall);
      return {
        items: sanitize(doc.items).items,
        views: sanitizeViews(doc.views) ?? (hall ? hallViews(hall) : DEFAULT_VIEWS),
        entrance: sanitizeEntrance(doc.entrance) ?? (hall ? hallEntrance(hall) : DEFAULT_ENTRANCE),
        hall,
      };
    }
  } catch {
    /* fall through to defaults */
  }
  return { items: [], views: DEFAULT_VIEWS, entrance: DEFAULT_ENTRANCE, hall: null };
}

/** The 3D design camera: elevated, front-left of the venue. */
export function homePose(): Pose {
  const f = venueFrame();
  const R = Math.max(f.w, f.d);
  // a model of a real place has a ceiling height of walls around it: look down into it from higher up
  // a very long hall is seen better from one side than from an end
  if (venue.hall?.model && R > 40) return { pos: [f.cx + 0.78 * R, 0.58 * R, f.cz + 0.42 * R], target: [f.cx, 0, f.cz] };
  if (venue.hall?.model) return { pos: [f.cx + 0.3 * R, 1.35 * R, f.cz + f.d / 2 + 0.75 * R], target: [f.cx, 0, f.cz] };
  return { pos: [f.cx + 0.7 * R, 0.5 * R, f.cz + f.d / 2 + 0.7 * R], target: [f.cx, 0, f.cz] };
}

/** Side views: look at the venue from the front (entrance side), back, left or right. */
export function sidePose(side: 'front' | 'back' | 'left' | 'right'): Pose {
  const f = venueFrame();
  const R = Math.max(f.w, f.d);
  const target: V3 = [f.cx, 1.2, f.cz];
  const h = Math.max(4.5, R * 0.2);
  if (side === 'front') return { pos: [f.cx, h, f.cz + f.d / 2 + 0.9 * R], target };
  if (side === 'back') return { pos: [f.cx, h, f.cz - f.d / 2 - 0.9 * R], target };
  if (side === 'left') return { pos: [f.cx - f.w / 2 - 0.8 * R, h, f.cz], target };
  return { pos: [f.cx + f.w / 2 + 0.8 * R, h, f.cz], target };
}

/** From outside the entrance, looking at the front of the building. */
/** The whole building from outside, from above one corner. */
export function outsidePose(h: HallSpec): Pose {
  const { width: w, length: l, height } = h.size;
  const R = Math.max(w, l);
  return { pos: [w / 2 + 0.5 * R, Math.max(height * 1.8, 0.3 * R), l / 2 + 0.3 * R], target: [0, height / 3, 0] };
}

export function entrancePose(e: Entrance): Pose {
  const fx = -Math.sin(e.yaw);
  const fz = -Math.cos(e.yaw);
  return { pos: [e.pos[0] - fx * 14, 3.2, e.pos[1] - fz * 14], target: [e.pos[0] + fx * 24, 2.4, e.pos[1] + fz * 24] };
}

export interface EditorState {
  items: SceneItem[];
  selectedId: string | null;
  armedTypeId: string | null;
  viewMode: ViewMode;
  planFocus: 'hall' | 'entrance';
  /** see through the walls while designing (always solid in the walk, seat and tour previews) */
  clearWalls: boolean;
  /** "See from a spot" is on: the next click on the floor or a chair puts you there */
  spotPick: boolean;
  hoverSeat: [number, number] | null;
  /** first-person camera start (walk or seat); `n` changes to ask the camera to reset */
  fp: { n: number; pos: V3; yaw: number; locked: boolean };
  /** ask the orbit camera to fly somewhere; `n` changes per request */
  viewReq: { n: number; pose: Pose; dur: number } | null;
  views: SavedView[];
  entrance: Entrance;
  /** hall built from measurements, or null for the placeholder building */
  hall: HallSpec | null;
  gizmo: 'translate' | 'rotate';
  snap: number;
  showPerson: boolean;
  past: SceneItem[][];
  future: SceneItem[][];
  lastKey: string | null;
  lastAt: number;

  place: (typeId: string, pos: [number, number], span?: [number, number], rotY?: number) => string | null;
  update: (id: string, patch: Partial<Omit<SceneItem, 'id' | 'typeId'>>, coalesceKey?: string) => void;
  updateParam: (id: string, key: string, value: number | string) => void;
  remove: (id: string) => void;
  duplicate: (id: string) => void;
  select: (id: string | null) => void;
  arm: (typeId: string | null) => void;
  undo: () => void;
  redo: () => void;
  clear: () => void;
  /** replace everything with a generated design, as one step that Undo reverses */
  applyDesign: (items: SceneItem[]) => void;
  /** the items after a change asked for in the chat: one step for undo, and the view stays where it is */
  replaceItems: (items: SceneItem[]) => void;
  load: (doc: unknown) => number;
  toDoc: () => SceneDoc;

  setViewMode: (m: ViewMode) => void;
  setPlanFocus: (f: 'hall' | 'entrance') => void;
  setClearWalls: (v: boolean) => void;
  setSpotPick: (v: boolean) => void;
  setHoverSeat: (p: [number, number] | null) => void;
  flyTo: (pose: Pose, opts?: { dur?: number; clearWalls?: boolean }) => void;
  goWalk: () => void;
  sitAt: (pos: [number, number], seatYaw: number) => void;
  /** stand at any floor spot and look around from there */
  goTo: (pos: [number, number]) => boolean;
  standUp: () => void;
  backToDesign: () => void;
  addView: (name?: string) => void;
  renameView: (id: string, name: string) => void;
  removeView: (id: string) => void;
  moveView: (id: string, dir: -1 | 1) => void;
  setEntrance: (e: Entrance) => void;
  setHall: (hall: HallSpec | null) => void;
  /** which compass direction the hall faces; keeps the design, views and entrance as they are */
  setBearing: (degrees: number) => void;

  setGizmo: (g: 'translate' | 'rotate') => void;
  setSnap: (s: number) => void;
  setShowPerson: (v: boolean) => void;
}

const saved = readSaved();
setVenueHall(saved.hall);

export const useEditor = create<EditorState>((set, get) => {
  // Every change goes through commit(): it records history so undo/redo always works.
  // Changes that share a key within a short time (a slider drag) collapse into one undo step.
  const commit = (next: SceneItem[], key?: string) => {
    const { items, past, lastKey, lastAt } = get();
    const now = performance.now();
    const coalesce = key !== undefined && key === lastKey && now - lastAt < COALESCE_MS;
    set({
      items: next,
      past: coalesce ? past : [...past, items].slice(-HISTORY_LIMIT),
      future: [],
      lastKey: key ?? null,
      lastAt: now,
    });
  };
  const nextFp = (pos: V3, yaw: number, locked: boolean) => ({ n: get().fp.n + 1, pos, yaw, locked });

  return {
    items: saved.items,
    selectedId: null,
    armedTypeId: null,
    viewMode: '3d',
    planFocus: 'hall',
    clearWalls: true,
    spotPick: false,
    hoverSeat: null,
    fp: { n: 0, pos: [0, EYE_STANDING, 34], yaw: 0, locked: false },
    viewReq: null,
    views: saved.views,
    entrance: saved.entrance,
    hall: saved.hall,
    gizmo: 'translate',
    snap: 0.25,
    showPerson: false,
    past: [],
    future: [],
    lastKey: null,
    lastAt: 0,

    place: (typeId, pos, span, rotY = 0) => {
      const type = getDecor(typeId);
      if (!type) return null;
      const item: SceneItem = {
        id: uid(),
        typeId,
        pos,
        rotY,
        span: span ?? [type.defaultSpan[0], type.defaultSpan[1]],
        params: defaultParams(type),
      };
      commit([...get().items, item]);
      set({ selectedId: item.id });
      return item.id;
    },

    update: (id, patch, coalesceKey) =>
      commit(get().items.map((i) => (i.id === id ? { ...i, ...patch } : i)), coalesceKey),

    updateParam: (id, key, value) => {
      const item = get().items.find((i) => i.id === id);
      if (item) get().update(id, { params: { ...item.params, [key]: value } }, `p:${id}:${key}`);
    },

    remove: (id) => {
      commit(get().items.filter((i) => i.id !== id));
      if (get().selectedId === id) set({ selectedId: null });
    },

    duplicate: (id) => {
      const src = get().items.find((i) => i.id === id);
      if (!src) return;
      const copy: SceneItem = {
        ...src,
        id: uid(),
        pos: [src.pos[0] + 1, src.pos[1] + 1],
        span: [src.span[0], src.span[1]],
        params: { ...src.params },
      };
      commit([...get().items, copy]);
      set({ selectedId: copy.id });
    },

    select: (id) => set({ selectedId: id }),
    arm: (typeId) => set({ armedTypeId: typeId, selectedId: typeId ? null : get().selectedId, spotPick: typeId ? false : get().spotPick }),

    undo: () => {
      const { past, items, future } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      const sel = get().selectedId;
      set({
        items: prev,
        past: past.slice(0, -1),
        future: [...future, items],
        lastKey: null,
        selectedId: sel && prev.some((i) => i.id === sel) ? sel : null,
      });
    },

    redo: () => {
      const { past, items, future } = get();
      if (!future.length) return;
      const next = future[future.length - 1];
      const sel = get().selectedId;
      set({
        items: next,
        past: [...past, items],
        future: future.slice(0, -1),
        lastKey: null,
        selectedId: sel && next.some((i) => i.id === sel) ? sel : null,
      });
    },

    clear: () => {
      commit([]);
      set({ selectedId: null });
    },

    replaceItems: (next) => {
      commit(sanitize(next).items);
      set({ selectedId: null });
    },

    applyDesign: (next) => {
      commit(sanitize(next).items);
      set({ selectedId: null, armedTypeId: null, spotPick: false, viewMode: '3d' });
      get().flyTo(homePose(), { clearWalls: true });
    },

    load: (doc) => {
      const d = doc as SceneDoc | undefined;
      const { items, dropped } = sanitize(d?.items);
      // A design belongs to the venue it was saved in.
      const hall = readHall(d?.hall);
      get().setHall(hall);
      commit(items);
      const views = sanitizeViews(d?.views);
      const entrance = sanitizeEntrance(d?.entrance);
      set({ selectedId: null, ...(views ? { views } : {}), ...(entrance ? { entrance } : {}) });
      return dropped;
    },

    toDoc: () => {
      const { items, views, entrance, hall } = get();
      return { schemaVersion: 1, units: 'm', items, views, entrance, ...(hall ? { hall } : {}) };
    },

    setViewMode: (m) => {
      const prev = get().viewMode;
      if (m === prev) return;
      if (m === 'walk') return get().goWalk();
      if (m === 'tour') {
        if (!get().views.length) return;
        set({ viewMode: 'tour', armedTypeId: null, selectedId: null, spotPick: false, hoverSeat: null });
        return;
      }
      set({ viewMode: m, hoverSeat: null, ...(m === 'present' ? { armedTypeId: null, selectedId: null, spotPick: false } : {}) });
      if (m === '3d' && isPreview(prev)) get().flyTo(homePose());
    },
    setPlanFocus: (planFocus) => set({ planFocus }),
    setClearWalls: (clearWalls) => set({ clearWalls }),
    setSpotPick: (spotPick) => set({ spotPick, armedTypeId: spotPick ? null : get().armedTypeId, hoverSeat: null }),
    setHoverSeat: (p) => {
      const cur = get().hoverSeat;
      if (cur === p || (cur && p && cur[0] === p[0] && cur[1] === p[1])) return;
      set({ hoverSeat: p });
    },

    flyTo: (pose, opts) => {
      const st = get();
      set({
        viewMode: st.viewMode === 'plan' || isPreview(st.viewMode) ? '3d' : st.viewMode,
        viewReq: { n: (st.viewReq?.n ?? 0) + 1, pose, dur: opts?.dur ?? 0.9 },
        spotPick: false,
        hoverSeat: null,
        ...(opts?.clearWalls !== undefined ? { clearWalls: opts.clearWalls } : {}),
      });
    },

    goWalk: () => {
      const st = get();
      const e = st.entrance;
      // coming from a seat: stand up where you were sitting, otherwise start at the entrance
      const from = st.viewMode === 'seat' ? { x: fpLive.x, z: fpLive.z, yaw: fpLive.yaw } : { x: walkStart(e)[0], z: walkStart(e)[1], yaw: e.yaw };
      set({
        viewMode: 'walk',
        armedTypeId: null,
        selectedId: null,
        spotPick: false,
        hoverSeat: null,
        fp: nextFp([from.x, floorY(from.x, from.z) + EYE_STANDING, from.z], from.yaw, false),
      });
    },

    sitAt: (pos, seatYaw) => {
      // Face the nearest stage if there is one (a guest looks at the stage), otherwise the way the chair faces.
      let yaw = seatYaw;
      const fixed = venue.hall && !venue.scanBounds ? stageRect(venue.hall) : null;
      if (fixed && !floorY(pos[0], pos[1])) yaw = Math.atan2(-((fixed.minX + fixed.maxX) / 2 - pos[0]), -((fixed.minZ + fixed.maxZ) / 2 - pos[1]));
      let best = Infinity;
      for (const it of get().items) {
        if (getDecor(it.typeId)?.category !== 'Stages') continue;
        const d = Math.hypot(it.pos[0] - pos[0], it.pos[1] - pos[1]);
        if (d < best && d > 0.5) {
          best = d;
          yaw = Math.atan2(-(it.pos[0] - pos[0]), -(it.pos[1] - pos[1]));
        }
      }
      set({
        viewMode: 'seat',
        armedTypeId: null,
        selectedId: null,
        spotPick: false,
        hoverSeat: null,
        fp: nextFp([pos[0], floorY(pos[0], pos[1]) + EYE_SEATED, pos[1]], yaw, true),
      });
    },

    goTo: (pos) => {
      const st = get();
      // Any spot you can stand on, seen or behind something, turned to look at the stage from there.
      if (!canWalk(pos[0], pos[1])) return false;
      set({
        viewMode: 'walk',
        armedTypeId: null,
        selectedId: null,
        spotPick: false,
        hoverSeat: null,
        fp: nextFp([pos[0], floorY(pos[0], pos[1]) + EYE_STANDING, pos[1]], facingFrom(pos, st.items), false),
      });
      return true;
    },

    standUp: () => get().goWalk(),
    backToDesign: () => get().setViewMode('3d'),

    addView: (name) => {
      // The current camera becomes a saved view. In first-person the camera is at eye level looking ahead.
      const n = get().views.length + 1;
      const r = (v: V3): V3 => [Math.round(v[0] * 100) / 100, Math.round(v[1] * 100) / 100, Math.round(v[2] * 100) / 100];
      set({ views: [...get().views, { id: uid(), name: name ?? `View ${n}`, pos: r([...camLive.pos]), target: r([...camLive.target]) }] });
    },
    renameView: (id, name) => set({ views: get().views.map((v) => (v.id === id ? { ...v, name } : v)) }),
    removeView: (id) => set({ views: get().views.filter((v) => v.id !== id) }),
    moveView: (id, dir) => {
      const v = [...get().views];
      const i = v.findIndex((x) => x.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= v.length) return;
      [v[i], v[j]] = [v[j], v[i]];
      set({ views: v });
    },
    setEntrance: (entrance) => set({ entrance }),
    setHall: (hall) => {
      if (!hall && !get().hall) return;
      setVenueHall(hall); // before set(), so everything that re-renders already sees the new geometry
      set({
        hall,
        views: hall ? hallViews(hall) : DEFAULT_VIEWS,
        entrance: hall ? hallEntrance(hall) : DEFAULT_ENTRANCE,
        selectedId: null,
        viewMode: get().viewMode === 'plan' ? 'plan' : '3d',
      });
      if (get().viewMode === '3d') get().flyTo(homePose(), { dur: 0.01 });
    },

    setBearing: (bearing) => {
      const h = get().hall;
      if (!h) return;
      const hall = { ...h, bearing };
      setVenueHall(hall);
      set({ hall });
    },

    setGizmo: (gizmo) => set({ gizmo }),
    setSnap: (snap) => set({ snap }),
    setShowPerson: (showPerson) => set({ showPerson }),
  };
});

// Autosave to the browser so a refresh never loses work (the real product saves to the server).
let prev = { items: useEditor.getState().items, views: useEditor.getState().views, entrance: useEditor.getState().entrance, hall: useEditor.getState().hall };
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useEditor.subscribe((s) => {
  if (s.items === prev.items && s.views === prev.views && s.entrance === prev.entrance && s.hall === prev.hall) return;
  prev = { items: s.items, views: s.views, entrance: s.entrance, hall: s.hall };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(useEditor.getState().toDoc()));
    } catch {
      /* storage full or blocked: ignore in the PoC */
    }
  }, 400);
});

// Dev-only handle, so the editor can be driven from the browser console while testing.
if (import.meta.env.DEV) Object.assign(window, { __editor: useEditor, __decor: allDecor });
