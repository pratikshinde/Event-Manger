import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { openDb } from '../src/db.mjs';
import { fileLog } from '../src/log.mjs';

test('one line per entry, and old files are removed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'venue3d-log-'));
  for (let d = 1; d <= 4; d++) writeFileSync(join(dir, `venue3d-2000-01-0${d}.log`), '');
  const log = fileLog(dir, 2);
  log('login', { user: 'u1' });
  log('logout');
  const files = readdirSync(dir).sort();
  assert.equal(files.length, 2);
  const lines = readFileSync(join(dir, files[1]), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines.map((l) => l.event), ['login', 'logout']);
  rmSync(dir, { recursive: true, force: true });
});

test('requests, sign-ins and browser errors are recorded without secrets, and health is answered', async () => {
  const seen = [];
  const db = openDb(':memory:');
  const server = createServer(createApp({ db, log: (event, fields) => seen.push({ event, ...fields }) }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const password = randomBytes(9).toString('base64url');

  const health = await fetch(`${base}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  await post('/api/signup', { company: 'A', email: 'a@example.test', password });
  await post('/api/login', { email: 'a@example.test', password: 'not-the-password' });
  assert.equal((await post('/api/client-error', { message: 'x'.repeat(5000), page: '/' })).status, 200);
  for (let i = 0; i < 40; i++) await post('/api/client-error', { message: 'again' });
  await new Promise((r) => setTimeout(r, 50));

  const events = seen.map((e) => e.event);
  for (const name of ['signup', 'login-failed', 'browser-error', 'request']) assert.ok(events.includes(name), name);
  assert.equal(seen.find((e) => e.event === 'browser-error').message.length, 500);
  assert.equal(events.filter((e) => e === 'browser-error').length, 20); // no flooding the log
  assert.ok(!seen.some((e) => e.path === '/api/health'));
  const written = JSON.stringify(seen);
  for (const secret of [password, 'not-the-password', 'a@example.test']) assert.ok(!written.includes(secret));

  db.close();
  const down = await fetch(`${base}/api/health`);
  assert.equal(down.status, 503);
  server.close();
});
