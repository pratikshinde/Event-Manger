// The web server: a small JSON API under /api, and the built app for everything else.

import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { AgentError, readAsked, readMessages } from './agent.mjs';
import { VideoError } from './video.mjs';
import { SESSION_DAYS, checkPassword, endOtherSessions, endSession, failureLimit, hashPassword, sameSecret, sessionUser, startSession } from './auth.mjs';

const MAX_BODY = 5 * 1024 * 1024;
const COOKIE = 'venue3d_session';
// The app loads nothing from other sites. 'wasm-unsafe-eval' and blob: workers are for the room-scan renderer.
const POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cookie = (req, name) =>
  (req.headers.cookie ?? '')
    .split(';')
    .map((c) => c.trim().split('='))
    .find(([k]) => k === name)?.[1];

async function readJson(req) {
  // only JSON: a form on another website cannot send it without the browser asking this server first
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BODY) throw new HttpError(413, 'That design is too large to save.');
    parts.push(part);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (body && typeof body === 'object') return body;
  } catch {
    /* handled below */
  }
  throw new HttpError(400, 'That request could not be read.');
}

const text = (value, label, max, { optional = false } = {}) => {
  const s = typeof value === 'string' ? value.trim() : '';
  if (!s && !optional) throw new HttpError(400, `${label} is needed.`);
  if (s.length > max) throw new HttpError(400, `${label} is too long.`);
  return s;
};

const newPassword = (value) => {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 10 || password.length > 200) throw new HttpError(400, 'Use a password of at least 10 characters.');
  return password;
};

const design = (doc) => {
  if (!doc || typeof doc !== 'object' || doc.schemaVersion !== 1 || !Array.isArray(doc.items)) throw new HttpError(400, 'That is not a design.');
  return JSON.stringify(doc);
};

/** A company's price list: a rate in rupees for each item, the GST rate, and what heads its quotes. */
const priceList = (p) => {
  const bad = new HttpError(400, 'That price list could not be read.');
  if (!p || typeof p !== 'object' || !p.rates || typeof p.rates !== 'object') throw bad;
  const rates = Object.entries(p.rates);
  if (rates.length > 500 || rates.some(([k, v]) => !/^\w{1,60}$/.test(k) || !Number.isFinite(v) || v < 0 || v > 1e8)) throw bad;
  if (!Number.isFinite(p.gst) || p.gst < 0 || p.gst > 50) throw new HttpError(400, 'GST must be between 0 and 50 percent.');
  return JSON.stringify({
    rates: Object.fromEntries(rates),
    gst: p.gst,
    business: text(p.business, 'Business name', 120, { optional: true }),
    phone: text(p.phone, 'Phone', 60, { optional: true }),
    terms: text(p.terms, 'Terms', 1000, { optional: true }),
  });
};

/** marks an answer that is a file to send rather than data */
const SEND = Symbol('file');

/**
 * @param db an open database
 * @param signupCode if set, a new company account needs this code
 * @param allowSignup false closes sign-up altogether
 * @param trustProxy true behind a reverse proxy, so the visitor's address is read from X-Forwarded-For
 * @param limits how much one company may keep
 * @param video the video jobs from video.mjs, if this computer can process videos
 * @param openLocally true when only this computer can reach the server: videos may then be uploaded without signing in
 * @param agent the design chat from agent.mjs, if this computer has a model
 * @param log called with (event, fields) for what is worth knowing later
 */
