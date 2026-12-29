// A video uploaded from the website is run through pipeline/video_to_event.ps1 on this computer. One at a time: the
// speech models and the room measurement need the graphics card. The video is deleted when the run ends.

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, truncateSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

export const MAX_VIDEO = 2 * 1024 ** 3;
const MIN_FREE = 3 * 1024 ** 3;
// one piece of a video sent in pieces: hosts in front of the server limit the size of a request (Cloudflare: 100 MB)
const MAX_PIECE = 50 * 1024 ** 2;
const STALE_PART = 24 * 3600_000;
const KINDS = ['.mp4', '.mov', '.mkv', '.webm', '.avi', '.3gp'];

export class VideoError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Starts the pipeline. Returns { done: Promise<exit code>, stop() }. */
function powershell(script) {
  return ({ video, name, rotate, phone, textFile, silent, photo, log }) => {
    const args = ['-NoProfile', '-NonInteractive', '-File', script, '-Video', video, '-Name', name];
    if (rotate) args.push('-Rotate', rotate);
    if (phone) args.push('-Phone', phone);
    if (textFile) args.push('-TextFile', textFile);
    if (silent) args.push('-Silent');
    if (photo) args.push('-Photo3D');
    const out = openSync(log, 'w');
    const child = spawn('powershell.exe', args, { stdio: ['ignore', out, out], windowsHide: true });
    closeSync(out);
    return {
      done: new Promise((resolve) => {
        child.on('error', () => resolve(-1));
        child.on('exit', (code) => resolve(code ?? -1));
      }),
      stop: () => spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }),
    };
  };
}

/**
 * @param script pipeline/video_to_event.ps1
 * @param uploadDir where the video is kept while it is processed
 * @param outDir where the pipeline writes <name>.event.json
 * @param run starts the work; replaced in tests
 */
