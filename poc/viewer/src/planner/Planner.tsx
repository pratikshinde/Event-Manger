import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import { money } from '../decor/util';
import { totalOf } from '../pricing/rates';
import { currentPrices } from '../pricing/store';
import { THEMES, USUAL, generatePlan, type Answers, type EventType, type Plan, type Seating, type StageType, type ThemeName } from './generate';
import { READY, themeAnswers, themeColours } from './themes';
import { planFromBrief, type DesignBrief } from './brief';
import { parseEventFile, pathInHall, type EventFile } from './eventFile';
import { Review } from './Review';
import { capital, hallBearing, opposite, wallDirection, type Direction } from '../venue/compass';
import type { HallSpec } from '../venue/hall';

// The planner asks one question at a time, then builds the whole design. Everything it places is an ordinary item,
// so the manager adjusts it with the normal editor afterwards.

export const usePlanner = create<{ open: boolean; answers: Partial<Answers>; set: (p: { open?: boolean; answers?: Partial<Answers> }) => void }>((set) => ({
  open: false,
  answers: {},
  set: (p) => set(p),
}));

// Dev-only handle, so many layouts can be generated and checked from the browser console.
if (import.meta.env.DEV) Object.assign(window, { __plan: generatePlan, __brief: planFromBrief });

/** the questions asked here; the other directions only come from a design brief */
type Id = Exclude<keyof Answers, 'entranceSide' | 'photoSide' | 'catering' | 'cateringSide'>;
interface Option {
  value: string;
  label: string;
  note?: string;
}

const EVENTS: EventType[] = ['Wedding', 'Reception', 'Engagement', 'Haldi', 'Mehendi', 'Sangeet', 'Birthday', 'Corporate'];
const SIZES = [
  { label: 'Room at home', width: 5, length: 4, height: 3 },
  { label: 'Small hall', width: 12, length: 9, height: 3.5 },
  { label: 'Marriage hall', width: 24, length: 16, height: 5 },
  { label: 'Large hall', width: 36, length: 24, height: 7 },
];
const STAGES: Option[] = [
  { value: 'platform', label: 'Platform with backdrop' },
  { value: 'mandap', label: 'Mandap' },
  { value: 'royal', label: 'Royal jharokha stage' },
  { value: 'jhoola', label: 'Flower swing (jhoola)' },
  { value: 'sweetheart', label: 'Sweetheart sofa' },
  { value: 'led', label: 'LED screen' },
  { value: 'round', label: 'Round stage' },
  { value: 'runway', label: 'Platform with runway' },
  { value: 'none', label: 'No stage' },
];
const SEATING: Option[] = [
  { value: 'rows', label: 'Chairs in rows' },
  { value: 'round', label: 'Round tables' },
  { value: 'banquet', label: 'Long dining tables' },
  { value: 'floor', label: 'Floor seating (baithak)' },
  { value: 'standing', label: 'Standing tables' },
];
const MULTI: Record<'balloons' | 'florals' | 'lights' | 'entrance' | 'traditional', Option[]> = {
  traditional: [
    { value: 'toran', label: 'Marigold toran' },
    { value: 'rangoli', label: 'Rangoli' },
    { value: 'lamps', label: 'Brass lamps' },
    { value: 'kalash', label: 'Kalash pots' },
    { value: 'banana', label: 'Banana plants' },
    { value: 'urli', label: 'Urli bowls' },
    { value: 'umbrellas', label: 'Umbrellas' },
    { value: 'lanterns', label: 'Hanging lanterns' },
    { value: 'pandal', label: 'Pandal ceiling drapes' },
  ],
  balloons: [
    { value: 'arch', label: 'Arch at the door' },
    { value: 'garland', label: 'Garland behind stage' },
    { value: 'columns', label: 'Columns at stage' },
    { value: 'heart', label: 'Heart' },
    { value: 'wall', label: 'Photo wall' },
  ],
  florals: [
    { value: 'arch', label: 'Aisle arch' },
    { value: 'stands', label: 'Aisle flower stands' },
    { value: 'marigold', label: 'Flower curtain' },
    { value: 'wall', label: 'Flower photo wall' },
  ],
  lights: [
    { value: 'fairy', label: 'Fairy lights' },
    { value: 'drape', label: 'Drapes behind stage' },
    { value: 'uplighters', label: 'Uplighters' },
  ],
  entrance: [
    { value: 'carpet', label: 'Red carpet' },
    { value: 'sign', label: 'Welcome sign' },
    { value: 'gate', label: 'Entrance gate' },
    { value: 'planters', label: 'Planters' },
    { value: 'lamps', label: 'Lamp posts' },
  ],
};
const ORDER: Id[] = ['eventType', 'hall', 'stage', 'stageSide', 'seating', 'guests', 'traditional', 'florals', 'lights', 'entrance', 'balloons', 'theme', 'message'];
const needed = (id: Id, a: Partial<Answers>, hall: HallSpec | null) => {
  if (id === 'message') return !!a.entrance?.includes('sign');
  // no side to choose without a stage, or when the hall's stage is built in
  if (id === 'stageSide') return a.stage !== 'none' && !(a.hall === 'current' && hall?.stage);
  return true;
};

