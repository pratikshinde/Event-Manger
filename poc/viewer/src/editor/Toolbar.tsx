import { useRef } from 'react';
import { useEditor } from '../scene/store';
import { Pop } from './Pop';

export function Toolbar() {
  const s = useEditor();
  const fileRef = useRef<HTMLInputElement>(null);

  const save = () => {
    const blob = new Blob([JSON.stringify(s.toDoc(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'venue-design.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const load = async (file: File) => {
    try {
      const dropped = s.load(JSON.parse(await file.text()));
      if (dropped) alert(`${dropped} item(s) used an unknown decor type and were skipped.`);
    } catch {
      alert('That file is not a valid design.');
    }
  };

  return (
    <header className="toolbar">
      <strong className="brand">Venue 3D design editor <em>PoC</em></strong>

      <div className="seg">
        <button className={s.viewMode === '3d' ? 'on' : ''} onClick={() => s.setViewMode('3d')}>3D</button>
        <button className={s.viewMode === 'plan' ? 'on' : ''} onClick={() => s.setViewMode('plan')}>Plan</button>
      </div>
      <div className="seg">
        <button className={s.gizmo === 'translate' ? 'on' : ''} onClick={() => s.setGizmo('translate')}>Move (W)</button>
        <button className={s.gizmo === 'rotate' ? 'on' : ''} onClick={() => s.setGizmo('rotate')}>Rotate (E)</button>
      </div>
      <Pop label="Options">
        <label className="inline">
          Snap to a grid of
          <select value={s.snap} onChange={(e) => s.setSnap(Number(e.target.value))}>
            <option value={0}>Off</option>
            <option value={0.1}>0.1 m</option>
            <option value={0.25}>0.25 m</option>
            <option value={0.5}>0.5 m</option>
            <option value={1}>1 m</option>
          </select>
        </label>
        <label className="inline">
          <input type="checkbox" checked={s.showPerson} onChange={(e) => s.setShowPerson(e.target.checked)} />
          Show a person for scale
        </label>
      </Pop>

      <span className="spacer" />

      <button onClick={s.undo} disabled={!s.past.length}>Undo</button>
      <button onClick={s.redo} disabled={!s.future.length}>Redo</button>
      <button onClick={save}>Save</button>
      <button onClick={() => fileRef.current?.click()}>Open</button>
      <button className="danger" onClick={() => s.items.length && confirm('Remove everything you placed?') && s.clear()}>Clear</button>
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