export function createApp({ db, signupCode = '', allowSignup = true, secureCookie = false, distDir, trustProxy = false, limits = {}, video = null, agent = null, openLocally = false, log = () => {} }) {
  const reports = failureLimit(20);
  const { projects: maxProjects = 500, bytes: maxBytes = 100 * 1024 * 1024 } = limits;
  // wrong passwords are counted for each visitor, so a stranger cannot easily lock someone else out;
  // the higher count for the email alone still slows guessing from many addresses
  const logins = failureLimit(8);
  const emailLogins = failureLimit(50);
  const signups = failureLimit();
  // checked against when the email is unknown, so that both cases take the same time
  const noUser = hashPassword(randomUUID());

  const setCookie = (res, value, maxAge) =>
    res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`);
  const signIn = (res, userId) => {
    const token = startSession(db, userId);
    setCookie(res, token, SESSION_DAYS * 86_400);
    return sessionUser(db, token);
  };
  const me = (u) => ({ email: u.email, company: u.company });
  const address = (req) => (trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress || '';

  /** refuses a save that would take the company over its limits; `replacing` is the project being saved over */
  const checkRoom = (user, doc, replacing = '') => {
    const used = db.prepare('SELECT count(*) AS n, coalesce(sum(length(CAST(doc AS BLOB))), 0) AS bytes FROM projects WHERE org_id = ? AND id <> ?').get(user.orgId, replacing);
    if (!replacing && used.n >= maxProjects) throw new HttpError(413, `You have ${maxProjects} saved projects, the most allowed. Delete some first.`);
    if (used.bytes + Buffer.byteLength(doc) > maxBytes) throw new HttpError(413, 'Your saved projects are full. Delete some first.');
  };

  const mine = (user, id) => {
    const row = db.prepare('SELECT * FROM projects WHERE id = ? AND org_id = ?').get(id, user.orgId);
    // another company's project is reported the same way as one that does not exist
    if (!row) throw new HttpError(404, 'That project was not found.');
    return row;
  };
  const summary = (p) => ({ id: p.id, name: p.name, clientName: p.client_name, version: p.version, updatedAt: p.updated_at });

  /** asked from this computer, on a server only it can reach */
  const atThisComputer = (req) => openLocally && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.host ?? '');

  async function api(req, res, path) {
    const { method } = req;
    const origin = req.headers.origin;
    if (method !== 'GET' && origin && URL.parse(origin)?.host !== req.headers.host) throw new HttpError(403, 'Requests from other websites are not allowed.');
    if (path === '/api/health' && method === 'GET') {
      try {
        db.prepare('SELECT 1').get();
      } catch {
        throw new HttpError(503, 'The database cannot be read.');
      }
      return { ok: true, upSeconds: Math.round(process.uptime()) };
    }
    const user = sessionUser(db, cookie(req, COOKIE));
    req.who = user ? { user: user.id, org: user.orgId } : {};

    if (path === '/api/client-error' && method === 'POST') {
      const body = await readJson(req);
      const from = address(req);
      // a page stuck in a loop, or someone being a nuisance, must not fill the log
      if (!reports.blocked(from)) {
        reports.fail(from);
        const cut = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
        log('browser-error', { ...req.who, message: cut(body.message, 500), stack: cut(body.stack, 2000), page: cut(body.page, 200) });
      }
      return {};
    }

    if (path === '/api/me' && method === 'GET') return { user: user ? me(user) : null, signup: allowSignup, codeNeeded: !!signupCode, uploadNeedsSignIn: !user && !atThisComputer(req) };

    if (path === '/api/signup' && method === 'POST') {
      if (!allowSignup) throw new HttpError(403, 'New accounts are closed. Ask for one to be made for you.');
      const body = await readJson(req);
      const from = address(req);
      if (signupCode) {
        if (signups.blocked(from)) throw new HttpError(429, 'Too many tries. Wait 15 minutes.');
        if (typeof body.code !== 'string' || !sameSecret(body.code, signupCode)) {
          signups.fail(from);
          log('signup-refused', { ip: from });
          throw new HttpError(403, 'That invite code is not right.');
        }
      }
      const company = text(body.company, 'Company name', 80);
      const email = text(body.email, 'Email', 200).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, 'That email address does not look right.');
      const password = newPassword(body.password);
      const hash = await hashPassword(password);
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'That email already has an account. Sign in instead.');
      const now = new Date().toISOString();
      const orgId = randomUUID();
      const userId = randomUUID();
      db.prepare('INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)').run(orgId, company, now);
      db.prepare('INSERT INTO users (id, org_id, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, orgId, email, hash, now);
      log('signup', { user: userId, org: orgId });
      return { user: me(signIn(res, userId)) };
    }

    if (path === '/api/login' && method === 'POST') {
      const body = await readJson(req);
      const email = text(body.email, 'Email', 200).toLowerCase();
      const who = `${email} ${address(req)}`;
      if (logins.blocked(who) || emailLogins.blocked(email)) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes.');
      const found = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
      const ok = await checkPassword(String(body.password ?? '').slice(0, 200), found?.password_hash ?? (await noUser));
      if (!found || !ok) {
        logins.fail(who);
        emailLogins.fail(email);
        log('login-failed', { user: found?.id, ip: address(req) });
        throw new HttpError(401, 'Wrong email or password.');
      }
      logins.clear(who);
      log('login', { user: found.id, ip: address(req) });
      return { user: me(signIn(res, found.id)) };
    }

    if (path === '/api/password' && method === 'POST') {
      if (!user) throw new HttpError(401, 'Sign in first.');
      const body = await readJson(req);
      const next = newPassword(body.next);
      if (logins.blocked(user.id)) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes.');
      const { password_hash } = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
      if (!(await checkPassword(String(body.current ?? '').slice(0, 200), password_hash))) {
        logins.fail(user.id);
        log('password-change-failed', req.who);
        throw new HttpError(403, 'The current password is not right.');
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(next), user.id);
      endOtherSessions(db, user.id, cookie(req, COOKIE));
      log('password-changed', req.who);
      return {};
    }

    if (path === '/api/logout' && method === 'POST') {
      endSession(db, cookie(req, COOKIE));
      setCookie(res, '', 0);
      return {};
    }

    if (path === '/api/prices') {
      if (!user) throw new HttpError(401, 'Sign in first.');
      if (method === 'GET') {
        const row = db.prepare('SELECT data FROM price_lists WHERE org_id = ?').get(user.orgId);
        return { prices: row ? JSON.parse(row.data) : null };
      }
      if (method === 'PUT') {
        const data = priceList((await readJson(req)).prices);
        db.prepare(
          'INSERT INTO price_lists (org_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (org_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
        ).run(user.orgId, data, new Date().toISOString());
        log('prices-saved', req.who);
        return { prices: JSON.parse(data) };
      }
      throw new HttpError(405, 'Not allowed.');
    }

    if ((path === '/api/agent' || path === '/api/agent/read') && method === 'POST') {
      // runs a model on this computer: signed-in people only, unless nobody else can reach it
      if (!user && !atThisComputer(req)) throw new HttpError(401, 'Sign in first.');
      if (!agent) throw new HttpError(503, 'This server has no design chat.');
      if (video?.busy) throw new HttpError(409, 'A video is being processed. The chat is back when it is done.');
      const body = await readJson(req);
      return path === '/api/agent' ? agent.chat(readMessages(body.messages)) : agent.read(readAsked(body));
    }

    const upload = /^\/api\/video(?:\/([\w-]+)(\/scan)?)?$/.exec(path);
    if (upload) {
      // processing a video runs programs on this computer: signed-in people only, unless nobody else can reach it
      if (!user && !atThisComputer(req)) throw new HttpError(401, 'Sign in first.');
      if (!video?.available) throw new HttpError(503, 'This server cannot process videos.');
      const owner = user?.orgId ?? 'this-computer';
      const id = upload[1];
      if (!id && method === 'POST') {
        // not a type a form on another website can send without the browser asking this server first
        if (req.headers['content-type'] !== 'application/octet-stream') throw new HttpError(415, 'Send the video file itself.');
        const q = new URL(req.url, 'http://local').searchParams;
        // the typed words travel in a header, not the address, so they are not kept in any web log
        let message = '';
        try {
          message = decodeURIComponent(req.headers['x-message'] ?? '').trim();
        } catch {
          throw new HttpError(400, 'The message could not be read.');
        }
        let saved = '';
        await agent?.unload(); // the video steps need the graphics card
        if (q.has('upload')) {
          const piece = await video.addPart(req, { owner, filename: q.get('filename') ?? '', upload: q.get('upload'), offset: Number(q.get('offset')), total: Number(q.get('total')) });
          if (!piece.file) return piece;
          saved = piece.file;
        }
        const job = await video.add(req, { owner, filename: q.get('filename') ?? '', rotate: q.get('rotate') ?? '', phone: q.get('phone') ?? '', message, silent: q.get('silent') === '1', photo: q.get('photo') === '1', saved });
        log('video-upload', { ...req.who, job: job.id });
        return job;
      }
      if (upload[2]) {
        if (method !== 'GET') throw new HttpError(405, 'Not allowed.');
        return { [SEND]: video.scan(id, owner) };
      }
      if (id && method === 'GET') return video.get(id, owner);
      if (id && method === 'DELETE') return video.cancel(id, owner);
      throw new HttpError(405, 'Not allowed.');
    }

    const project = /^\/api\/projects(?:\/([\w-]+))?$/.exec(path);
    if (!project) throw new HttpError(404, 'Not found.');
    if (!user) throw new HttpError(401, 'Sign in first.');
    const id = project[1];

    if (!id && method === 'GET') {
      const rows = db.prepare('SELECT id, name, client_name, version, updated_at FROM projects WHERE org_id = ? ORDER BY updated_at DESC').all(user.orgId);
      return { projects: rows.map(summary) };
    }
    if (!id && method === 'POST') {
      const body = await readJson(req);
      const name = text(body.name, 'Project name', 120);
      const clientName = text(body.clientName, 'Customer name', 120, { optional: true });
      const doc = design(body.doc);
      checkRoom(user, doc);
      const newId = randomUUID();
      const now = new Date().toISOString();
      db.prepare('INSERT INTO projects (id, org_id, name, client_name, doc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(newId, user.orgId, name, clientName, doc, now, now);
      return { project: summary(mine(user, newId)) };
    }
    if (id && method === 'GET') {
      const row = mine(user, id);
      return { project: summary(row), doc: JSON.parse(row.doc) };
    }
    if (id && method === 'PUT') {
      const body = await readJson(req);
      const doc = design(body.doc);
      const row = mine(user, id);
      // saved by someone else since it was opened: do not write over their work without being told to
      if (body.version !== row.version) throw new HttpError(409, 'This project was saved somewhere else after you opened it. Open it again, or save yours as a new project.');
      checkRoom(user, doc, id);
      db.prepare('UPDATE projects SET doc = ?, version = version + 1, updated_at = ? WHERE id = ? AND org_id = ?').run(doc, new Date().toISOString(), id, user.orgId);
      return { project: summary(mine(user, id)) };
    }
    if (id && method === 'DELETE') {
      mine(user, id);
      db.prepare('DELETE FROM projects WHERE id = ? AND org_id = ?').run(id, user.orgId);
      log('project-deleted', { ...req.who, project: id });
      return {};
    }
    throw new HttpError(405, 'Not allowed.');
  }

  const root = distDir ? resolve(distDir) : null;
  async function file(res, path) {
    if (!root) throw new HttpError(404, 'Not found.');
    let name;
    try {
      name = decodeURIComponent(path);
    } catch {
      throw new HttpError(404, 'Not found.');
    }
    let target = resolve(join(root, name));
    if (target !== root && !target.startsWith(root + sep)) throw new HttpError(404, 'Not found.');
    let info = await stat(target).catch(() => null);
    if (!info || info.isDirectory()) {
      target = join(root, 'index.html');
      info = await stat(target).catch(() => null);
      if (!info || extname(path)) throw new HttpError(404, 'Not found.');
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(target)] ?? 'application/octet-stream', 'Content-Length': info.size });
    createReadStream(target).pipe(res);
  }

  return async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', POLICY);
    if (secureCookie) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const started = performance.now();
    res.on('finish', () => {
      const path = req.url.split('?')[0];
      // API calls, and anything that failed; not every picture and script, nor the health checks
      if (path === '/api/health' || (!path.startsWith('/api/') && res.statusCode < 400)) return;
      log('request', { method: req.method, path: path.slice(0, 200), status: res.statusCode, ms: Math.round(performance.now() - started), ...req.who });
    });
    try {
      const path = new URL(req.url, 'http://local').pathname;
      if (!path.startsWith('/api/')) return await file(res, path);
      const body = await api(req, res, path);
      if (body?.[SEND]) {
        const info = await stat(body[SEND]);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-store' });
        return void createReadStream(body[SEND]).pipe(res);
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    } catch (e) {
      req.resume(); // a refused upload is read and thrown away, so the answer reaches the browser
      const known = e instanceof HttpError || e instanceof VideoError || e instanceof AgentError;
      if (!known) {
        console.error(e);
        log('server-error', { path: req.url.split('?')[0].slice(0, 200), stack: String(e?.stack ?? e).slice(0, 2000) });
      }
      const status = known ? e.status : 500;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on the server.' : e.message }));
    }
  };
}