const QUESTION: Record<Id, string> = {
  eventType: 'What kind of event is it?',
  hall: 'How big is the place? Pick a size or type the measurements.',
  stage: 'Do you want a stage? Which type?',
  stageSide: 'Which side of the hall should the stage be on?',
  seating: 'How should guests sit?',
  guests: 'How many guests need a place?',
  balloons: 'Any balloon decoration? Tick all you want.',
  florals: 'Any flowers?',
  lights: 'Lights and drapes?',
  entrance: 'What goes at the entrance?',
  traditional: 'Which traditional Indian touches?',
  theme: 'Which colour theme?',
  message: 'What should the welcome sign say?',
};

function said(id: Id, a: Partial<Answers>): string {
  const names = (list: string[] | undefined, opts: Option[]) => (list?.length ? list.map((v) => opts.find((o) => o.value === v)?.label ?? v).join(', ') : 'None');
  if (id === 'hall') return a.hall === 'current' ? 'The hall already built' : a.hall ? `${a.hall.width} × ${a.hall.length} m, ${a.hall.height} m high` : '';
  if (id === 'stage') return STAGES.find((o) => o.value === a.stage)?.label ?? '';
  if (id === 'stageSide') return a.stageSide ? `${capital(a.stageSide)} side` : '';
  if (id === 'seating') return SEATING.find((o) => o.value === a.seating)?.label ?? '';
  if (id === 'balloons' || id === 'florals' || id === 'lights' || id === 'entrance' || id === 'traditional') return names(a[id], MULTI[id]);
  return String(a[id] ?? '');
}

function Choices({ options, onPick, usual }: { options: Option[]; onPick: (v: string) => void; usual?: string }) {
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={o.value} className={o.value === usual ? 'usual' : ''} onClick={() => onPick(o.value)}>
          {o.label}
          {o.value === usual && <small> usual</small>}
          {o.note && <small> {o.note}</small>}
        </button>
      ))}
    </div>
  );
}

function Multi({ options, start, onDone }: { options: Option[]; start: string[]; onDone: (v: string[]) => void }) {
  const [on, setOn] = useState(start);
  return (
    <>
      <div className="chips">
        {options.map((o) => (
          <button key={o.value} aria-pressed={on.includes(o.value)} className={on.includes(o.value) ? 'on' : ''} onClick={() => setOn(on.includes(o.value) ? on.filter((v) => v !== o.value) : [...on, o.value])}>
            {on.includes(o.value) ? '✓ ' : ''}
            {o.label}
          </button>
        ))}
      </div>
      <button className="next" onClick={() => onDone(options.map((o) => o.value).filter((v) => on.includes(v)))}>
        {on.length ? 'Next' : 'None, next'}
      </button>
    </>
  );
}

