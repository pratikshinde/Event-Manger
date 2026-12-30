import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { opposite } from '../venue/compass';
import type { DesignBrief } from './brief';
import { answersFrom, scriptOf, type Language } from '../agent/requirements';
import { LANGUAGES, worded } from '../agent/wording';
import { USUAL } from './generate';
import { answerFrom, nextQuestion, questionsFor, type Answered, type Question } from './questions';

// The agent asks for the design one question at a time, by tap or by typing. A typed sentence may answer several at once,
// in English, Hindi or Kannada: the model on this computer reads it. A video filmed without speaking gets every question;
// one with spoken directions gets only what was not said. It can also plan a design with no video at all.

interface ChatState {
  /** 'silent': ask everything. 'spoken': ask what was not heard. 'new': no video */
  mode: 'silent' | 'spoken' | 'new' | null;
  answers: Answered;
  language: Language;
}
const KEY = 'venue3d.chat';
const read = (): ChatState => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)!) ?? { mode: null, answers: {}, language: 'en' };
  } catch {
    return { mode: null, answers: {}, language: 'en' };
  }
};
export const useChat = create<ChatState>(read);
useChat.subscribe((s) => sessionStorage.setItem(KEY, JSON.stringify(s)));
export const startChat = (mode: ChatState['mode']) => useChat.setState({ mode, answers: {} });

/** the answers as a design brief; the venue's name is kept apart */
export const briefOf = ({ venue: _, side: __, area: ___, ...brief }: Answered): Partial<DesignBrief> => brief;

const plain = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** a reply that needs no model: exactly one of the choices, a bare number, or the words for the welcome board */
const simple = (q: Question, typed: string) => q.id === 'message' || /^\d+$/.test(typed.trim()) || q.options.some((o) => [o.label, o.value, ...(o.also ?? [])].some((w) => plain(w) === plain(typed)));

async function readByModel(text: string, asked: string) {
  const res = await fetch('/api/agent/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, asked }) });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The model could not be reached.');
  return data.said as Record<string, unknown>;
}

function Reply({ q, said, onAnswer }: { q: Question; said: Answered; onAnswer: (patch: Answered) => void }) {
  const [on, setOn] = useState<string[]>(q.usual);
  const [typed, setTyped] = useState('');
  const [lost, setLost] = useState('');
  const [reading, setReading] = useState(false);
  const send = async () => {
    const script = scriptOf(typed);
    if (script) useChat.setState({ language: script });
    let trouble = '';
    if (!simple(q, typed)) {
      setReading(true);
      try {
        const read = await readByModel(typed, q.id);
        if (read.language === 'hi' || read.language === 'kn' || read.language === 'en') useChat.setState({ language: script ?? read.language });
        const patch = answersFrom(read, q, said);
        if (Object.keys(patch).length) return onAnswer(patch);
      } catch (e) {
        trouble = (e as Error).message;
      } finally {
        setReading(false);
      }
    }
    const patch = answerFrom(q, typed, said);
    if (patch) return onAnswer(patch);
    setLost(`${trouble ? `${trouble} ` : 'I did not understand that. '}Please tap one of the choices.`);
  };
  return (
    <>
      <div className="chips">
        {q.options.map((o) => {
          const picked = q.many && on.includes(o.value);
          return (
            <button
              key={o.value}
              aria-pressed={q.many ? picked : undefined}
              className={picked ? 'on' : ''}
              onClick={() => (q.many ? setOn(picked ? on.filter((v) => v !== o.value) : [...on, o.value]) : onAnswer(q.answer([o.value], said)))}
            >
              {picked ? '✓ ' : ''}
              {o.label}
              {!q.many && q.usual.includes(o.value) && <small> usual</small>}
            </button>
          );
        })}
      </div>
      {q.many && (
        <button className="next" onClick={() => onAnswer(q.answer(q.options.map((o) => o.value).filter((v) => on.includes(v)), said))}>
          {on.length ? 'Next' : 'None, next'}
        </button>
      )}
      <form
        className="say"
        onSubmit={(e) => {
          e.preventDefault();
          if (!reading) void send();
        }}
      >
        <input type="text" maxLength={200} value={typed} aria-label="Type your answer" placeholder={q.hint ?? 'Or say it in your own words'} onChange={(e) => (setTyped(e.target.value), setLost(''))} />
        <button disabled={!typed.trim() || reading}>Send</button>
      </form>
      {reading && <p className="muted">Reading that… the first time can take a minute.</p>}
      {lost && <p className="warn">{lost}</p>}
    </>
  );
}

