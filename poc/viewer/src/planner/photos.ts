// Real pictures from the video, each with where the camera stood, so that the decoration can be shown on the real place.
// Kept in the browser's own database: they are too big for localStorage.

import { create } from 'zustand';
import type { HallSpec } from '../venue/hall';
import type { V3 } from '../venue/model';

export interface Photo {
  /** data: URLs only, so that a file never makes the viewer call out */
  image: string;
  /** grey picture: value / 20 = metres from the camera */
  depth?: string;
  pos: V3;
  forward: V3;
  up: V3;
  /** vertical field of view, degrees */
  fov: number;
  /** real metres for each metre of the depth picture, when the room's true size is known */
  scale?: number;
}

const point = (v: unknown): v is V3 => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) < 500);
const picture = (v: unknown, type: string, max: number) => typeof v === 'string' && v.length <= max && v.startsWith(`data:image/${type};base64,`) && /^[A-Za-z0-9+/=]+$/.test(v.slice(v.indexOf(',') + 1));

export function readPhotos(input: unknown): Photo[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((p) => picture(p?.image, 'jpeg', 900_000) && point(p.pos) && point(p.forward) && point(p.up) && p.fov > 10 && p.fov < 150)
    .slice(0, 16)
    .map((p) => ({ image: p.image, pos: p.pos, forward: p.forward, up: p.up, fov: p.fov, ...(picture(p.depth, 'png', 80_000) && { depth: p.depth }), ...(p.scale >= 0.6 && p.scale <= 1.6 && { scale: p.scale }) }));
}

/** The pictures' camera places in the frame of the drawn hall: the walk in the middle of the room (as the room was
 *  drawn) and turned as far as the hall is turned from the way the camera first faced. */
export function photosInHall(photos: Photo[], filmed: [V3, V3][], turn: number, centre?: [number, number], scale = 1): Photo[] {
  const middle = (axis: 0 | 2) => (filmed.length ? (Math.max(...filmed.map(([e]) => e[axis])) + Math.min(...filmed.map(([e]) => e[axis]))) / 2 : 0);
  // or the middle between the walls, when they were found
  const [mx, mz] = centre ?? [middle(0), middle(2)];
  const c = Math.round(Math.cos((turn * Math.PI) / 180));
  const s = Math.round(Math.sin((turn * Math.PI) / 180));
  const turned = ([x, y, z]: V3): V3 => [x * c + z * s, y, z * c - x * s];
  // every distance from the camera step is put right by the same amount, which leaves the pictures as they are
  const k = scale >= 0.6 && scale <= 1.6 ? scale : 1;
  return photos.map((p) => ({ ...p, scale: k, pos: turned([(p.pos[0] - mx) * k, p.pos[1] * k, (p.pos[2] - mz) * k]), forward: turned(p.forward), up: turned(p.up) }));
}

interface Kept {
  photos: Photo[];
  /** the hall they were taken in: they are not offered in any other */
  hall: string;
}

export const hallKey = (h: HallSpec | null) => (h ? `${h.size.width}x${h.size.length}x${h.size.height}:${h.bearing ?? 0}` : '');

export const usePhotos = create<Kept>(() => ({ photos: [], hall: '' }));

function store(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<unknown> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(undefined);
    const open = indexedDB.open('venue3d', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('photos');
    open.onerror = () => resolve(undefined);
    open.onsuccess = () => {
      const request = run(open.result.transaction('photos', mode).objectStore('photos'));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    };
  });
}

export function keepPhotos(photos: Photo[], hall: HallSpec) {
  const kept = { photos, hall: hallKey(hall) };
  usePhotos.setState(kept);
  void store('readwrite', (s) => s.put(kept, 'last'));
}

void store('readonly', (s) => s.get('last')).then((kept) => {
  const k = kept as Kept | undefined;
  if (k && !usePhotos.getState().photos.length) usePhotos.setState({ photos: readPhotos(k.photos), hall: String(k.hall) });
});