function SizeQuestion({ onPick }: { onPick: (v: Answers['hall']) => void }) {
  const hall = useEditor((s) => s.hall);
  const [w, setW] = useState('20');
  const [l, setL] = useState('14');
  const [h, setH] = useState('4');
  const ok = Number(w) >= 3 && Number(w) <= 80 && Number(l) >= 3 && Number(l) <= 80 && Number(h) >= 2.2 && Number(h) <= 15;
  return (
    <>
      <div className="chips">
        {hall && (
          <button className="usual" onClick={() => onPick('current')}>
            Use “{hall.name}” <small>{hall.size.width} × {hall.size.length} m</small>
          </button>
        )}
        {SIZES.map((s) => (
          <button key={s.label} onClick={() => onPick({ width: s.width, length: s.length, height: s.height })}>
            {s.label} <small>{s.width} × {s.length} m</small>
          </button>
        ))}
      </div>
      <div className="minis">
        {([['Width', w, setW], ['Length', l, setL], ['Height', h, setH]] as const).map(([label, value, set]) => (
          <label className="mini" key={label}>
            <span>{label} (m)</span>
            <input type="number" value={value} onChange={(e) => set(e.target.value)} />
          </label>
        ))}
        <button disabled={!ok} onClick={() => onPick({ width: Number(w), length: Number(l), height: Number(h) })}>Use these</button>
      </div>
      {!ok && <p className="error">Width and length 3 to 80 m, height 2.2 to 15 m.</p>}
    </>
  );
}

/** An existing hall offers its own walls; a new one can face any way, with the main door opposite the stage. */
function SideQuestion({ answers, onPick }: { answers: Partial<Answers>; onPick: (v: Direction) => void }) {
  const hall = useEditor((s) => s.hall);
  const here = answers.hall === 'current' && hall;
  const options: { value: Direction; note: string }[] = here
    ? (
        [
          ['stage', 'facing the door'],
          ['left', 'left as you walk in'],
          ['right', 'right as you walk in'],
        ] as const
      ).map(([wall, note]) => ({ value: wallDirection(hallBearing(hall), wall), note }))
    : (['north', 'east', 'south', 'west'] as const).map((d) => ({ value: d, note: `door on the ${capital(opposite(d))}` }));
  return (
    <>
      <div className="chips">
        {options.map((o) => (
          <button key={o.value} onClick={() => onPick(o.value)}>
            {capital(o.value)} <small>{o.note}</small>
          </button>
        ))}
      </div>
      {here && <p className="muted">Wrong directions? Click the compass at the top right to set them.</p>}
    </>
  );
}

function GuestsQuestion({ answers, onPick }: { answers: Partial<Answers>; onPick: (v: number) => void }) {
  const hall = useEditor((s) => s.hall);
  const [n, setN] = useState('100');
  // how many this hall can take with the chosen stage and seating
  const max = useMemo(() => {
    const r = generatePlan({ ...(answers as Answers), guests: 5000, balloons: [], florals: [], lights: [], entrance: [], traditional: [], theme: 'Pastel', message: '' }, hall);
    return 'error' in r ? null : r.seats;
  }, [answers, hall]);
  const options = [10, 20, 50, 100, 200, 300, 500].filter((v) => max === null || v <= max);
  return (
    <>
      {max !== null && <p className="muted">This hall fits about {max} with that stage and seating.</p>}
      <div className="chips">
        {options.map((v) => (
          <button key={v} onClick={() => onPick(v)}>
            {v}
          </button>
        ))}
        {max !== null && max > 0 && <button onClick={() => onPick(max)}>As many as fit ({max})</button>}
      </div>
      <div className="minis">
        <label className="mini">
          <span>Other number</span>
          <input type="number" min={0} value={n} onChange={(e) => setN(e.target.value)} />
        </label>
        <button disabled={!(Number(n) >= 0 && n !== '')} onClick={() => onPick(Math.round(Number(n)))}>Use this</button>
      </div>
    </>
  );
}

