import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { money } from '../decor/util';
import { usePricing } from '../pricing/store';
import { useUi } from '../ui';
import { buildStops, summarise, type Stop } from './stops';
import { saveVideo, useRecorder } from './record';

// "Preview": the editing tools disappear and the camera shows the whole arrangement, stop by stop, with captions.

export const usePresent = create<{ stops: Stop[]; i: number; playing: boolean; details: boolean }>(() => ({
  stops: [],
  i: 0,
  playing: false,
  details: true,
}));

export function startPreview() {
  const st = useEditor.getState();
  useUi.getState().set({ panel: null, list: false });
  usePresent.setState({ stops: buildStops(st.items, st.hall), i: 0, playing: true, details: window.innerWidth > 900 && (st.items.length > 0 || !st.hall?.model?.tour) && !st.hall?.model?.tourWithItems });
  st.setViewMode('present');
}

export const goToStop = (i: number) => {
  const n = usePresent.getState().stops.length;
  if (n) usePresent.setState({ i: Math.max(0, Math.min(n - 1, i)) });
};

export const togglePlay = () => {
  const { playing, i, stops } = usePresent.getState();
  // pressing play at the end starts again
  if (!playing && i === stops.length - 1) usePresent.setState({ i: 0, playing: true });
  else usePresent.setState({ playing: !playing });
};

const ease = (t: number) => t * t * (3 - 2 * t);

/** Inside the 3D canvas: moves the camera for the current stop and advances while playing. */
export function PresentRunner() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const size = useThree((s) => s.size);
  const t = useRef(0);
  const at = useRef(-1);
  const a = useMemo(() => new THREE.Vector3(), []);
  const b = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    camera.fov = 55;
    camera.updateProjectionMatrix();
    at.current = -1;
    return () => {
      camera.clearViewOffset();
      camera.fov = 50;
      camera.updateProjectionMatrix();
    };
  }, [camera]);

  useFrame((_, dt) => {
    const { stops, i, playing, details } = usePresent.getState();
    const s = stops[i];
    if (!s) return;
    if (at.current !== i) {
      at.current = i;
      t.current = 0;
    } else if (playing) t.current += Math.min(dt, 0.1);
    const k = ease(Math.min(1, t.current / s.secs));
    // a filmed path is shown with about the lens it was filmed with
    const fov = s.path ? 60 : 55;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    if (s.fit) {
      // keep the footprint clear of the details card on the right and the controls at the bottom
      const right = details ? 260 : 0;
      const top = 30;
      const bottom = 80;
      const freeW = Math.max(200, size.width - right);
      const freeH = Math.max(200, size.height - top - bottom);
      camera.setViewOffset(size.width, size.height, right / 2, (bottom - top) / 2, size.width, size.height);
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const aspect = size.width / Math.max(1, size.height);
      const forDepth = (s.fit.d / (2 * half)) * (size.height / freeH);
      const forWidth = (s.fit.w / (2 * half * aspect)) * (size.width / freeW);
      const dist = Math.max(forDepth, forWidth) * 1.02;
      // a slow swing across the angled view; the straight-down plan stays still
      const swing = s.fit.tilt ? (k - 0.5) * 0.5 : 0;
      const flat = Math.sin(s.fit.tilt) * dist;
      camera.position.set(s.fit.cx + Math.sin(swing) * flat, Math.cos(s.fit.tilt) * dist, s.fit.cz + Math.cos(swing) * flat + 0.01);
      camera.lookAt(s.fit.cx, 0, s.fit.cz);
    } else if (s.path) {
      camera.clearViewOffset();
      const f = Math.min(1, t.current / s.secs) * (s.path.length - 1);
      const n = Math.min(s.path.length - 2, Math.floor(f));
      const [p0, l0] = s.path[n];
      const [p1, l1] = s.path[n + 1];
      camera.position.lerpVectors(a.set(...p0), b.set(...p1), f - n);
      camera.lookAt(a.set(...l0).lerp(b.set(...l1), f - n));
    } else if (s.from && s.to && s.look) {
      camera.clearViewOffset();
      camera.position.lerpVectors(a.set(...s.from), b.set(...s.to), k);
      camera.lookAt(a.set(...s.look).lerp(b.set(...(s.lookTo ?? s.look)), k));
    }

    if (playing && t.current >= s.secs) {
      if (i + 1 < stops.length) usePresent.setState({ i: i + 1 });
      else usePresent.setState({ playing: false });
    }
  });
  return null;
}

/** On top of the canvas: caption, controls and the summary of what is in the design. */
export function PresentOverlay() {
  const { stops, i, playing } = usePresent();
  const items = useEditor((s) => s.items);
  const hasTour = useEditor((s) => !!s.hall?.model?.tour?.length);
  const details = usePresent((p) => p.details);
  const [price, setPrice] = useState(true);
  const prices = usePricing((s) => s.saved);
  const sum = useMemo(() => summarise(items), [items, prices]);
  const recordError = useRecorder((r) => r.error);
  const s = stops[i];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') goToStop(usePresent.getState().i + 1);
      else if (e.key === 'ArrowLeft') goToStop(usePresent.getState().i - 1);
      else if (e.key === ' ') togglePlay();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!s) return null;
  return (
    <>
      {/* a quick fade hides the jump between two places */}
      <div className="fade" key={i} />
      <div className="caption">
        <strong>{s.title}</strong>
        <span>{s.text}</span>
      </div>
      <div className="present-top">
        <button onClick={saveVideo} disabled={items.length === 0 && !hasTour} title="Record this preview as a video to send to a client">⬇ Save video</button>
        <button onClick={() => usePresent.setState({ details: !details })}>{details ? 'Hide details' : 'Show details'}</button>
        <button className="exit" onClick={() => useEditor.getState().backToDesign()}>Exit preview</button>
      </div>
      {details && (
        <aside className="summary">
          {sum.seats > 0 && (
            <p className="big-number">
              <strong>{sum.seats}</strong> chairs
            </p>
          )}
          {sum.groups.map((g) => (
            <div key={g.name}>
              <h3>{g.name}</h3>
              <ul>
                {g.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          ))}
          {items.length === 0 && <p className="muted">Nothing placed yet.</p>}
          {items.length > 0 && (
            <>
              <label className="inline check">
                <input type="checkbox" checked={price} onChange={(e) => setPrice(e.target.checked)} />
                Show price
              </label>
              {price && (
                <div className="total">
                  <span>Estimate (demo)</span>
                  <strong>{money(sum.total)}</strong>
                </div>
              )}
            </>
          )}
        </aside>
      )}
      {recordError && <div className="hint">{recordError}</div>}
      <nav className="player">
        <button onClick={() => goToStop(i - 1)} disabled={i === 0} aria-label="Previous view">◀</button>
        <button className="play" onClick={togglePlay}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
        <button onClick={() => goToStop(i + 1)} disabled={i === stops.length - 1} aria-label="Next view">▶▶</button>
        <span className="stops">
          {stops.map((x, n) => (
            <button key={x.title} className={n === i ? 'on' : ''} onClick={() => goToStop(n)}>
              {x.title}
            </button>
          ))}
        </span>
      </nav>
    </>
  );
}
