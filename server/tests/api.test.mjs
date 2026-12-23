import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.mjs';
import { openDb } from '../src/db.mjs';

const db = openDb(':memory:');
const code = randomBytes(8).toString('hex');
const password = randomBytes(9).toString('base64url');
const doc = { schemaVersion: 1, units: 'm', items: [] };
let server;
let base;

before(async () => {
  server = createServer(createApp({ db, signupCode: code }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

/** one signed-in browser: remembers its cookie */
function browser() {
  let cookie = '';
  return async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, set, ...(await res.json()) };
  };
}

const a = browser();
const b = browser();
let projectId;

test('a new account needs the invite code', async () => {
  const r = await a('POST', '/api/signup', { company: 'A', email: 'a@example.test', password, code: 'wrong' });
  assert.equal(r.status, 403);
});

test('sign-up signs you in with a cookie scripts cannot read, and stores no plain password', async () => {
  const r = await a('POST', '/api/signup', { company: 'A Events', email: 'A@Example.test', password, code });
  assert.equal(r.status, 200);
  assert.match(r.set, /HttpOnly/);
  assert.match(r.set, /SameSite=Strict/);
  assert.deepEqual((await a('GET', '/api/me')).user, { email: 'a@example.test', company: 'A Events' });
  assert.ok(!db.prepare('SELECT password_hash FROM users').get().password_hash.includes(password));
});

test('short passwords and repeated emails are refused', async () => {
  assert.equal((await b('POST', '/api/signup', { company: 'B', email: 'b@example.test', password: 'short', code })).status, 400);
  assert.equal((await b('POST', '/api/signup', { company: 'B', email: 'a@example.test', password, code })).status, 409);
});

test('projects need a signed-in user', async () => {
  assert.equal((await browser()('GET', '/api/projects')).status, 401);
});

test('save, list, open and update a project', async () => {
  const made = await a('POST', '/api/projects', { name: 'Reception', clientName: 'Ravi', doc });
  assert.equal(made.status, 200);
  projectId = made.project.id;
  assert.equal((await a('GET', '/api/projects')).projects.length, 1);
  assert.deepEqual((await a('GET', `/api/projects/${projectId}`)).doc, doc);
  const saved = await a('PUT', `/api/projects/${projectId}`, { doc, version: 1 });
  assert.equal(saved.project.version, 2);
});

test('an out-of-date save does not overwrite newer work', async () => {
  assert.equal((await a('PUT', `/api/projects/${projectId}`, { doc, version: 1 })).status, 409);
});

test('one company cannot see, change or delete the work of another', async () => {
  await b('POST', '/api/signup', { company: 'B Events', email: 'b@example.test', password, code });
  assert.deepEqual((await b('GET', '/api/projects')).projects, []);
  assert.equal((await b('GET', `/api/projects/${projectId}`)).status, 404);
  assert.equal((await b('PUT', `/api/projects/${projectId}`, { doc, version: 2 })).status, 404);
  assert.equal((await b('DELETE', `/api/projects/${projectId}`)).status, 404);
  assert.equal((await a('GET', '/api/projects')).projects.length, 1);
});

test('each company has its own price list', async () => {
  const prices = { rates: { chair: 30, stage: 900 }, gst: 18, business: 'A Events', phone: '', terms: '' };
  assert.equal((await a('PUT', '/api/prices', { prices })).status, 200);
  assert.deepEqual((await a('GET', '/api/prices')).prices, prices);
  assert.equal((await b('GET', '/api/prices')).prices, null);
  assert.equal((await browser()('GET', '/api/prices')).status, 401);
  assert.equal((await a('PUT', '/api/prices', { prices: { ...prices, rates: { chair: -1 } } })).status, 400);
  assert.equal((await a('PUT', '/api/prices', { prices: { ...prices, gst: 90 } })).status, 400);
});

test('requests made by other websites are refused', async () => {
  const r = await a('POST', '/api/projects', { name: 'x', doc }, { Origin: 'https://elsewhere.example' });
  assert.equal(r.status, 403);
});

test('things that are not designs are refused', async () => {
  assert.equal((await a('POST', '/api/projects', { name: 'x', doc: { hello: 1 } })).status, 400);
});

test('changing the password needs the old one and signs out other places', async () => {
  const other = browser();
  await other('POST', '/api/login', { email: 'b@example.test', password });
  const next = randomBytes(9).toString('base64url');
  assert.equal((await b('POST', '/api/password', { current: 'wrong-password', next })).status, 403);
  assert.equal((await b('POST', '/api/password', { current: password, next: 'short' })).status, 400);
  assert.equal((await b('POST', '/api/password', { current: password, next })).status, 200);
  assert.equal((await b('GET', '/api/me')).user.email, 'b@example.test');
  assert.equal((await other('GET', '/api/me')).user, null);
  assert.equal((await other('POST', '/api/login', { email: 'b@example.test', password })).status, 401);
  assert.equal((await other('POST', '/api/login', { email: 'b@example.test', password: next })).status, 200);
  await b('POST', '/api/password', { current: next, next: password });
});

test('a company cannot save more than its limit', async () => {
  const small = createServer(createApp({ db, limits: { projects: 1 } }));
  await new Promise((r) => small.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${small.address().port}`;
  const login = await fetch(`${at}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@example.test', password }) });
  const headers = { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0] };
  const res = await fetch(`${at}/api/projects`, { method: 'POST', headers, body: JSON.stringify({ name: 'one too many', doc }) });
  assert.equal(res.status, 413);
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  small.close();
});

test('signing out ends the session, and wrong passwords are limited', async () => {
  await a('POST', '/api/logout', {});
  assert.equal((await a('GET', '/api/me')).user, null);
  for (let i = 0; i < 8; i++) assert.equal((await a('POST', '/api/login', { email: 'a@example.test', password: 'not-the-password' })).status, 401);
  assert.equal((await a('POST', '/api/login', { email: 'a@example.test', password })).status, 429);
  assert.equal((await b('POST', '/api/login', { email: 'b@example.test', password })).status, 200);
});
