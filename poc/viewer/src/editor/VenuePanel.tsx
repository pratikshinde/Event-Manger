import { useRef, useState } from 'react';
import { useEditor } from '../scene/store';
import { DEFAULT_ENTRANCE } from './shared';
import { dropToFloor } from '../scan/runtime';
import { useScan } from '../scan/scanStore';
import { HallForm } from './HallForm';
import { hallEntrance } from './shared';

// The "Venue" tab: load the real scan, then three simple fixes (turn it upright, set the real size, set the floor).

export function VenuePanel() {
  const scan = useScan();
  const entrance = useEditor((s) => s.entrance);
  const setEntrance = useEditor((s) => s.setEntrance);
  const hall = useEditor((s) => s.hall);
  const fileRef = useRef<HTMLInputElement>(null);
  const [real, setReal] = useState('');

  const measured = scan.measureA && scan.measureB ? Math.hypot(scan.measureA[0] - scan.measureB[0], scan.measureA[1] - scan.measureB[1], scan.measureA[2] - scan.measureB[2]) : null;

  const openFile = async (f: File) => scan.loadFile(f.name, await f.arrayBuffer());
  const loadSample = async () => {
    try {
      const r = await fetch('/samples/sample-venue.splat');
      if (!r.ok) throw new Error(String(r.status));
      scan.loadFile('sample-venue.splat', await r.arrayBuffer());
    } catch {
      scan.setStatus('The sample file could not be loaded.');
    }
  };
  const applyScale = () => {
    const v = Number(real);
    if (!measured || !Number.isFinite(v) || v <= 0) return;
    scan.set({ scale: scan.scale * (v / measured) });
    scan.setMeasure(null, null);
    scan.setTool(null);
    setReal('');
    setTimeout(dropToFloor, 0);
  };
  const turn = (axis: 0 | 1 | 2, by: number) => {
    const r: [number, number, number] = [...scan.rot];
    r[axis] = ((r[axis] + by + 540) % 360) - 180;
    scan.set({ rot: r });
    setTimeout(dropToFloor, 0);
  };

  return (
    <div className="venue">
      <HallForm />

      <h3>Drone or phone scan</h3>
      <p className="muted">
        {scan.file ? (
          <>
            Real scan: <strong>{scan.file.name}</strong>
            <br />
            {scan.status}
            {scan.count > 0 && ` · ${scan.count.toLocaleString()} splats`}
          </>
        ) : (
          <>Optional: load a scan of the real venue to design inside it. It replaces the hall while loaded. {scan.status}</>
        )}
      </p>
      <div className="row tight">
        <button onClick={() => fileRef.current?.click()}>Load scan…</button>
        <button onClick={loadSample} title="A synthetic half-size hall, to try the steps below">Try sample</button>
      </div>
      <input ref={fileRef} type="file" accept=".ply,.spz,.splat,.ksplat" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ''; }} />

      {scan.file && scan.count > 0 && (
        <>
          <h3>1 · Turn it upright</h3>
          <p className="muted">Scans often come out sideways or upside-down.</p>
          <div className="row tight wrap">
            <button onClick={() => turn(0, 180)}>Flip upside-down</button>
            <button onClick={() => turn(1, -90)}>Turn ⟲ 90°</button>
            <button onClick={() => turn(1, 90)}>Turn ⟳ 90°</button>
          </div>
          <label className="field">
            <span>Fine turn</span>
            <input type="range" min={-180} max={180} step={1} value={scan.rot[1]} onChange={(e) => scan.set({ rot: [scan.rot[0], Number(e.target.value), scan.rot[2]] })} />
            <output>{Math.round(scan.rot[1])}°</output>
          </label>

          <h3>2 · Set the real size</h3>
          <p className="muted">A video has no real scale. Click two points a known distance apart (a wall, a door), then type the real distance.</p>
          <div className="row tight">
            <button className={scan.tool === 'measure' ? 'on' : ''} onClick={() => scan.setTool(scan.tool === 'measure' ? null : 'measure')}>
              {scan.tool === 'measure' ? 'Click two points…' : 'Measure two points'}
            </button>
          </div>
          {measured !== null && (
            <div className="row tight">
              <span className="muted">Now {measured.toFixed(2)} m. Real:</span>
              <input type="number" min={0.1} step={0.1} value={real} onChange={(e) => setReal(e.target.value)} placeholder="m" className="narrow" />
              <button onClick={applyScale} disabled={!real}>Apply</button>
            </div>
          )}
          <label className="field">
            <span>Scale</span>
            <input type="number" step={0.05} min={0.01} value={Number(scan.scale.toFixed(3))} onChange={(e) => Number(e.target.value) > 0 && scan.set({ scale: Number(e.target.value) })} />
            <output>×</output>
          </label>

          <h3>3 · Set the floor</h3>
          <div className="row tight wrap">
            <button className={scan.tool === 'floor' ? 'on' : ''} onClick={() => scan.setTool(scan.tool === 'floor' ? null : 'floor')}>
              {scan.tool === 'floor' ? 'Click the floor…' : 'Click the floor'}
            </button>
            <button onClick={dropToFloor}>Lowest point = floor</button>
          </div>

          <label className="inline check">
            <input type="checkbox" checked={scan.hideBuilding} onChange={(e) => scan.set({ hideBuilding: e.target.checked })} />
            Hide the placeholder building
          </label>
          <div className="row tight">
            <button className="danger" onClick={() => (scan.remove(), setEntrance(hall ? hallEntrance(hall) : DEFAULT_ENTRANCE))}>Remove scan</button>
          </div>
        </>
      )}

      <h3>Entrance</h3>
      <p className="muted">Where guests arrive. The walk-through and the tour start here. Now at {entrance.pos[0].toFixed(1)}, {entrance.pos[1].toFixed(1)} m.</p>
      <div className="row tight">
        <button className={scan.tool === 'entrance' ? 'on' : ''} onClick={() => scan.setTool(scan.tool === 'entrance' ? null : 'entrance')}>
          {scan.tool === 'entrance' ? 'Click the entrance…' : 'Mark the entrance'}
        </button>
        <button onClick={() => setEntrance(hall ? hallEntrance(hall) : DEFAULT_ENTRANCE)}>Reset</button>
      </div>
    </div>
  );
}
