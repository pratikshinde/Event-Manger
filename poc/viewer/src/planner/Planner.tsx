import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { money } from '../decor/util';
import { totalOf } from '../pricing/rates';
import { currentPrices } from '../pricing/store';
import { fixDesign } from '../agent/check';
import { generatePlan, type EventType, type Plan } from './generate';
import { READY, themeAnswers, themeColours } from './themes';
import { planFromBrief, planFromVideo, type DesignBrief } from './brief';
import type { EventFile } from './eventFile';
import { cancelVideo, uploadVideo, useResult, useVideoJob } from './videoJob';
import { Review } from './Review';
import { photoScanBuilt } from './photoScan';
import { keepPhotos, photosInHall } from './photos';
import { Chat, briefOf, startChat, useChat } from './Chat';
import { nextQuestion } from './questions';
import { showProjects, useAccount } from '../account/store';

// The video says what is wanted: it is uploaded, processed, and shown for review before anything is built. Or a ready
// theme dresses the hall in one click. Everything placed is an ordinary item, adjusted with the normal editor.

export const usePlanner = create<{ open: boolean; set: (p: { open?: boolean }) => void }>((set) => ({
  open: false,
  set: (p) => set(p),
}));

// Dev-only handle, so many layouts can be generated and checked from the browser console.
if (import.meta.env.DEV) Object.assign(window, { __plan: generatePlan, __brief: planFromBrief });

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** choose a video (or a result file made by the script) and say how the directions will be given */
function VideoUpload() {
  const { error } = useVideoJob();
  const [rotate, setRotate] = useState('');
  const [photo, setPhoto] = useState(false);
  const [phone, setPhone] = useState(() => localStorage.getItem('venue3d.phone') ?? '');
  // said before a video is picked: the server would refuse it only after the choosing
  const user = useAccount((s) => s.user);
  const [signInFirst, setSignInFirst] = useState(false);
  useEffect(() => {
    fetch('/api/me')
      .then((r) => r.json())
      .then((d) => setSignInFirst(!!d.uploadNeedsSignIn))
      .catch(() => {});
  }, [user]);

  const pick = async (file: File, silent: boolean) => {
    startChat(silent ? 'silent' : 'spoken');
    if (!/\.json$/i.test(file.name)) {
      localStorage.setItem('venue3d.phone', phone.trim());
      return uploadVideo(file, { rotate, phone: phone.trim(), silent, photo });
    }
    let data: unknown = null;
    try {
      data = JSON.parse(await file.text());
    } catch {
      /* reported as not an event file */
    }
    useResult(data);
  };

  const chooser = (label: string, silent: boolean) => (
    <label className="from-video" hidden={signInFirst}>
      {label}
      <input
        type="file"
        accept="video/*,.mkv,.json,application/json"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void pick(f, silent);
          e.target.value = '';
        }}
      />
    </label>
  );

  return (
    <div className="turn">
      <h3>From a video</h3>
      <p className="muted">
        See how your video is used in the <a href="/privacy.html" target="_blank">privacy policy</a>.
      </p>
      <p className="ask">Film your hall, then choose how to tell me what you want.</p>
      {signInFirst && (
        <>
          <p className="warn">Sign in first: this server takes videos only from signed-in people.</p>
          <button className="next" onClick={() => (usePlanner.getState().set({ open: false }), showProjects())}>
            Sign in or create an account
          </button>
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={photo} onChange={(e) => setPhoto(e.target.checked)} /> Also make a photo scan (about 15 minutes more; it looks blurry)
      </label>
      {chooser('Upload video and chat with me', true)}
      {chooser('Upload video with my spoken directions', false)}
      <p className="muted">North is the way the camera faces when you start recording: east is to its right, west to its left, south behind.</p>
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

/** the questions, then the design: no video needed */
function PlanWithMe({ onBuild }: { onBuild: (brief: DesignBrief, venue?: string) => void }) {
  const { answers } = useChat();
  const complete = !nextQuestion(answers, {});
  return (
    <>
      <Chat said={{}} />
      <div className="turn">
        {complete && (
          <button className="next" onClick={() => onBuild({ event: 'Wedding', guests: 100, ...briefOf(answers) }, answers.venue)}>
            Build the design
          </button>
        )}{' '}
        <button onClick={() => startChat(null)}>Start again</button>
      </div>
    </>
  );
}

/** The video on its way, the chat beside it, and once both are done a last check before building. */
function FromVideo({ onBuild }: { onBuild: (file: EventFile, brief: DesignBrief, venue?: string) => void }) {
  const { stage, percent, step, seconds, result } = useVideoJob();
  const { mode, answers } = useChat();
  // what was heard is only known when the video is done; a silent video says nothing, so its questions start at once
  const said = result?.said ?? {};
  const chatting = mode === 'silent' || !!result;
  const complete = chatting && !nextQuestion(answers, said);
  return (
    <>
      {!result && (
        <div className="turn" aria-live="polite">
          <p className="ask">{stage === 'uploading' ? `Uploading the video… ${percent}%` : `${step || 'Processing the video'}… ${clock(seconds)}`}</p>
          <progress {...(stage === 'uploading' && { value: percent, max: 100 })} />
          {mode !== 'silent' && <p className="muted">When I have heard your directions, I will ask about anything you did not say.</p>}
          <button onClick={cancelVideo}>Cancel</button>
        </div>
      )}
      {chatting && <Chat said={said} />}
      {result && complete && <Review key={JSON.stringify(answers)} file={result} answered={briefOf(answers)} onBuild={(brief) => onBuild(result, brief, answers.venue)} onCancel={cancelVideo} />}
    </>
  );
}

/** the agent looks over a design it has just planned: things in the way are moved, the rest is said */
function checked(plan: Plan) {
  const { items, left } = fixDesign(plan.hall, plan.items, plan.seats);
  plan.items = items;
  plan.notes.push(...left.map((p) => `Please look: ${p.text}`));
}

const estimate = (plan: Plan) => totalOf(plan.items, currentPrices().rates);

export function Planner() {
  const { open, set } = usePlanner();
  const hall = useEditor((s) => s.hall);
  const itemCount = useEditor((s) => s.items.length);
  const scanOn = useScan((s) => s.file !== null);
  const stage = useVideoJob((s) => s.stage);
  const talking = useChat((s) => s.mode === 'new');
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
  const buildFromVideo = (file: EventFile, brief: DesignBrief, venue?: string) => {
    const made = planFromVideo(brief, file.filmed, hall, file.look, file.venue);
    if ('error' in made) return setError(made.error);
    const { plan, filmed, turn } = made;
    checked(plan);
    if (itemCount && !confirm(`Build this design? It replaces the ${itemCount} items now in the design.`)) return;
    if (scanOn) useScan.getState().remove();
    useEditor.getState().setHall({ ...plan.hall, ...(venue && { name: venue }), ...(filmed.length > 1 && { filmed }) });
    useEditor.getState().applyDesign(plan.items);
    setError('');
    photoScanBuilt(turn);
    // the real pictures line up only with the room that was filmed, not with another hall that was open
    // a built room is turned to its walls, which the pictures are not
    keepPhotos(brief.hall && file.photos && !file.venue ? photosInHall(file.photos, file.filmed, turn, file.middle, file.room ? Math.sqrt((brief.hall.width * brief.hall.length) / (file.room.width * file.room.length)) : 1) : [], plan.hall);
    cancelVideo(); // the video has become a design
    setReady({ name: file.name, plan });
  };

  /** the answers become a design in a new hall of the size given, or in the hall on screen */
  const buildFromAnswers = (brief: DesignBrief, venue?: string) => {
    const plan = planFromBrief(brief, hall);
    if ('error' in plan) return setError(plan.error);
    checked(plan);
    if (itemCount && !confirm(`Build this design? It replaces the ${itemCount} items now in the design.`)) return;
    if (plan.newHall) {
      useScan.getState().remove();
      useEditor.getState().setHall({ ...plan.hall, ...(venue && { name: venue }) });
    }
    useEditor.getState().applyDesign(plan.items);
    setError('');
    startChat(null);
    setReady({ name: venue ?? brief.event, plan });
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
        ) : stage !== 'idle' ? (
          <>
            <FromVideo onBuild={buildFromVideo} />
            {error && <p className="error">{error}</p>}
          </>
        ) : talking ? (
          <>
            <PlanWithMe onBuild={buildFromAnswers} />
            {error && <p className="error">{error}</p>}
          </>
        ) : (
          <>
            <div className="turn">
              <h3>Plan it with me</h3>
              <p className="ask">Tell me about the function in English, Hindi or Kannada. I ask only what is missing.</p>
              <button className="next" onClick={() => startChat('new')}>
                Start
              </button>
            </div>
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
