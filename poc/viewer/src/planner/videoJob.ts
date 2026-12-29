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
let uploads = 0; // counts uploads started or cancelled, so that an old one stops sending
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

// hosts in front of the server limit the size of one request (Cloudflare: 100 MB), so a large video goes in pieces
const PIECE = 10 * 1024 * 1024;
// a request on which nothing has moved for this long is stuck (a phone that slept, a lost signal): give it up and resend
const STALLED = 90_000;
const NOT_SENT = 'The video could not be sent. Check your internet connection and that the server is running.';

/** one request; null when it could not be sent at all */
function send(url: string, body: Blob, done: number, total: number): Promise<{ status: number; body: { id?: string; received?: number; error?: string } } | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    sending = xhr;
    let timer: ReturnType<typeof setTimeout>;
    const moving = () => {
      clearTimeout(timer);
      timer = setTimeout(() => xhr.abort(), STALLED);
    };
    xhr.onloadend = () => clearTimeout(timer);
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      moving();
      useVideoJob.setState({ percent: Math.round(((done + e.loaded) / total) * 100) });
    };
    xhr.upload.onload = moving;
    xhr.onerror = () => resolve(null);
    xhr.onabort = () => resolve(null);
    xhr.onload = () => {
      let answer = {};
      try {
        answer = JSON.parse(xhr.responseText);
      } catch {
        /* not from our server */
      }
      resolve({ status: xhr.status, body: answer });
    };
    moving();
    xhr.send(body);
  });
}

export async function uploadVideo(file: File, { rotate, phone, silent, photo }: { rotate: string; phone: string; silent: boolean; photo: boolean }) {
  const name = file.name.replace(/\.[^.]+$/, '').slice(0, 60);
  dropPhotoScan();
  useVideoJob.setState({ ...IDLE, stage: 'uploading' });
  const mine = ++uploads;
  const query = new URLSearchParams({ filename: file.name, rotate, phone, silent: silent ? '1' : '', photo: photo ? '1' : '' });
  if (file.size > PIECE) {
    query.set('upload', Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join(''));
    query.set('total', String(file.size));
  }
  for (let offset = 0; ; offset += PIECE) {
    if (file.size > PIECE) query.set('offset', String(offset));
    const piece = file.size > PIECE ? file.slice(offset, offset + PIECE) : file;
    let answer = await send(`/api/video?${query}`, piece, offset, file.size);
    // a dropped connection loses one piece, not the whole video: try that piece again
    for (let again = 1; again <= 5 && file.size > PIECE && mine === uploads && (!answer || answer.status >= 500); again++) {
      await new Promise((r) => setTimeout(r, again * 2000));
      if (mine === uploads) answer = await send(`/api/video?${query}`, piece, offset, file.size);
    }
    if (mine !== uploads) return; // cancelled, or another video was chosen
    if (answer?.status === 200 && answer.body.received !== undefined) continue;
    sending = null;
    if (answer?.status !== 200 || !answer.body.id) return fail(answer?.body.error ?? NOT_SENT);
    job = { id: answer.body.id, name };
    sessionStorage.setItem(KEY, JSON.stringify(job));
    useVideoJob.setState({ stage: 'working', percent: 100 });
    return void watch(job.id);
  }
}

export function cancelVideo() {
  uploads++;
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
