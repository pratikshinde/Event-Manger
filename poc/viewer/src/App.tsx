import { PhotoView } from './planner/PhotoView';
import { useEffect } from 'react';
import { Projects } from './account/Projects';
import { AgentChat } from './agent/AgentChat';
import { Inspector } from './editor/Inspector';
import { Palette } from './editor/Palette';
import { Toolbar } from './editor/Toolbar';
import { Viewport } from './editor/Viewport';
import { Planner, usePlanner } from './planner/Planner';
import { PhotoScanBar } from './planner/PhotoScanBar';
import { isPreview, useEditor } from './scene/store';
import { useScan } from './scan/scanStore';
import { useUi } from './ui';
import { restoreSession, useAccount } from './account/store';
import { PriceList } from './pricing/PriceList';
import { QuoteSheet } from './pricing/QuoteSheet';
import { usePricing } from './pricing/store';

export default function App() {
  const presenting = useEditor((s) => s.viewMode === 'present');
  const selected = useEditor((s) => s.selectedId !== null);
  const panel = useUi((s) => s.panel);
  const list = useUi((s) => s.list);
  const pricing = usePricing((s) => s.view);

  useEffect(() => void restoreSession(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') && (el as HTMLInputElement).type !== 'range') return;
      if (usePlanner.getState().open || useAccount.getState().open || usePricing.getState().view) return; // the planner is in front; design shortcuts wait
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
        else if (st.viewMode === 'walk' || st.viewMode === 'tour' || st.viewMode === 'present') st.backToDesign();
        else {
          st.arm(null);
          st.select(null);
          st.setSpotPick(false);
          useScan.getState().setTool(null);
          useUi.getState().set({ list: false });
        }
      } else if (isPreview(st.viewMode)) {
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

  // the viewport keeps its place in this list, so the 3D canvas is never rebuilt
  return (
    <div className={presenting ? 'app presenting' : 'app'}>
      {!presenting && <Toolbar />}
      {!presenting && panel && <Palette />}
      <Viewport />
      {!presenting && (selected || list) && <Inspector />}
      {!presenting && <Planner />}
      {!presenting && <AgentChat />}
      {!presenting && <PhotoScanBar />}
      {!presenting && <PhotoView />}
      {!presenting && <Projects />}
      {!presenting && pricing === 'list' && <PriceList />}
      {!presenting && pricing === 'quote' && <QuoteSheet />}
    </div>
  );
}
