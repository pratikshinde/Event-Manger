import { useMemo, useRef } from 'react';
import { useEditor } from '../scene/store';
import { Pop } from './Pop';
import { usePlanner } from '../planner/Planner';
import { startPreview } from '../present/Present';
import { openSampleHall } from '../planner/sample';
import { summarise } from '../present/stops';
import { money } from '../decor/util';
import { useUi } from '../ui';
import { usePricing } from '../pricing/store';
import { leaveProject, openPriceList, showProjects, useAccount } from '../account/store';

// Only what a manager reaches for all the time is on the bar; the rest is behind "More".
export function Toolbar() {
  const items = useEditor((s) => s.items);
  const viewMode = useEditor((s) => s.viewMode);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const snap = useEditor((s) => s.snap);
  const showPerson = useEditor((s) => s.showPerson);
  const ui = useUi();
  const project = useAccount((s) => s.current);
  const st = useEditor.getState;
  const fileRef = useRef<HTMLInputElement>(null);
  const prices = usePricing((s) => s.saved);
  const total = useMemo(() => summarise(items).total, [items, prices]);

  const save = () => {
    const blob = new Blob([JSON.stringify(st().toDoc(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'venue-design.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const load = async (file: File) => {
    try {
      const dropped = st().load(JSON.parse(await file.text()));
      leaveProject();
      if (dropped) alert(`${dropped} item(s) used an unknown decor type and were skipped.`);
    } catch {
      alert('That file is not a valid design.');
    }
  };

  const sample = () => {
    const { items: placed, hall } = st();
    if ((placed.length || hall) && !confirm('Open the sample hall? It replaces what is on screen, so save your design first if you want to keep it.')) return;
    const error = openSampleHall();
    if (error) alert(error);
    else leaveProject();
  };

  return (
    <header className="toolbar">
      <strong className="brand">Venue designer <em>PoC</em></strong>

      <button className="plan-event" onClick={() => (useAccount.setState({ open: false }), usePricing.setState({ view: null }), usePlanner.getState().set({ open: true }))}>✨ Plan an event</button>
      <button className="preview-btn" onClick={startPreview} title="See the whole arrangement, step by step">▶ Preview</button>

      <span className="gap" />
      <button className={ui.panel === 'add' ? 'on' : ''} onClick={() => ui.toggle('add')}>+ Add items</button>
      <button className={ui.panel === 'hall' ? 'on' : ''} onClick={() => ui.toggle('hall')}>Hall</button>

      <button onClick={showProjects} title={project ? `Project: ${project.name}` : 'Sign in, save and open projects'}>Projects</button>

      <span className="spacer" />

      <div className="seg">
        <button className={viewMode === '3d' ? 'on' : ''} onClick={() => st().setViewMode('3d')}>3D</button>
        <button className={viewMode === 'plan' ? 'on' : ''} onClick={() => st().setViewMode('plan')}>Plan</button>
      </div>
      {items.length > 0 && (
        <button className={ui.list ? 'on' : ''} onClick={() => (st().select(null), ui.set({ list: !ui.list }))} title="Everything placed, with prices">
          {money(total)}
        </button>
      )}
      <button onClick={() => st().undo()} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">↶</button>
      <button onClick={() => st().redo()} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">↷</button>
      <Pop label="More" right>
        {(close) => (
          <>
            <button onClick={() => (save(), close())}>Save design</button>
            <button onClick={() => fileRef.current?.click()}>Open design…</button>
            <button onClick={() => (close(), sample())}>Open sample hall</button>
            <button onClick={() => (close(), openPriceList())}>Price list</button>
            <button className="danger" onClick={() => items.length && confirm('Remove everything you placed?') && (st().clear(), close())}>Clear design</button>
            <label className="inline">
              Snap to a grid of
              <select value={snap} onChange={(e) => st().setSnap(Number(e.target.value))}>
                <option value={0}>Off</option>
                <option value={0.1}>0.1 m</option>
                <option value={0.25}>0.25 m</option>
                <option value={0.5}>0.5 m</option>
                <option value={1}>1 m</option>
              </select>
            </label>
            <label className="inline">
              <input type="checkbox" checked={showPerson} onChange={(e) => st().setShowPerson(e.target.checked)} />
              Show a person for scale
            </label>
          </>
        )}
      </Pop>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = '';
        }}
      />
    </header>
  );
}