function MessageQuestion({ event, onPick }: { event: EventType; onPick: (v: string) => void }) {
  const [text, setText] = useState(event === 'Birthday' ? 'Happy Birthday' : event === 'Corporate' ? 'Welcome' : `Welcome to our ${event.toLowerCase()}`);
  return (
    <form
      className="row tight"
      onSubmit={(e) => {
        e.preventDefault();
        onPick(text);
      }}
    >
      <input type="text" className="say" maxLength={40} autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Welcome sign text" />
      <button type="submit" className="next">Next</button>
    </form>
  );
}

const estimate = (plan: Plan) => totalOf(plan.items, currentPrices().rates);

export function Planner() {
  const { open, answers, set } = usePlanner();
  const hall = useEditor((s) => s.hall);
  const itemCount = useEditor((s) => s.items.length);
  const scanOn = useScan((s) => s.file !== null);
  const [done, setDone] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState<{ name: string; plan: Plan } | null>(null);
  const [video, setVideo] = useState<EventFile | null>(null);
  useEffect(() => {
    if (!open) {
      setReady(null); // next time, start from the themes again
      setVideo(null);
    }
  }, [open]);
  const end = useRef<HTMLDivElement>(null);

  const next = ORDER.find((id) => needed(id, answers, hall) && answers[id] === undefined);

  // braces matter: newer browsers return a promise from scrollIntoView, and an effect must not return one
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [next, done, open, error]);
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

  const openVideoFile = async (file: File) => {
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      data = null;
    }
    const read = parseEventFile(data);
    if ('error' in read) return setError(read.error);
    setError('');
    setVideo(read);
  };

  /** the reviewed requirements become a design, from the same templates as everything else */
  const buildFromVideo = (file: EventFile, brief: DesignBrief) => {
    const plan = planFromBrief(brief, hall);
    if ('error' in plan) return setError(plan.error);
    if (itemCount && !confirm(`Build this design? It replaces the ${itemCount} items now in the design.`)) return;
    if (scanOn) useScan.getState().remove();
    const filmed = pathInHall(file.filmed, plan.hall);
    useEditor.getState().setHall({ ...plan.hall, ...(filmed.length > 1 && { filmed }) });
    useEditor.getState().applyDesign(plan.items);
    setError('');
    setVideo(null);
    setReady({ name: file.name, plan });
  };

  const answer = <K extends Id>(id: K, value: Answers[K]) => {
    setDone(null);
    setError('');
    set({ answers: { ...answers, [id]: value } });
  };
  /** go back to a question: forget it and everything after it */
  const redo = (id: Id) => {
    setDone(null);
    setError('');
    const keep: Partial<Answers> = {};
    for (const k of ORDER.slice(0, ORDER.indexOf(id))) if (answers[k] !== undefined) (keep as Record<string, unknown>)[k] = answers[k];
    set({ answers: keep });
  };

  const build = () => {
    const plan = generatePlan({ message: '', ...answers } as Answers, hall);
    if ('error' in plan) return setError(plan.error);
    if (scanOn) useScan.getState().remove();
    if (plan.newHall) useEditor.getState().setHall(plan.hall);
    useEditor.getState().applyDesign(plan.items);
    setDone(plan);
  };

  const usual = answers.eventType ? USUAL[answers.eventType] : undefined;
  const question = (id: Id) => {
    switch (id) {
      case 'eventType':
        return <Choices options={EVENTS.map((e) => ({ value: e, label: e }))} onPick={(v) => answer('eventType', v as EventType)} />;
      case 'hall':
        return <SizeQuestion onPick={(v) => answer('hall', v)} />;
      case 'stage':
        return <Choices options={STAGES} usual={usual?.stage} onPick={(v) => answer('stage', v as StageType)} />;
      case 'stageSide':
        return <SideQuestion answers={answers} onPick={(v) => answer('stageSide', v)} />;
      case 'seating':
        return <Choices options={SEATING} usual={usual?.seating} onPick={(v) => answer('seating', v as Seating)} />;
      case 'guests':
        return <GuestsQuestion answers={answers} onPick={(v) => answer('guests', v)} />;
      case 'theme':
        return (
          <div className="chips">
            {(Object.keys(THEMES) as ThemeName[]).map((name) => (
              <button key={name} className={name === usual?.theme ? 'usual' : ''} onClick={() => answer('theme', name)}>
                <span className="dots">
                  {[THEMES[name].p, THEMES[name].s, THEMES[name].a].map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {name}
              </button>
            ))}
          </div>
        );
      case 'message':
        return <MessageQuestion event={answers.eventType!} onPick={(v) => answer('message', v)} />;
      default:
        return <Multi key={id} options={MULTI[id]} start={usual?.[id] ?? []} onDone={(v) => answer(id, v)} />;
    }
  };

  const asked = ORDER.filter((id) => needed(id, answers, hall) && answers[id] !== undefined);

  return (
    <div className="planner" role="dialog" aria-label="Event decor planner">
      <header>
        <strong>Event decor planner</strong>
        <span className="spacer" />
        {asked.length > 0 && <button onClick={() => redo('eventType')}>Start again</button>}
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
            <button className="next" onClick={() => set({ open: false })}>Edit the design</button>{' '}
            <button onClick={() => setReady(null)}>Try another theme</button>
          </div>
        ) : video ? (
          <>
            <Review file={video} onBuild={(brief) => buildFromVideo(video, brief)} onCancel={() => setVideo(null)} />
            {error && <p className="error">{error}</p>}
          </>
        ) : (
        <>
        {asked.length === 0 && (
          <div className="turn">
            <p className="ask">Start from a ready theme{hall ? ` in ${hall.name ?? 'this hall'}` : ''}:</p>
            <div className="chips">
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
            <label className="from-video">
              From a video…
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void openVideoFile(f);
                  e.target.value = '';
                }}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <p className="muted">Or answer the questions to make your own.</p>
          </div>
        )}
        {asked.map((id) => (
          <div key={id} className="turn">
            <p className="ask">{QUESTION[id]}</p>
            <button className="said" title="Change this answer" onClick={() => redo(id)}>
              {said(id, answers)}
            </button>
          </div>
        ))}
        {next ? (
          <div className="turn">
            <p className="ask">{QUESTION[next]}</p>
            {question(next)}
          </div>
        ) : done ? (
          <div className="turn">
            <p className="ask">
              Done. I placed {done.items.length} items{done.seats > 0 ? ` with ${answers.seating === 'standing' ? 'standing tables for' : 'seats for'} ${done.seats}` : ''}. Estimate {money(estimate(done))} (before GST).
            </p>
            {done.notes.map((n) => (
              <p key={n} className="warn">{n}</p>
            ))}
            <p className="muted">Close this and click anything to move or restyle it. Undo brings back what was there before.</p>
            <button className="next" onClick={() => set({ open: false })}>Edit the design</button>
          </div>
        ) : (
          <div className="turn">
            <p className="ask">I have what I need. Shall I build it?</p>
            {itemCount > 0 && <p className="warn">This replaces the {itemCount} items now in the design.{answers.hall !== 'current' && ' The hall changes too, so save first if you want to keep it.'}</p>}
            {scanOn && <p className="warn">The loaded scan will be removed from view.</p>}
            <button className="next" onClick={build}>Generate design</button>
            {error && <p className="error">{error}</p>}
          </div>
        )}
        </>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}
