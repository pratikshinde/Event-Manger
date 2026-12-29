import { create } from 'zustand';
import { parseEventFile, type EventFile } from './eventFile';
import { dropPhotoScan, trackPhotoScan } from './photoScan';

// A video chosen in the app: sent to the server, processed there, and handed back as the requirements to review.
// Kept outside the planner window, so closing it does not lose the work.

interface State {
  stage: 'idle' | 'uploading' | 'working' | 'ready';
  percent: number;
  step: string;
  seconds: number;
  error: string;
  result: EventFile | null;
}

const IDLE: State = { stage: 'idle', percent: 0, step: '', seconds: 0, error: '', result: null };
const KEY = 'venue3d.videoJob';

export const useVideoJob = create<State>(() => IDLE);

let sending: XMLHttpRequest | null = null;
let job: { id: string; name: string } | null = null;

const forget = () => {
  job = null;
  sessionStorage.removeItem(KEY);
};
const fail = (error: string) => {
  forget();
  useVideoJob.setState({ ...IDLE, error });
};

/** a result read from the server or from a file made by the script */
export function useResult(data: unknown, name?: string) {
  const read = parseEventFile(name && data && typeof data === 'object' ? { ...data, name } : data);
  if ('error' in read) return fail(read.error);
  // a result from the server stays remembered until it is built or dismissed, so reloading the page brings it back
  if (name) job = null;
  else forget();
  useVideoJob.setState({ ...IDLE, stage: 'ready', result: read });
}

async function watch(id: string) {
  let missed = 0;
  while (job?.id === id) {
    const res = await fetch(`/api/video/${id}`).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (job?.id !== id) return;
    if (res?.status === 404 || res?.status === 401) return fail('The server no longer has this video. Upload it again.');
    if (!res?.ok || !body) {
      if (++missed > 15) return fail('The server stopped answering. Check that it is running, then upload again.');
    } else {
      missed = 0;
      // with a photo scan the design is ready long before the scan, which is followed on its own
      if (body.scan && body.result) trackPhotoScan(id);
      if (body.state === 'done' || (body.state === 'working' && body.result)) return useResult(body.result, job.name);
      if (body.state !== 'working') return fail(body.error ?? 'The video was not processed.');
      useVideoJob.setState({ stage: 'working', step: body.step, seconds: body.seconds });
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

export function uploadVideo(file: File, { rotate, phone, silent, photo }: { rotate: string; phone: string; silent: boolean; photo: boolean }) {
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 60);
  dropPhotoScan();
  useVideoJob.setState({ ...IDLE, stage: 'uploading' });
  const xhr = new XMLHttpRequest();
  sending = xhr;
  xhr.open('POST', `/api/video?${new URLSearchParams({ filename: file.name, rotate, phone, silent: silent ? '1' : '', photo: photo ? '1' : '' })}`);
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');
  xhr.upload.onprogress = (e) => e.lengthComputable && useVideoJob.setState({ percent: Math.round((e.loaded / e.total) * 100) });
  xhr.onerror = () => fail('The video could not be sent. Check that the server is running.');
  xhr.onload = () => {
    sending = null;
    let body: { id?: string; error?: string } = {};
    try {
      body = JSON.parse(xhr.responseText);
    } catch {
      /* not from our server */
    }
    if (xhr.status !== 200 || !body.id) return fail(body.error ?? 'The video could not be sent. Check that the server is running.');
    job = { id: body.id, name };
    sessionStorage.setItem(KEY, JSON.stringify(job));
    useVideoJob.setState({ stage: 'working', percent: 100 });
    void watch(body.id);
  };
  xhr.send(file);
}

export function cancelVideo() {
  sending?.abort();
  sending = null;
  if (job) void fetch(`/api/video/${job.id}`, { method: 'DELETE' }).catch(() => null);
  forget();
  useVideoJob.setState(IDLE);
}

// the page was reloaded while a video was being processed: pick it up again
if (typeof sessionStorage !== 'undefined') {
  const saved = sessionStorage.getItem(KEY);
  if (saved) {
    job = JSON.parse(saved);
    useVideoJob.setState({ stage: 'working' });
    void watch(job!.id);
  }
}