export function createVideoJobs({ script, uploadDir, outDir, run, minFree = MIN_FREE, maxBytes = MAX_VIDEO, log = () => {} }) {
  const available = !!run || (process.platform === 'win32' && existsSync(script));
  const start = run ?? powershell(script);
  const jobs = new Map(); // id -> job, for this run of the server
  let busy = false;

  const scanFile = (job) => join(outDir, `${job.name}-3d.venue.splat`);
  const readResult = (job) => {
    const result = JSON.parse(readFileSync(join(outDir, `${job.name}.event.json`), 'utf8'));
    // the converter could not follow much of the film: its room size is not to be trusted
    if (readFileSync(job.log, 'utf8').includes('COLMAP placed only')) result.unsure = true;
    return result;
  };

  const view = (job) => {
    let said = '';
    try {
      said = readFileSync(job.log, 'utf8');
    } catch {
      /* nothing written yet */
    }
    // the design can be made as soon as the event file is written; the photo scan goes on for many minutes after it
    if (job.photo && job.state === 'working' && !job.result && said.includes('5. building the photo')) {
      try {
        job.result = readResult(job);
      } catch {
        /* not there yet */
      }
    }
    const scan = !job.photo ? '' : job.state === 'working' ? 'building' : job.state === 'done' && existsSync(scanFile(job)) ? 'ready' : 'failed';
    const words = job.typed ? 'Reading your message' : 'Listening to the video';
    const step = job.state !== 'working' ? '' : said.includes('3. drawing the room') ? 'Drawing your room' : job.silent ? 'Measuring the room' : said.includes('2. waiting for the room') ? 'Finishing the room measurement' : `${words} and measuring the room`;
    return {
      id: job.id,
      state: job.state,
      step,
      seconds: Math.round(((job.ended ?? Date.now()) - job.started) / 1000),
      ...(job.result && { result: job.result }),
      ...(scan && { scan }),
      ...(job.error && { error: job.error }),
    };
  };

  const mine = (id, owner) => {
    const job = jobs.get(id);
    if (!job || job.owner !== owner) throw new VideoError(404, 'That upload was not found.');
    return job;
  };

  /** throws unless a video of this kind and size can be taken now */
  const accept = (filename, size) => {
    if (!available) throw new VideoError(503, 'This server cannot process videos.');
    if (busy) throw new VideoError(409, 'Another video is being processed. Try again in a few minutes.');
    if (!KINDS.includes(extname(String(filename)).toLowerCase())) throw new VideoError(400, `Choose a video file (${KINDS.join(', ')}).`);
    if (size > maxBytes) throw new VideoError(413, 'That video is too large (2 GB at most).');
    mkdirSync(uploadDir, { recursive: true });
    const disk = statfsSync(uploadDir);
    if (disk.bavail * disk.bsize < minFree) throw new VideoError(507, 'The disk is nearly full. Free some space first.');
  };

  return {
    available,

    /**
     * One piece of a video too large to send in one request. Pieces come in order; one may be sent again.
     * Returns { received } until the last piece, then { file } with the whole video, to be handed to add().
     */
    async addPart(req, { owner, filename, upload, offset, total }) {
      if (!/^[a-f0-9]{16}$/.test(upload) || !Number.isSafeInteger(offset) || !Number.isSafeInteger(total) || offset < 0 || total <= offset)
        throw new VideoError(400, 'The upload was not understood.');
      accept(filename, total);
      const mine = `part-${String(owner).replace(/[^A-Za-z0-9-]/g, '')}-`;
      const file = join(uploadDir, mine + upload);
      if (offset === 0) {
        // one unfinished upload per company, and none left lying for more than a day
        for (const other of readdirSync(uploadDir)) {
          if (!other.startsWith('part-')) continue;
          const path = join(uploadDir, other);
          if (other.startsWith(mine) || Date.now() - statSync(path).mtimeMs > STALE_PART) rmSync(path, { force: true });
        }
        writeFileSync(file, '');
      }
      const have = existsSync(file) ? statSync(file).size : -1;
      if (have < offset) throw new VideoError(409, 'Part of the video was lost. Upload it again.');
      if (have > offset) truncateSync(file, offset);
      let size = 0;
      try {
        await pipeline(
          req,
          async function* (source) {
            for await (const part of source) {
              size += part.length;
              if (size > MAX_PIECE || offset + size > total) throw new VideoError(413, 'That piece of the video is too large.');
              yield part;
            }
          },
          createWriteStream(file, { flags: 'a' }),
        );
      } catch (e) {
        if (e instanceof VideoError) throw e;
        throw new VideoError(400, 'The upload was interrupted.');
      }
      return offset + size < total ? { received: offset + size } : { file };
    },

    get busy() {
      return busy;
    },

    /** saves the request body as a video and starts on it */
    async add(req, { owner, filename, rotate = '', phone = '', message = '', silent = false, photo = false, saved = '' }) {
      if (!available) throw new VideoError(503, 'This server cannot process videos.');
      if (busy) throw new VideoError(409, 'Another video is being processed. Try again in a few minutes.');
      const kind = extname(String(filename)).toLowerCase();
      if (!KINDS.includes(kind)) throw new VideoError(400, `Choose a video file (${KINDS.join(', ')}).`);
      if (rotate && !['left', 'right', 'half'].includes(rotate)) throw new VideoError(400, 'Turn must be left, right or half.');
      if (phone && !/^[A-Za-z0-9_-]{1,30}$/.test(phone)) throw new VideoError(400, 'For the phone name use letters, digits, - and _ only.');
      if (message.length > 2000) throw new VideoError(400, 'The message is too long (2000 letters at most).');
      if (!saved && Number(req.headers['content-length']) > maxBytes) throw new VideoError(413, 'That video is too large (2 GB at most).');
      mkdirSync(uploadDir, { recursive: true });
      const disk = statfsSync(uploadDir);
      if (disk.bavail * disk.bsize < minFree) throw new VideoError(507, 'The disk is nearly full. Free some space first.');

      busy = true;
      const id = randomBytes(6).toString('hex');
      const name = `web-${id}`;
      const video = join(uploadDir, name + kind);
      const logFile = join(uploadDir, `${name}.log`);
      try {
        let size = saved ? statSync(saved).size : 0;
        if (saved) renameSync(saved, video);
        else await pipeline(
          req,
          async function* (source) {
            for await (const part of source) {
              size += part.length;
              if (size > maxBytes) throw new VideoError(413, 'That video is too large (2 GB at most).');
              yield part;
            }
          },
          createWriteStream(video),
        );
        if (!size) throw new VideoError(400, 'The video is empty.');
      } catch (e) {
        rmSync(video, { force: true });
        busy = false;
        if (e instanceof VideoError) throw e;
        throw new VideoError(400, 'The upload was interrupted.');
      }

      const job = { id, owner, state: 'working', typed: !!message, silent, photo, name, started: Date.now(), log: logFile };
      jobs.set(id, job);
      const textFile = message ? join(uploadDir, `${name}.txt`) : '';
      if (textFile) writeFileSync(textFile, message, 'utf8');
      const work = start({ video, name, rotate, phone, textFile, silent, photo, log: logFile });
      job.stop = work.stop;
      log('video-started', { job: id });
      void work.done.then((code) => {
        job.ended = Date.now();
        busy = false;
        rmSync(video, { force: true });
        if (textFile) rmSync(textFile, { force: true });
        if (job.state === 'cancelled') return;
        try {
          // once the requirements and size are written, a failure of the photo scan after them does not lose them
          if (code !== 0 && !job.result) throw new Error(`exit ${code}`);
          job.result ??= readResult(job);
          if (job.photo && !existsSync(scanFile(job))) log('video-scan-failed', { job: id, file: logFile });
          job.state = 'done';
        } catch (e) {
          job.state = 'failed';
          job.error = 'The video could not be processed. Film slowly, with the room well lit, and try again.';
          log('video-failed', { job: id, message: e.message, file: logFile });
        }
      });
      return view(job);
    },

    get: (id, owner) => view(mine(id, owner)),

    /** where the finished photo scan is */
    scan(id, owner) {
      const job = mine(id, owner);
      if (job.state !== 'done' || !job.photo || !existsSync(scanFile(job))) throw new VideoError(404, 'There is no photo scan for this video.');
      return scanFile(job);
    },

    cancel(id, owner) {
      const job = mine(id, owner);
      if (job.state === 'working') {
        job.state = 'cancelled';
        job.stop();
      }
      return {};
    },

    /** on server shutdown */
    stopAll() {
      for (const job of jobs.values()) if (job.state === 'working') job.stop();
    },
  };
}
