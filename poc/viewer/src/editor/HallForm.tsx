import { useRef, useState } from 'react';
import { useEditor } from '../scene/store';
import { WALL_NAMES, parseHall, type HallSpec } from '../venue/hall';

// "Venue" tab, first part: build the hall from measurements (a venue file, the sample, or typed in here).

type Row = Record<string, string>;
interface Draft {
  name: string;
  width: string;
  length: string;
  height: string;
  openings: Row[];
  pillars: Row[];
  hasStage: boolean;
  stage: Row;
}

const str = (v: unknown) => (v === undefined || v === null ? '' : String(v));

function draftFrom(h: HallSpec | null): Draft {
  return {
    name: h?.name ?? 'My hall',
    width: str(h?.size.width ?? 20),
    length: str(h?.size.length ?? 14),
    height: str(h?.size.height ?? 4),
    openings: h
      ? WALL_NAMES.flatMap((wall) => h.walls[wall].map((o) => ({ wall, type: o.type, name: o.name, fromLeft: str(o.fromLeft), width: str(o.width), height: str(o.height), sill: str(o.sill), style: str(o.style), color: str(o.color) })))
      : [{ wall: 'entrance', type: 'door', name: 'Main door', fromLeft: '8.75', width: '2.5', height: '2.6', sill: '0' }],
    pillars: h?.pillars.map((p) => ({ x: str(p.x), y: str(p.y), size: str(p.size) })) ?? [],
    hasStage: !!h?.stage,
    stage: h?.stage ? { x: str(h.stage.x), y: str(h.stage.y), width: str(h.stage.width), depth: str(h.stage.depth), height: str(h.stage.height) } : { x: '6', y: '11', width: '8', depth: '3', height: '0.6' },
  };
}

