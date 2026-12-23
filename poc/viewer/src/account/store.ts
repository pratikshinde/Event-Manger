// Signing in, and the projects saved on the server. Without the server the editor works as before:
// the design is still kept in this browser.

import { create } from 'zustand';
import { useEditor } from '../scene/store';
import { useScan } from '../scan/scanStore';
import type { Prices } from '../pricing/rates';
import { keepPrices, usePricing } from '../pricing/store';
import { usePlanner } from '../planner/Planner';

export interface User {
  email: string;
  company: string;
}
export interface Project {
  id: string;
  name: string;
  clientName: string;
  version: number;
  updatedAt: string;
}

const CURRENT_KEY = 'venue3d-project-v1';

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new Error('The server cannot be reached. Your design is still kept in this browser.');
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/login') useAccount.setState({ user: null, projects: [] });
  if (!res.ok || !data) throw new Error(data?.error ?? 'The server cannot be reached. Your design is still kept in this browser.');
  return data as T;
}

function readCurrent(): Project | null {
  try {
    return JSON.parse(localStorage.getItem(CURRENT_KEY) ?? 'null');
  } catch {
    return null;
  }
}

interface Account {
  open: boolean;
  /** null until the server has answered */
  server: { signup: boolean; codeNeeded: boolean } | null;
  user: User | null;
  projects: Project[];
  /** the saved project that what is on screen came from */
  current: Project | null;
  busy: boolean;
  error: string;
  note: string;
}

export const useAccount = create<Account>(() => ({
  open: false,
  server: null,
  user: null,
  projects: [],
  current: readCurrent(),
  busy: false,
  error: '',
  note: '',
}));

function setCurrent(current: Project | null) {
  useAccount.setState({ current });
  if (current) localStorage.setItem(CURRENT_KEY, JSON.stringify(current));
  else localStorage.removeItem(CURRENT_KEY);
}

/** What is on screen no longer belongs to a saved project (another design was opened over it). */
export const leaveProject = () => setCurrent(null);

/** Runs one action, showing "busy" while it works and its error if it fails. */
async function run(action: () => Promise<string | void>) {
  if (useAccount.getState().busy) return;
  useAccount.setState({ busy: true, error: '', note: '' });
  try {
    useAccount.setState({ note: (await action()) ?? '' });
  } catch (e) {
    useAccount.setState({ error: e instanceof Error ? e.message : String(e) });
  }
  useAccount.setState({ busy: false });
}

/** The company's price list, when it has saved one. A copy left by another account is dropped. */
async function loadPrices(email: string) {
  const { prices } = await call<{ prices: Prices | null }>('GET', '/prices');
  const owner = usePricing.getState().saved?.owner;
  if (prices) keepPrices(email, prices);
  else if (owner && owner !== email) keepPrices(email, null);
}

export const savePrices = (prices: Prices) =>
  run(async () => {
    const { user } = useAccount.getState();
    if (!user) {
      keepPrices('', prices);
      return 'Price list saved in this browser.';
    }
    await call('PUT', '/prices', { prices });
    keepPrices(user.email, prices);
    return 'Price list saved.';
  });

/** At start-up: still signed in from last time? Silent when there is no server. */
export async function restoreSession() {
  try {
    const r = await call<{ user: User | null }>('GET', '/me');
    useAccount.setState({ user: r.user });
    if (r.user) await loadPrices(r.user.email);
  } catch {
    /* no server: the editor works on its own */
  }
}

async function refresh() {
  const { projects } = await call<{ projects: Project[] }>('GET', '/projects');
  useAccount.setState({ projects });
}

/** The side panels share one place on the screen: opening one closes the others. */
export const openPriceList = () => {
  usePlanner.getState().set({ open: false });
  useAccount.setState({ open: false, error: '', note: '' });
  usePricing.setState({ view: 'list' });
};

export const showProjects = () => {
  usePlanner.getState().set({ open: false });
  usePricing.setState({ view: null });
  useAccount.setState({ open: true });
  void run(async () => {
    const r = await call<{ user: User | null; signup: boolean; codeNeeded: boolean }>('GET', '/me');
    useAccount.setState({ server: { signup: r.signup, codeNeeded: r.codeNeeded }, user: r.user });
    if (r.user) {
      await loadPrices(r.user.email);
      await refresh();
    }
  });
};

export const signIn = (path: '/login' | '/signup', fields: Record<string, string>) =>
  run(async () => {
    const { user } = await call<{ user: User }>('POST', path, fields);
    useAccount.setState({ user });
    await loadPrices(user.email);
    await refresh();
  });

export const signOut = () =>
  run(async () => {
    await call('POST', '/logout', {});
    useAccount.setState({ user: null, projects: [] });
    setCurrent(null);
    if (usePricing.getState().saved?.owner) keepPrices('', null); // the next person here must not see this company's rates
  });

export const changePassword = (current: string, next: string) =>
  run(async () => {
    await call('POST', '/password', { current, next });
    return 'Password changed. You are signed out everywhere else.';
  });

export const saveAsNew = (name: string, clientName: string) =>
  run(async () => {
    const { project } = await call<{ project: Project }>('POST', '/projects', { name, clientName, doc: useEditor.getState().toDoc() });
    setCurrent(project);
    await refresh();
    return `Saved as "${project.name}".`;
  });

export const saveCurrent = () =>
  run(async () => {
    const { current } = useAccount.getState();
    if (!current) return;
    const { project } = await call<{ project: Project }>('PUT', `/projects/${current.id}`, { version: current.version, doc: useEditor.getState().toDoc() });
    setCurrent(project);
    await refresh();
    return `Saved "${project.name}".`;
  });

export const openProject = (id: string) =>
  run(async () => {
    const { project, doc } = await call<{ project: Project; doc: unknown }>('GET', `/projects/${id}`);
    useScan.getState().remove(); // a scan belongs to what was on screen before
    const dropped = useEditor.getState().load(doc);
    setCurrent(project);
    useAccount.setState({ open: false });
    if (dropped) alert(`${dropped} item(s) used an unknown decor type and were skipped.`);
  });

export const deleteProject = (id: string) =>
  run(async () => {
    await call('DELETE', `/projects/${id}`);
    if (useAccount.getState().current?.id === id) setCurrent(null);
    await refresh();
  });
