import { useState, type FormEvent } from 'react';
import { useEditor } from '../scene/store';
import { changePassword, deleteProject, openProject, saveAsNew, saveCurrent, signIn, signOut, useAccount, type Project } from './store';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function SignIn() {
  const { server, busy } = useAccount();
  const [making, setMaking] = useState(false);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void signIn(making ? '/signup' : '/login', fields);
  };

  return (
    <form onSubmit={submit}>
      <p className="muted">Sign in to save designs and open them on any computer.</p>
      {making && (
        <label>
          Company name
          <input name="company" type="text" required maxLength={80} autoComplete="organization" />
        </label>
      )}
      <label>
        Email
        <input name="email" type="email" required maxLength={200} autoComplete="username" />
      </label>
      <label>
        Password {making && <small>at least 10 characters</small>}
        <input name="password" type="password" required minLength={making ? 10 : 1} maxLength={200} autoComplete={making ? 'new-password' : 'current-password'} />
      </label>
      {making && server?.codeNeeded && (
        <label>
          Invite code
          <input name="code" type="text" required />
        </label>
      )}
      {making && (
        <label className="check">
          <input type="checkbox" required />
          <span>
            I accept the <a href="/terms.html" target="_blank">terms of use</a> and have read the <a href="/privacy.html" target="_blank">privacy policy</a>.
          </span>
        </label>
      )}
      <button className="main" disabled={busy}>{making ? 'Create account' : 'Sign in'}</button>
      {server?.signup && (
        <button type="button" className="link" onClick={() => (setMaking(!making), useAccount.setState({ error: '' }))}>
          {making ? 'I already have an account' : 'Create a company account'}
        </button>
      )}
    </form>
  );
}

function SaveNew() {
  const busy = useAccount((s) => s.busy);
  const hallName = useEditor((s) => s.hall?.name ?? '');
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void saveAsNew(String(form.get('name')), String(form.get('client')));
  };
  return (
    <form onSubmit={submit}>
      <label>
        Project name
        <input name="name" type="text" required maxLength={120} defaultValue={hallName} />
      </label>
      <label>
        Customer name <small>optional</small>
        <input name="client" type="text" maxLength={120} />
      </label>
      <button className="main" disabled={busy}>Save as a new project</button>
    </form>
  );
}

function Password() {
  const busy = useAccount((s) => s.busy);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    const form = new FormData(el);
    void changePassword(String(form.get('current')), String(form.get('next'))).then(() => el.reset());
  };
  return (
    <details className="fold">
      <summary>Change password</summary>
      <form onSubmit={submit}>
        <label>
          Current password
          <input name="current" type="password" required maxLength={200} autoComplete="current-password" />
        </label>
        <label>
          New password <small>at least 10 characters</small>
          <input name="next" type="password" required minLength={10} maxLength={200} autoComplete="new-password" />
        </label>
        <button disabled={busy}>Change password</button>
      </form>
    </details>
  );
}

function List() {
  const { user, projects, current, busy } = useAccount();

  const open = (p: Project) => {
    const { items, hall } = useEditor.getState();
    if ((items.length || hall) && !confirm(`Open "${p.name}"? It replaces what is on screen, so save that first if you want to keep it.`)) return;
    void openProject(p.id);
  };

  return (
    <>
      <div className="who">
        <span>
          <strong>{user!.company}</strong>
          <small>{user!.email}</small>
        </span>
        <button onClick={() => void signOut()} disabled={busy}>Sign out</button>
      </div>

      <h3>What is on screen</h3>
      {current && (
        <button className="main" onClick={() => void saveCurrent()} disabled={busy}>Save changes to "{current.name}"</button>
      )}
      <SaveNew key={current?.id ?? 'new'} />

      <h3>Saved projects</h3>
      {projects.length === 0 && <p className="muted">Nothing saved yet.</p>}
      <ul>
        {projects.map((p) => (
          <li key={p.id} className={p.id === current?.id ? 'on' : ''}>
            <span>
              <strong>{p.name}</strong>
              <small>{[p.clientName, when(p.updatedAt)].filter(Boolean).join(' · ')}</small>
            </span>
            <button onClick={() => open(p)} disabled={busy}>Open</button>
            <button className="danger" disabled={busy} onClick={() => confirm(`Delete "${p.name}" for good? This cannot be undone.`) && void deleteProject(p.id)}>Delete</button>
          </li>
        ))}
      </ul>
      <Password />
    </>
  );
}

export function Projects() {
  const { open, server, user, error, note, busy } = useAccount();
  if (!open) return null;
  return (
    <div className="planner projects" role="dialog" aria-label="My projects">
      <header>
        <strong>My projects</strong>
        <span className="spacer" />
        <button onClick={() => useAccount.setState({ open: false })} aria-label="Close">✕</button>
      </header>
      <div className="talk">
        {error && <p className="error" role="alert">{error}</p>}
        {note && <p className="muted" role="status">{note}</p>}
        {!server ? busy && <p className="muted">Connecting…</p> : user ? <List /> : <SignIn />}
      </div>
    </div>
  );
}