function Num({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="mini">
      <span>{label}</span>
      <input type="number" step="0.1" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function HallForm() {
  const hall = useEditor((s) => s.hall);
  const setHall = useEditor((s) => s.setHall);
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');

  const build = (data: unknown) => {
    const r = parseHall(data);
    if ('error' in r) {
      setError(r.error);
      return false;
    }
    setError('');
    setHall(r.hall);
    return true;
  };
  const openFile = async (f: File) => {
    try {
      if (build(JSON.parse(await f.text()))) setDraft(null);
    } catch {
      setError('That file is not a venue file.');
    }
  };
  const sample = async () => {
    try {
      const r = await fetch('/samples/sample-hall.json');
      if (!r.ok) throw new Error(String(r.status));
      if (build(await r.json())) setDraft(null);
    } catch {
      setError('The sample hall could not be loaded.');
    }
  };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(hall, null, 2)], { type: 'application/json' }));
    a.download = 'venue.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const submit = () => {
    if (!draft) return;
    const walls: Record<string, Row[]> = { entrance: [], stage: [], left: [], right: [] };
    for (const o of draft.openings) walls[o.wall].push(o);
    build({
      name: draft.name,
      size: { width: draft.width, length: draft.length, height: draft.height },
      walls,
      pillars: draft.pillars,
      stage: draft.hasStage ? draft.stage : null,
      services: hall?.services ?? [],
      rules: hall?.rules ?? [],
      bearing: hall?.bearing,
      // the form does not edit these: keep them, leaving out any that no longer fit
      floor: hall?.floor,
      pillarColor: hall?.pillarColor,
      fixtures: hall?.fixtures?.filter((f) => f.x + f.width <= Number(draft.width) && f.y + f.depth <= Number(draft.length) && f.height <= Number(draft.height)),
    });
  };

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const row = (key: 'openings' | 'pillars', i: number, p: Row) => draft && patch({ [key]: draft[key].map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const drop = (key: 'openings' | 'pillars', i: number) => draft && patch({ [key]: draft[key].filter((_, j) => j !== i) });

  return (
    <div className="hallform">
      <h3>Your hall</h3>
      <p className="muted">
        {hall ? (
          <>
            <strong>{hall.name}</strong>: {hall.size.width} × {hall.size.length} m, {hall.size.height} m high. Press Plan at the top for the measured drawing.
          </>
        ) : (
          <>Showing a demo building. Build your real hall from its measurements.</>
        )}
      </p>
      {hall && hall.rules.length > 0 && <p className="muted">Venue rules: {hall.rules.join('; ')}.</p>}
      <div className="row tight wrap">
        <button className={draft ? 'on' : ''} onClick={() => setDraft(draft ? null : draftFrom(hall))}>
          {hall ? 'Edit measurements' : 'Enter measurements'}
        </button>
        <button onClick={() => fileRef.current?.click()}>Load venue file…</button>
        <button onClick={sample}>Sample hall</button>
        {hall && <button onClick={save}>Save venue file</button>}
        {hall && <button onClick={() => (setHall(null), setDraft(null))}>Demo building</button>}
      </div>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden data-kind="venue" onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ''; }} />
      {error && <p className="error" role="alert">{error}</p>}

      {draft && (
        <div className="hall-fields">
          <p className="muted">Metres. Face a wall from inside and measure from its left corner.</p>
          <label className="field wide">
            <span>Name</span>
            <input type="text" maxLength={60} value={draft.name} onChange={(e) => patch({ name: e.target.value })} />
          </label>
          <div className="minis">
            <Num label="Width" value={draft.width} onChange={(width) => patch({ width })} />
            <Num label="Length" value={draft.length} onChange={(length) => patch({ length })} />
            <Num label="Height" value={draft.height} onChange={(height) => patch({ height })} />
          </div>

          <h3>Doors and windows</h3>
          {draft.openings.map((o, i) => (
            <div className="hall-row" key={i}>
              <div className="row tight">
                <select aria-label="Door or window" value={o.type} onChange={(e) => row('openings', i, { type: e.target.value, name: '', sill: e.target.value === 'window' ? '1' : '0' })}>
                  <option value="door">Door</option>
                  <option value="window">Window</option>
                </select>
                <select aria-label="Which wall" value={o.wall} onChange={(e) => row('openings', i, { wall: e.target.value })}>
                  <option value="entrance">Entrance</option>
                  <option value="stage">Stage side</option>
                  <option value="left">Left</option>
                  <option value="right">Right</option>
                </select>
                <button className="danger" title="Remove" onClick={() => drop('openings', i)}>✕</button>
              </div>
              <div className="minis">
                <Num label="From left" value={o.fromLeft} onChange={(fromLeft) => row('openings', i, { fromLeft })} />
                <Num label="Width" value={o.width} onChange={(width) => row('openings', i, { width })} />
                <Num label="Height" value={o.height} onChange={(height) => row('openings', i, { height })} />
                {o.type === 'window' && <Num label="Sill" value={o.sill} onChange={(sill) => row('openings', i, { sill })} />}
              </div>
            </div>
          ))}
          <div className="row tight">
            <button onClick={() => patch({ openings: [...draft.openings, { wall: 'left', type: 'window', name: '', fromLeft: '1', width: '1.5', height: '1.4', sill: '1' }] })}>+ Door or window</button>
          </div>

          <h3>Pillars</h3>
          {draft.pillars.map((p, i) => (
            <div className="minis" key={i}>
              <Num label="From left wall" value={p.x} onChange={(x) => row('pillars', i, { x })} />
              <Num label="From entrance" value={p.y} onChange={(y) => row('pillars', i, { y })} />
              <Num label="Size" value={p.size} onChange={(size) => row('pillars', i, { size })} />
              <button className="danger" title="Remove" onClick={() => drop('pillars', i)}>✕</button>
            </div>
          ))}
          <div className="row tight">
            <button onClick={() => patch({ pillars: [...draft.pillars, { x: '4', y: '4', size: '0.5' }] })}>+ Pillar</button>
          </div>

          <label className="inline check">
            <input type="checkbox" checked={draft.hasStage} onChange={(e) => patch({ hasStage: e.target.checked })} />
            The hall has a fixed stage
          </label>
          {draft.hasStage && (
            <div className="minis">
              <Num label="From left wall" value={draft.stage.x} onChange={(x) => patch({ stage: { ...draft.stage, x } })} />
              <Num label="From entrance" value={draft.stage.y} onChange={(y) => patch({ stage: { ...draft.stage, y } })} />
              <Num label="Width" value={draft.stage.width} onChange={(width) => patch({ stage: { ...draft.stage, width } })} />
              <Num label="Depth" value={draft.stage.depth} onChange={(depth) => patch({ stage: { ...draft.stage, depth } })} />
              <Num label="Height" value={draft.stage.height} onChange={(height) => patch({ stage: { ...draft.stage, height } })} />
            </div>
          )}

          <div className="row tight">
            <button className="big on" onClick={submit}>Build hall</button>
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      )}
    </div>
  );
}
