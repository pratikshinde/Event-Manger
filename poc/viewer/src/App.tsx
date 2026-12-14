import { useEffect } from 'react';
import { Inspector } from './editor/Inspector';
import { Palette } from './editor/Palette';
import { Toolbar } from './editor/Toolbar';
import { Viewport } from './editor/Viewport';
import { useEditor } from './scene/store';
import { useScan } from './scan/scanStore';

export default function App() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') && (el as HTMLInputElement).type !== 'range') return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? st.redo() : st.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
      } else if (e.key === 'Escape') {
        // Esc steps back one level: seat -> walking -> design; tour -> design; otherwise cancel the tool.
        if (st.viewMode === 'seat') st.standUp();
        else if (st.viewMode === 'walk' || st.viewMode === 'tour') st.backToDesign();
        else {
          st.arm(null);
          st.select(null);
          st.setSpotPick(false);
          useScan.getState().setTool(null);
        }
      } else if (st.viewMode === 'walk' || st.viewMode === 'seat' || st.viewMode === 'tour') {
        return; // the keys below are design shortcuts
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedId) {
        e.preventDefault();
        st.remove(st.selectedId);
      } else if (e.key.toLowerCase() === 'w') st.setGizmo('translate');
      else if (e.key.toLowerCase() === 'e') st.setGizmo('rotate');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <Toolbar />
      <Palette />
      <Viewport />
      <Inspector />
    </div>
  );
}
