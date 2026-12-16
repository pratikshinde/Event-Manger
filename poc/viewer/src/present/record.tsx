import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { startPreview, usePresent } from './Present';
import { summarise } from './stops';

// "Save video": plays the Preview once at a fixed 1920 x 1080 and records it, with a title card, captions and a
// closing summary, so it can be sent to a client. The captions on screen are HTML, so they are drawn again here.

const W = 1920;
const H = 1080;
const WARMUP = 1.5; // shaders compile and the canvas settles; not recorded
const INTRO = 3;
const OUTRO = 5;
const FONT = 'system-ui, "Segoe UI", sans-serif';

export const useRecorder = create<{ recording: boolean; progress: number; error: string; screen: HTMLCanvasElement | null }>(() => ({
  recording: false,
  progress: 0,
  error: '',
  screen: null,
}));

/** Draws one frame of the video from the freshly rendered 3D canvas. */
let onFrame: ((source: HTMLCanvasElement, dt: number) => void) | null = null;
let abort: (() => void) | null = null;

export const cancelRecording = () => abort?.();

export interface Video {
  blob: Blob;
  name: string;
}

function card(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  g.fillStyle = 'rgba(18,20,26,0.84)';
  g.beginPath();
  g.roundRect(x, y, w, h, 18);
  g.fill();
}

