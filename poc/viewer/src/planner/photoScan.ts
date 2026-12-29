import { create } from 'zustand';
import { useScan } from '../scan/scanStore';
import { useEditor } from '../scene/store';

// The photo scan of the real room. It takes many minutes longer than the design, so it is followed on its own and put
// under the decorations when asked for. The scan has its floor at 0 and faces the way the filming started (north);
// only the middle of the room and, when the hall was turned to put its stage east or west, the turn have to be matched.

interface State {
  id: string;
  status: 'idle' | 'building' | 'ready' | 'loading' | 'failed';
  seconds: number;
  /** degrees the design's hall is turned from the scan; null until a design has been built */
  turn: number | null;
  error: string;
}

const IDLE: State = { id: '', status: 'idle', seconds: 0, turn: null, error: '' };
const KEY = 'venue3d.photoScan';

const saved = (): State => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    return s ? { ...s, status: s.status === 'loading' ? 'ready' : s.status } : IDLE;
  } catch {
    return IDLE;
  }
};
export const usePhotoScan = create<State>(saved);
usePhotoScan.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)));

let watching = '';
async function watch(id: string) {
  if (watching === id) return;
  watching = id;
  let missed = 0;
  while (usePhotoScan.getState().id === id && usePhotoScan.getState().status === 'building') {
    const res = await fetch(`/api/video/${id}`).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (usePhotoScan.getState().id !== id) break;
    if (res?.status === 404 || res?.status === 401 || (!res?.ok && ++missed > 30)) usePhotoScan.setState({ status: 'failed', error: 'The server no longer has this scan.' });
    else if (res?.ok && body) {
      missed = 0;
      if (body.scan === 'ready') usePhotoScan.setState({ status: 'ready' });
      else if (body.scan !== 'building') usePhotoScan.setState({ status: 'failed', error: 'The photo scan could not be made. Film slowly and cover every wall.' });
      else usePhotoScan.setState({ seconds: body.seconds });
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  watching = '';
}

export function trackPhotoScan(id: string) {
  if (usePhotoScan.getState().id !== id) usePhotoScan.setState({ ...IDLE, id, status: 'building' });
  void watch(id);
}

/** the design now on screen came from this video, with its hall turned this far */
export const photoScanBuilt = (turn: number) => usePhotoScan.setState({ turn });

export function dropPhotoScan() {
  const { id, status } = usePhotoScan.getState();
  if (status === 'building') void fetch(`/api/video/${id}`, { method: 'DELETE' }).catch(() => null);
  usePhotoScan.setState(IDLE);
}

/** The middle of the room in a .splat file (32 bytes a splat, position first), ignoring the few strays far outside. */
export function roomCentre(bytes: ArrayBuffer): [number, number] {
  const count = Math.floor(bytes.byteLength / 32);
  const step = Math.max(1, Math.floor(count / 20000));
  const view = new DataView(bytes);
  const x: number[] = [];
  const z: number[] = [];
  for (let i = 0; i < count; i += step) {
    x.push(view.getFloat32(i * 32, true));
    z.push(view.getFloat32(i * 32 + 8, true));
  }
  const middle = (v: number[]) => {
    v.sort((a, b) => a - b);
    return v.length ? (v[Math.floor(v.length * 0.02)] + v[Math.floor(v.length * 0.98)]) / 2 : 0;
  };
  return [middle(x), middle(z)];
}

/** how far to move the turned scan so that the middle of its room is at the middle of the hall */
export function scanOffset([x, z]: [number, number], turn: number): [number, number, number] {
  const c = Math.cos((turn * Math.PI) / 180);
  const s = Math.sin((turn * Math.PI) / 180);
  const round = (v: number) => Math.round(v * 100) / 100 || 0;
  return [round(-(x * c + z * s)), 0, round(-(z * c - x * s))];
}

export async function showPhotoScan() {
  const { id, turn } = usePhotoScan.getState();
  usePhotoScan.setState({ status: 'loading', error: '' });
  try {
    const res = await fetch(`/api/video/${id}/scan`);
    if (!res.ok) throw new Error();
    const bytes = await res.arrayBuffer();
    useScan.getState().loadFile('room.venue.splat', bytes);
    useScan.getState().set({ rot: [0, turn ?? 0, 0], offset: scanOffset(roomCentre(bytes), turn ?? 0) });
    usePhotoScan.setState({ status: 'ready' });
    useEditor.getState().setViewMode('walk'); // a photo scan is only good from inside; from outside it is a cloud
  } catch {
    usePhotoScan.setState({ status: 'ready', error: 'The scan could not be fetched. Check that the server is running.' });
  }
}

// the page was reloaded while a scan was being made
if (usePhotoScan.getState().status === 'building') void watch(usePhotoScan.getState().id);
