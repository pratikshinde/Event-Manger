import { create } from 'zustand';

export type Light = 'day' | 'evening';

const KEY = 'venue3d-view';
const saved: { light?: Light; softShadows?: boolean } = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
})();
const keep = (p: typeof saved) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...saved, ...Object.assign(saved, p) }));
  } catch {
    /* private window: the setting lasts for this visit only */
  }
};
/** phones and tablets start without the extra shadow pass: it costs frame rate there */
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

// Which side panels are showing. They are closed by default, so the hall gets the screen.
export const useUi = create<{
  /** left panel: the decor catalogue, the hall set-up, or nothing */
  panel: 'add' | 'hall' | null;
  /** right panel: the item list with prices (the panel also opens when an item is selected) */
  list: boolean;
  /** how the venue is lit: working daylight, or the look of the event itself */
  light: Light;
  /** contact shadows where things meet (an extra pass over every frame) */
  softShadows: boolean;
  setLight: (light: Light) => void;
  setSoftShadows: (softShadows: boolean) => void;
  toggle: (panel: 'add' | 'hall') => void;
  set: (p: { panel?: 'add' | 'hall' | null; list?: boolean }) => void;
}>((set) => ({
  panel: null,
  list: false,
  light: saved.light === 'evening' ? 'evening' : 'day',
  softShadows: saved.softShadows ?? !touch,
  setLight: (light) => (keep({ light }), set({ light })),
  setSoftShadows: (softShadows) => (keep({ softShadows }), set({ softShadows })),
  toggle: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  set: (p) => set(p),
}));
