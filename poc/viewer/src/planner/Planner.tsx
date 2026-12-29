import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { money } from '../decor/util';
import { totalOf } from '../pricing/rates';
import { currentPrices } from '../pricing/store';
import { generatePlan, type EventType, type Plan } from './generate';
import { READY, themeAnswers, themeColours } from './themes';
import { planFromBrief, planFromVideo, type DesignBrief } from './brief';
import type { EventFile } from './eventFile';
import { cancelVideo, uploadVideo, useResult, useVideoJob } from './videoJob';
import { Review } from './Review';

// The video says what is wanted: it is uploaded, processed, and shown for review before anything is built. Or a ready
// theme dresses the hall in one click. Everything placed is an ordinary item, adjusted with the normal editor.

export const usePlanner = create<{ open: boolean; set: (p: { open?: boolean }) => void }>((set) => ({
  open: false,
  set: (p) => set(p),
}));

// Dev-only handle, so many layouts can be generated and checked from the browser console.
if (import.meta.env.DEV) Object.assign(window, { __plan: generatePlan, __brief: planFromBrief });

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** choose a video (or a result file made by the script), then watch it being processed */
function VideoUpload() {
  const { stage, percent, step, seconds, error } = useVideoJob();
  const [rotate, setRotate] = useState('');
  const [message, setMessage] = useState('');
  const [phone, setPhone] = useState(() => localStorage.getItem('venue3d.phone') ?? '');

  const pick = async (file: File) => {
    if (!/\.json$/i.test(file.name)) {
      localStorage.setItem('venue3d.phone', phone.trim());
      return uploadVideo(file, { rotate, phone: phone.trim(), message: message.trim() });
    }
    let data: unknown = null;
    try {
      data = JSON.parse(await file.text());
    } catch {
      /* reported as not an event file */
    }
    useResult(data);
  };

  if (stage === 'uploading' || stage === 'working')
    return (
      <div className="turn" aria-live="polite">
        <p className="ask">{stage === 'uploading' ? `Uploading the video… ${percent}%` : `${step || 'Processing the video'}… ${clock(seconds)}`}</p>
        <progress {...(stage === 'uploading' && { value: percent, max: 100 })} />
        <p className="muted">This takes a few minutes. You can close this window and carry on; the result waits here.</p>
        <button onClick={cancelVideo}>Cancel</button>
      </div>
    );

  return (
    <div className="turn">
      <h3>From a video</h3>
      <p className="ask">Say what you want while filming. For a video without voice, describe it below.</p>
      <textarea
        rows={3}
        maxLength={2000}
        aria-label="What you want, if the video has no voice"
        placeholder="Example: Birthday for 40 guests, stage on the north side, balloon arch at the door"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <p className="muted">North is the way the camera faces when you start recording: east is to its right, west to its left, south behind.</p>
      <label className="from-video">
        Upload video
        <input
          type="file"
          accept="video/*,.mkv,.json,application/json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
            e.target.value = '';
          }}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <details>
        <summary>Options</summary>
        <label className="field">
          <span>Picture is sideways</span>
          <select value={rotate} onChange={(e) => setRotate(e.target.value)}>
            <option value="">No</option>
            <option value="right">Turn right</option>
            <option value="left">Turn left</option>
            <option value="half">Upside down</option>
          </select>
        </label>
        <label className="field">
          <span>Phone name</span>
          <input type="text" maxLength={30} value={phone} placeholder="e.g. myphone" onChange={(e) => setPhone(e.target.value.replace(/[^\w-]/g, ''))} />
        </label>
        <p className="muted">A phone name makes later videos about a minute faster. Use another name for another phone or zoom.</p>
      </details>
    </div>
  );
}

const estimate = (plan: Plan) => totalOf(plan.items, currentPrices().rates);

export function Planner() {
  const { open, set } = usePlanner();
  const hall = useEditor((s) => s.hall);
  const itemCount = useEditor((s) => s.items.length);
  const scanOn = useScan((s) => s.file !== null);
  const video = useVideoJob((s) => s.result);
  const [error, setError] = useState('');
  const [ready, setReady] = useState<{ name: string; plan: Plan } | null>(null);
  useEffect(() => {
    if (!open) setReady(null); // next time, start from the beginning again
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      set({ open: false });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, set]);

  if (!open) return null;

  /** one click: build a ready theme in the hall that is open. A converted hall's scan stays in view. */
  const applyTheme = (event: EventType, name: string) => {
    if (itemCount && !confirm(`Use "${name}"? It replaces the ${itemCount} items now in the design. Undo brings them back.`)) return;
    const plan = generatePlan(themeAnswers(event, hall), hall);
    if ('error' in plan) return setError(plan.error);
    if (plan.newHall) {
      useScan.getState().remove();
      useEditor.getState().setHall(plan.hall);
    }
    useEditor.getState().applyDesign(plan.items);
    setError('');
    setReady({ name, plan });
  };

  /** the reviewed requirements become a design, from the same templates as everything else */
  const buildFromVideo = (file: EventFile, brief: DesignBrief) => {
    const made = planFromVideo(brief, file.filmed, hall);
    if ('error' in made) return setError(made.error);
    const { plan, filmed } = made;
    if (itemCount && !confirm(`Build this design? It replaces the ${itemCount} items now in the design.`)) return;
    if (scanOn) useScan.getState().remove();
    useEditor.getState().setHall({ ...plan.hall, ...(filmed.length > 1 && { filmed }) });
    useEditor.getState().applyDesign(plan.items);
    setError('');
    cancelVideo(); // the video has become a design
    setReady({ name: file.name, plan });
  };

  return (
    <div className="planner" role="dialog" aria-label="New design">
      <header>
        <strong>New design</strong>
        <span className="spacer" />
        <button onClick={() => set({ open: false })} aria-label="Close planner">✕</button>
      </header>
      <div className="talk">
        {ready ? (
          <div className="turn">
            <p className="ask">
              {ready.name}: {ready.plan.items.length} items{ready.plan.seats > 0 && `, ${ready.plan.seats} seats`}. Estimate {money(estimate(ready.plan))} (before GST).
            </p>
            {ready.plan.notes.map((n) => (
              <p key={n} className="warn">{n}</p>
            ))}
            <p className="muted">Close this and click anything to move or restyle it. Undo brings back what was there before.</p>
            <button className="next" onClick={() => set({ open: false })}>Edit the design</button>{' '}
            <button onClick={() => setReady(null)}>Make another</button>
          </div>
        ) : video ? (
          <>
            <Review file={video} onBuild={(brief) => buildFromVideo(video, brief)} onCancel={cancelVideo} />
            {error && <p className="error">{error}</p>}
          </>
        ) : (
          <>
            <VideoUpload />
            <div className="turn">
              <h3>From a ready theme</h3>
              <p className="ask">One click decorates {hall ? (hall.name ?? 'this hall') : 'a new hall'}.</p>
              <div className="themes">
                {READY.map((r) => (
                  <button key={r.event} onClick={() => applyTheme(r.event, r.name)}>
                    <span className="dots">
                      {themeColours(r.event).map((c, i) => (
                        <i key={i} style={{ background: c }} />
                      ))}
                    </span>
                    {r.name}
                  </button>
                ))}
              </div>
              {error && <p className="error">{error}</p>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
