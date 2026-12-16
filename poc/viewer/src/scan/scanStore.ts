import { create } from 'zustand';
import { venue } from '../editor/shared';

// State of the real-venue scan (a Gaussian splat). Kept apart from the design: the scan belongs to the
// venue, not to one arrangement. The file bytes live in memory only in this PoC; the real product stores them.

export type ScanType = 'ply' | 'spz' | 'splat' | 'ksplat';
export type ScanTool = null | 'measure' | 'floor' | 'entrance';
type V3 = [number, number, number];

export interface ScanFile {
  name: string;
  type: ScanType;
  bytes: ArrayBuffer;
  /** changes every time a file is loaded, so the layer knows to rebuild */
  n: number;
}

interface ScanState {
  file: ScanFile | null;
  status: string;
  count: number;
  scale: number;
  /** degrees about X (tilt), Y (turn), Z (roll) */
  rot: V3;
  offset: V3;
  hideBuilding: boolean;
  tool: ScanTool;
  measureA: V3 | null;
  measureB: V3 | null;

  loadFile: (name: string, bytes: ArrayBuffer) => void;
  remove: () => void;
  setStatus: (s: string, count?: number) => void;
  set: (p: Partial<Pick<ScanState, 'scale' | 'rot' | 'offset' | 'hideBuilding'>>) => void;
  setTool: (t: ScanTool) => void;
  setMeasure: (a: V3 | null, b: V3 | null) => void;
}

const typeOf = (name: string): ScanType | null => {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'ply' || ext === 'spz' || ext === 'splat' || ext === 'ksplat' ? ext : null;
};

export const useScan = create<ScanState>((set, get) => ({
  file: null,
  status: '',
  count: 0,
  scale: 1,
  rot: [0, 0, 0],
  offset: [0, 0, 0],
  hideBuilding: true,
  tool: null,
  measureA: null,
  measureB: null,

  loadFile: (name, bytes) => {
    const type = typeOf(name);
    if (!type) {
      set({ status: 'Unsupported file. Use .ply, .spz, .splat or .ksplat.' });
      return;
    }
    set({
      file: { name, type, bytes, n: (get().file?.n ?? 0) + 1 },
      status: 'Loading…',
      count: 0,
      scale: 1,
      rot: [0, 0, 0],
      offset: [0, 0, 0],
      hideBuilding: true,
      tool: null,
      measureA: null,
      measureB: null,
    });
  },
  remove: () => {
    venue.scanBounds = null; // before set(), so the views that re-render already frame the building again
    set({ file: null, status: '', count: 0, tool: null, measureA: null, measureB: null });
  },
  setStatus: (status, count) => set({ status, ...(count !== undefined ? { count } : {}) }),
  set: (p) => set(p),
  setTool: (tool) => set({ tool, measureA: null, measureB: null }),
  setMeasure: (measureA, measureB) => set({ measureA, measureB }),
}));
