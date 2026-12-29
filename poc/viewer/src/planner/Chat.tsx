import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { opposite } from '../venue/compass';
import type { DesignBrief } from './brief';
import { answerFrom, nextQuestion, questionsFor, type Answered, type Question } from './questions';

// The agent asks for the design one question at a time, by tap or by typing. A video filmed without speaking gets every
// question; one with spoken directions gets only what was not said. It runs while the video is still being processed.

interface ChatState {
  /** 'silent': ask everything. 'spoken': ask what was not heard */
  mode: 'silent' | 'spoken' | null;
  answers: Answered;
}
const KEY = 'venue3d.chat';
const read = (): ChatState => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY)!) ?? { mode: null, answers: {} };
  } catch {
    return { mode: null, answers: {} };
  }
};
export const useChat = create<ChatState>(read);
useChat.subscribe((s) => sessionStorage.setItem(KEY, JSON.stringify(s)));
export const startChat = (mode: ChatState['mode']) => useChat.setState({ mode, answers: {} });

/** the answers as a design brief; the venue's name is kept apart */
export const briefOf = ({ venue: _, side: __, area: ___, ...brief }: Answered): Partial<DesignBrief> => brief;

function Reply({ q, said, onAnswer }: { q: Question; said: Partial<DesignBrief>; onAnswer: (patch: Answered) => void }) {
  const [on, setOn] = useState<string[]>(q.usual);
  const [typed, setTyped] = useState('');
  const [lost, setLost] = useState(false);
  const send = () => {
    const patch = answerFrom(q, typed, said);
    if (!patch) return setLost(true);
    onAnswer(patch);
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
          send();
        }}
      >
        <input type="text" maxLength={200} value={typed} aria-label="Type your answer" placeholder={q.hint ?? 'Or type your answer'} onChange={(e) => (setTyped(e.target.value), setLost(false))} />
        <button disabled={!typed.trim()}>Send</button>
      </form>
      {lost && <p className="warn">I did not understand that. Please tap one of the choices, or use their words.</p>}
    </>
  );
}

/** The conversation so far and the next question. `said` is what the video already told. */
export function Chat({ said }: { said: Partial<DesignBrief> }) {
  const { answers } = useChat();
  const all = { ...said, ...answers } as Answered;
  const asked = questionsFor(all).filter((q) => q.id in answers || !q.known(said));
  const now = nextQuestion(answers, said);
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
      {Object.keys(said).length > 0 && <p className="bubble agent">From your video I understood: {summary(said)}. I will ask only the rest.</p>}
      {done.map((q) => (
        <div key={q.id} className="exchange">
          <p className="bubble agent">{q.text}</p>
          <button className="bubble me" title="Change this answer" onClick={() => redo(q)}>
            {q.shown(answers)}
          </button>
        </div>
      ))}
      {now ? (
        <>
          <p className="bubble agent" aria-live="polite">{now.text}</p>
          <Reply key={now.id} q={now} said={all} onAnswer={(patch) => useChat.setState({ answers: { ...answers, ...patch } })} />
        </>
      ) : (
        <p className="bubble agent" aria-live="polite">That is everything I need. Tap an answer above to change it.</p>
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