export function recordPreview(): Promise<Video | null> {
  if (useRecorder.getState().recording) return Promise.resolve(null);
  const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => window.MediaRecorder?.isTypeSupported(m));
  if (!mime) {
    useRecorder.setState({ error: 'This browser cannot record video. Use Chrome or Edge.' });
    return Promise.resolve(null);
  }

  const { items, hall } = useEditor.getState();
  const title = hall?.name?.trim() || 'Your event';
  const sum = summarise(items);
  const facts = [hall ? `${hall.size.width} × ${hall.size.length} m hall` : '', sum.seats ? `${sum.seats} chairs` : ''].filter(Boolean).join('  ·  ');

  const screen = document.createElement('canvas');
  screen.width = W;
  screen.height = H;
  const g = screen.getContext('2d', { alpha: false })!;
  g.fillStyle = '#101217';
  g.fillRect(0, 0, W, H);

  return new Promise((resolve) => {
    startPreview();
    usePresent.setState({ playing: false, details: false });
    const stops = usePresent.getState().stops;
    const length = INTRO + OUTRO + stops.reduce((s, x) => s + x.secs, 0);

    const stream = screen.captureStream(30);
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);

    let phase: 'warmup' | 'intro' | 'tour' | 'outro' | 'done' = 'warmup';
    let inPhase = 0;
    let total = 0;
    let stop = 0;
    let sinceStop = 10;

    const finish = (keep: boolean) => {
      if (phase === 'done') return;
      phase = 'done';
      onFrame = null;
      abort = null;
      unwatch();
      document.removeEventListener('visibilitychange', onHidden);
      const close = () => {
        useRecorder.setState({ recording: false, screen: null });
        if (useEditor.getState().viewMode === 'present') useEditor.getState().backToDesign();
        const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
        const safe = title.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') || 'event';
        resolve(keep && chunks.length ? { blob: new Blob(chunks, { type: mime.split(';')[0] }), name: `${safe}-preview.${ext}` } : null);
      };
      if (rec.state === 'inactive') close();
      else {
        rec.onstop = close;
        rec.stop();
      }
    };
    // leaving the preview cancels; a hidden window draws nothing, so the recording waits
    const unwatch = useEditor.subscribe((s) => {
      if (s.viewMode !== 'present') finish(false);
    });
    const onHidden = () => {
      if (document.hidden && rec.state === 'recording') rec.pause();
      else if (!document.hidden && rec.state === 'paused') rec.resume();
    };
    document.addEventListener('visibilitychange', onHidden);
    abort = () => finish(false);

    onFrame = (source, dt) => {
      inPhase += dt;
      if (phase !== 'warmup') total += dt;
      const p = usePresent.getState();
      if (p.i !== stop) {
        stop = p.i;
        sinceStop = 0;
      }
      sinceStop += dt;

      if (phase === 'warmup' && inPhase >= WARMUP) {
        phase = 'intro';
        inPhase = 0;
        sinceStop = 0;
        rec.start(1000);
      } else if (phase === 'intro' && inPhase >= INTRO) {
        phase = 'tour';
        inPhase = 0;
        usePresent.setState({ playing: true });
      } else if (phase === 'tour' && !p.playing && p.i === stops.length - 1) {
        phase = 'outro';
        inPhase = 0;
      } else if (phase === 'outro' && inPhase >= OUTRO) {
        finish(true);
        return;
      }
      if (phase === 'warmup') return;

      g.drawImage(source, 0, 0, W, H);
      g.textBaseline = 'top';
      const s = stops[p.i];
      if (phase === 'intro') {
        g.fillStyle = 'rgba(10,12,16,0.55)';
        g.fillRect(0, 0, W, H);
        g.fillStyle = '#ffffff';
        g.textAlign = 'center';
        g.font = `700 96px ${FONT}`;
        g.fillText(title, W / 2, H / 2 - 120, W - 200);
        g.font = `400 40px ${FONT}`;
        g.fillText('Event preview', W / 2, H / 2 + 10);
        g.fillStyle = '#c9cfdb';
        g.fillText(facts, W / 2, H / 2 + 76);
      } else if (phase === 'tour' && s) {
        g.textAlign = 'left';
        g.font = `700 44px ${FONT}`;
        const tw = g.measureText(s.title).width;
        g.font = `400 32px ${FONT}`;
        const w = Math.max(tw, g.measureText(s.text).width) + 72;
        card(g, 48, H - 190, Math.min(w, W - 96), 142);
        g.fillStyle = '#ffffff';
        g.font = `700 44px ${FONT}`;
        g.fillText(s.title, 84, H - 166);
        g.fillStyle = '#c9cfdb';
        g.font = `400 32px ${FONT}`;
        g.fillText(s.text, 84, H - 102, W - 170);
      } else if (phase === 'outro') {
        const lines: { head?: string; line?: string }[] = sum.groups.flatMap((x) => [{ head: x.name }, ...x.lines.map((line) => ({ line }))]);
        const step = Math.min(52, 680 / Math.max(1, lines.length));
        const h = 220 + lines.length * step;
        g.fillStyle = 'rgba(10,12,16,0.5)';
        g.fillRect(0, 0, W, H);
        card(g, W / 2 - 430, (H - h) / 2, 860, h);
        let y = (H - h) / 2 + 48;
        g.textAlign = 'center';
        g.fillStyle = '#ffffff';
        g.font = `700 56px ${FONT}`;
        g.fillText(title, W / 2, y, 780);
        g.fillStyle = '#c9cfdb';
        g.font = `400 34px ${FONT}`;
        g.fillText(facts, W / 2, y + 78);
        y += 148;
        for (const l of lines) {
          g.fillStyle = l.head ? '#ffd27a' : '#ffffff';
          g.font = `${l.head ? 700 : 400} ${Math.round(step * 0.64)}px ${FONT}`;
          g.fillText(l.head ?? l.line ?? '', W / 2, y, 780);
          y += step;
        }
      }
      // a short fade hides the jump between two places
      const fade = phase === 'outro' ? 0 : Math.max(0, 1 - sinceStop / 0.5);
      if (fade > 0) {
        g.fillStyle = `rgba(11,13,17,${fade})`;
        g.fillRect(0, 0, W, H);
      }
      const progress = Math.min(99, Math.round((total / length) * 100));
      if (progress !== useRecorder.getState().progress) useRecorder.setState({ progress });
    };

    useRecorder.setState({ recording: true, progress: 0, error: '', screen });
  });
}

/** The button's action: record, then hand the file to the browser as a download. */
export async function saveVideo() {
  const video = await recordPreview();
  if (!video) return;
  const url = URL.createObjectURL(video.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = video.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Inside the 3D canvas while recording: renders each frame itself so that it can be copied. */
export function RecordFrames() {
  useFrame(({ gl, scene, camera }, dt) => {
    gl.render(scene, camera);
    onFrame?.(gl.domElement, Math.min(dt, 0.1));
  }, 1);
  return null;
}

/** Covers the screen while recording and shows exactly what goes into the file. */
export function RecordOverlay() {
  const { screen, progress } = useRecorder();
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (screen) holder.current?.replaceChildren(screen);
  }, [screen]);
  return (
    <div className="recording-cover">
      <strong>Recording the video… {progress}%</strong>
      <div ref={holder} />
      <span>It takes about a minute. Keep this window open and in front.</span>
      <button onClick={cancelRecording}>Cancel</button>
    </div>
  );
}

// developer handle, like window.__editor
if (import.meta.env.DEV) Object.assign(window, { __record: recordPreview });
