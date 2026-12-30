import { useEffect, useRef, useState } from 'react';
import { usePlanner } from '../planner/Planner';
import { isPreview, useEditor } from '../scene/store';
import { fixDesign } from './check';
import { seatCount } from './designTools';
import { converse, type Ask, type Message } from './converse';

// "Ask for changes": the person types what they want different, and the design changes.

interface Line {
  who: 'you' | 'designer';
  text: string;
  /** what was really changed, so the words can be checked against it */
  done?: string[];
  /** what the change left wrong */
  problems?: string[];
}

const ask: Ask = async (messages) => {
  let res: Response;
  try {
    res = await fetch('/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages }) });
  } catch {
    throw new Error('The server cannot be reached.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? 'The server cannot be reached.');
  return data;
};

export function AgentChat() {
  const hall = useEditor((s) => s.hall);
  const previewing = useEditor((s) => isPreview(s.viewMode));
  const planning = usePlanner((s) => s.open);
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const history = useRef<Message[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => void end.current?.scrollIntoView({ block: 'nearest' }), [lines, busy, open]);
  // another hall is another conversation
  useEffect(() => {
    history.current = [];
    setLines([]);
  }, [hall?.name]);

  if (!hall || previewing || planning) return null;
  if (!open)
    return (
      <button className="agent-open" onClick={() => setOpen(true)}>
        💬 Ask for changes
      </button>
    );

  const send = async () => {
    const said = text.trim();
    if (!said || busy) return;
    setText('');
    setBusy(true);
    setLines((l) => [...l, { who: 'you', text: said }]);
    try {
      const before = useEditor.getState().items;
      const turn = await converse(ask, hall, before, history.current, said);
      // something was moved by hand while the model was thinking: that is not written over
      if (useEditor.getState().items !== before) throw new Error('The design was changed while I was working, so I left it alone. Ask again.');
      if (turn.changed) useEditor.getState().replaceItems(turn.items);
      const reply = turn.reply || [...turn.changes, ...turn.failed].join(' ') || 'I did not understand that. Please say it another way.';
      setLines((l) => [...l, { who: 'designer', text: reply, done: turn.changes.length ? turn.changes : ['Nothing was changed.'], problems: turn.problems }]);
      history.current = [...history.current, { role: 'user' as const, content: said }, { role: 'assistant' as const, content: reply }].slice(-8);
    } catch (e) {
      setLines((l) => [...l, { who: 'designer', text: (e as Error).message }]);
    } finally {
      setBusy(false);
    }
  };

  const fix = () => {
    const now = useEditor.getState().items;
    const result = fixDesign(hall, now, seatCount(now));
    if (result.changed) useEditor.getState().replaceItems(result.items);
    const text = [result.fixed.length ? `Fixed: ${result.fixed.join(' ')}` : 'I could not move anything to a better place.', result.left.length ? `Please look at these yourself: ${result.left.map((p) => p.text).join(' ')}` : ''].join(' ');
    setLines((l) => [...l.map((line) => ({ ...line, problems: undefined })), { who: 'designer', text }]);
  };

  return (
    <div className="change-chat" role="dialog" aria-label="Ask for changes">
      <header>
        <strong>Ask for changes</strong>
        <button onClick={() => setOpen(false)} aria-label="Close the chat">
          ✕
        </button>
      </header>
      <div className="said" aria-live="polite">
        {!lines.length && <p>Tell me what to change, for example “add 20 more chairs”, “move the stage to the left” or “make it pink and white”. Undo takes back a change.</p>}
        {lines.map((line, i) => (
          <div key={i}>
            <p className={line.who === 'you' ? 'you' : ''}>{line.text}</p>
            {line.done && <p className="done">{line.done.join(' ')}</p>}
            {!!line.problems?.length && (
              <>
                <p className="warn">{line.problems.join(' ')}</p>
                <button onClick={fix} disabled={busy}>
                  Fix this
                </button>
              </>
            )}
          </div>
        ))}
        {busy && <p className="done">Working on it… the first answer can take a minute.</p>}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input type="text" value={text} maxLength={500} aria-label="What to change" placeholder="What should I change?" onChange={(e) => setText(e.target.value)} />
        <button disabled={busy || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