/** every question still open gets the usual choice */
function usualForRest(said: Partial<DesignBrief>, answers: Answered) {
  let out = answers;
  for (let i = 0; i < 30; i++) {
    const q = nextQuestion(out, said);
    if (!q) break;
    const all = { ...said, ...out } as Answered;
    const value = q.usual.length || q.many ? q.usual : q.id === 'guests' ? ['100'] : q.id === 'area' ? ['unsure'] : q.id === 'event' ? ['Wedding'] : q.id === 'venue' ? ['Function hall'] : q.id === 'side' ? ['north'] : q.id === 'message' ? [`Welcome`] : [q.options[0].value];
    out = { ...out, ...q.answer(value, all) };
    if (q.id === 'event') out = { ...out, event: out.event ?? (Object.keys(USUAL)[0] as Answered['event']) };
  }
  return out;
}

/** The conversation so far and the next question. `said` is what the video already told. */
export function Chat({ said }: { said: Partial<DesignBrief> }) {
  const { answers, mode, language } = useChat();
  const noVideo = mode === 'new';
  const all = { ...said, ...answers } as Answered;
  const asked = questionsFor(all).filter((q) => q.id in answers || !q.known(said));
  const next = nextQuestion(answers, said);
  const now = next && noVideo && next.id === 'area' ? { ...next, options: [{ value: 'unsure', label: 'Use the hall on screen' }] } : next;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); // returns a value in some browsers: not a cleanup
  }, [now?.id]);
  const done = asked.slice(0, now ? asked.findIndex((q) => q.id === now.id) : asked.length);

  /** tapping an earlier answer asks that question again */
  const redo = (q: Question) => {
    const rest = { ...answers };
    delete rest[q.id];
    if (q.id === 'stage') delete rest.side; // the side is kept in the stage's answer
    useChat.setState({ answers: rest });
  };

  return (
    <div className="turn chat">
      <div className="chips">
        {LANGUAGES.map(([value, label]) => (
          <button key={value} className={language === value ? 'on' : ''} aria-pressed={language === value} onClick={() => useChat.setState({ language: value })}>
            {label}
          </button>
        ))}
      </div>
      {Object.keys(said).length > 0 && <p className="bubble agent">From your video I understood: {summary(said)}. I will ask only the rest.</p>}
      {done.map((q) => (
        <div key={q.id} className="exchange">
          <p className="bubble agent">{worded(q.id, q.text, language, noVideo)}</p>
          <button className="bubble me" title="Change this answer" onClick={() => redo(q)}>
            {q.shown(answers)}
          </button>
        </div>
      ))}
      {now ? (
        <>
          <p className="bubble agent" aria-live="polite">{worded(now.id, now.text, language, noVideo)}</p>
          <Reply key={now.id} q={now} said={all} onAnswer={(patch) => useChat.setState({ answers: { ...answers, ...patch } })} />
          <button onClick={() => useChat.setState({ answers: usualForRest(said, answers) })}>Use the usual for the rest</button>
        </>
      ) : (
        <p className="bubble agent" aria-live="polite">{worded('done', 'That is everything I need. Tap an answer above to change it.', language)}</p>
      )}
      <div ref={end} />
    </div>
  );
}

function summary(b: Partial<DesignBrief>) {
  return [
    b.event,
    b.guests && `${b.guests} guests`,
    b.stage?.wall && `stage on the ${b.stage.wall} side`,
    !b.stage?.wall && b.stage?.facing && `stage on the ${opposite(b.stage.facing)} side`,
    b.theme,
    b.balloons?.length && `${b.balloons.join(', ').toLowerCase()} balloons`,
  ]
    .filter(Boolean)
    .join(', ');
}
