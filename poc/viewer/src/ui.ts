import { create } from 'zustand';

// Which side panels are showing. They are closed by default, so the hall gets the screen.
export const useUi = create<{
  /** left panel: the decor catalogue, the hall set-up, or nothing */
  panel: 'add' | 'hall' | null;
  /** right panel: the item list with prices (the panel also opens when an item is selected) */
  list: boolean;
  toggle: (panel: 'add' | 'hall') => void;
  set: (p: { panel?: 'add' | 'hall' | null; list?: boolean }) => void;
}>((set) => ({
  panel: null,
  list: false,
  toggle: (panel) => set((s) => ({ panel: s.panel === panel ? null : panel })),
  set: (p) => set(p),
}));
