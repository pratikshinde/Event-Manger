import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { openDb } from '../src/db.mjs';
import { createVideoJobs } from '../src/video.mjs';

const dir = mkdtempSync(join(tmpdir(), 'venue3d-video-'));
const uploadDir = join(dir, 'uploads');
let finish; // ends the pretend pipeline with an exit code
let lastTyped; // the typed words the pipeline was given
let lastPhoto; // writes what a run with a photo scan writes half way
const video = createVideoJobs({
  uploadDir,
  outDir: dir,
  minFree: 0,
  maxBytes: 1000,
  run: ({ name, textFile, photo, log }) => ({
    photoLog: photo && (lastPhoto = () => {
      writeFileSync(join(dir, `${name}.event.json`), JSON.stringify({ format: 'venue3d-event', name }));
      writeFileSync(log, '5. building the photo-like 3D room');
      return () => writeFileSync(join(dir, `${name}-3d.venue.splat`), 'splats');
    }),
    typed: (lastTyped = textFile ? readFileSync(textFile, 'utf8') : ''),
    done: new Promise((resolve) => {
      writeFileSync(log, 'measuring');
      finish = (code) => {
        if (code === 0) writeFileSync(join(dir, `${name}.event.json`), JSON.stringify({ format: 'venue3d-event', name }));
        resolve(code);
      };
    }),
    stop: () => finish(1),
  }),
});
const servers = [];
let local;
let hosted;

const listen = async (options) => {
  const server = createServer(createApp({ db: openDb(':memory:'), video, ...options }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
};
before(async () => {
  local = await listen({ openLocally: true });
  hosted = await listen({ openLocally: false });
});
after(() => {
  servers.forEach((s) => s.close());
  rmSync(dir, { recursive: true, force: true });
});

const upload = (base, { name = 'hall.mp4', body = 'a video', type = 'application/octet-stream', headers = {} } = {}) =>
  fetch(`${base}/api/video?filename=${encodeURIComponent(name)}`, { method: 'POST', body, headers: { 'Content-Type': type, ...headers } });
const status = async (base, id) => (await fetch(`${base}/api/video/${id}`)).json();
const settle = () => new Promise((r) => setTimeout(r, 20));

test('a video is processed and its result handed back; the video itself is deleted', async () => {
  const res = await upload(local);
  assert.equal(res.status, 200);
  const { id, state } = await res.json();
  assert.equal(state, 'working');
  assert.equal((await upload(local)).status, 409, 'one at a time');
  finish(0);
  await settle();
  const done = await status(local, id);
  assert.equal(done.state, 'done');
  assert.equal(done.result.format, 'venue3d-event');
  assert.equal(readdirSync(uploadDir).filter((f) => f.endsWith('.mp4')).length, 0);
});

test('typed words go to the pipeline and are not left behind', async () => {
  const words = 'Birthday, stage on the north side. ಮದುವೆ';
  const { id } = await (await upload(local, { headers: { 'X-Message': encodeURIComponent(words) } })).json();
  assert.equal(lastTyped, words);
  finish(0);
  await settle();
  assert.equal((await status(local, id)).state, 'done');
  assert.equal(readdirSync(uploadDir).filter((f) => f.endsWith('.txt')).length, 0);
});

test('a failed or cancelled run says so', async () => {
  const failed = await (await upload(local)).json();
  finish(1);
  await settle();
  assert.equal((await status(local, failed.id)).state, 'failed');

  const stopped = await (await upload(local)).json();
  assert.equal((await fetch(`${local}/api/video/${stopped.id}`, { method: 'DELETE' })).status, 200);
  await settle();
  assert.equal((await status(local, stopped.id)).state, 'cancelled');
});

test('the design is handed over before the photo scan is finished, and the scan is served after', async () => {
  const res = await fetch(`${local}/api/video?filename=hall.mp4&photo=1`, { method: 'POST', body: 'a video', headers: { 'Content-Type': 'application/octet-stream' } });
  const { id } = await res.json();
  const scanned = lastPhoto();
  const early = await status(local, id);
  assert.deepEqual([early.state, early.scan, early.result.format], ['working', 'building', 'venue3d-event']);
  assert.equal((await fetch(`${local}/api/video/${id}/scan`)).status, 404, 'not before it is finished');
  scanned();
  finish(0);
  await settle();
  assert.equal((await status(local, id)).scan, 'ready');
  assert.equal(await (await fetch(`${local}/api/video/${id}/scan`)).text(), 'splats');
  assert.equal((await fetch(`${hosted}/api/video/${id}/scan`)).status, 401);
});

test('what is refused', async () => {
  assert.equal((await upload(hosted)).status, 401, 'a hosted server needs a sign-in');
  assert.equal((await (await fetch(`${hosted}/api/me`)).json()).uploadNeedsSignIn, true, 'and says so before a video is picked');
  assert.equal((await (await fetch(`${local}/api/me`)).json()).uploadNeedsSignIn, false);
  assert.equal((await upload(local, { headers: { Origin: 'http://elsewhere.example' } })).status, 403);
  assert.equal((await upload(local, { type: 'text/plain' })).status, 415);
  assert.equal((await upload(local, { name: 'script.ps1' })).status, 400);
  assert.equal((await upload(local, { body: 'x'.repeat(2000) })).status, 413);
  assert.equal(existsSync(uploadDir) ? readdirSync(uploadDir).filter((f) => f.endsWith('.mp4')).length : 0, 0);
  assert.equal((await fetch(`${local}/api/video/nothing`)).status, 404);
});

test('a video sent in pieces is put together, and a piece may be sent again', async () => {
  const id = '0123456789abcdef';
  const piece = (offset, body, total = 11) =>
    fetch(`${local}/api/video?filename=big.mp4&upload=${id}&offset=${offset}&total=${total}`, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream' } });
  assert.deepEqual(await (await piece(0, 'hello ')).json(), { received: 6 });
  assert.equal((await piece(8, 'xx')).status, 409); // a gap
  assert.deepEqual(await (await piece(0, 'hello ')).json(), { received: 6 });
  const job = await (await piece(6, 'world')).json();
  assert.equal(job.state, 'working');
  const saved = readdirSync(uploadDir).find((f) => f === `web-${job.id}.mp4`);
  assert.equal(readFileSync(join(uploadDir, saved), 'utf8'), 'hello world');
  assert.ok(!readdirSync(uploadDir).some((f) => f.startsWith('part-')));
  finish(0);
  await settle();
  assert.equal((await piece(0, 'x', 5000)).status, 413);
});
