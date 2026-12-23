// The web server: a small JSON API under /api, and the built app for everything else.

import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { SESSION_DAYS, checkPassword, endSession, failureLimit, hashPassword, sameSecret, sessionUser, startSession } from './auth.mjs';

const MAX_BODY = 5 * 1024 * 1024;
const COOKIE = 'venue3d_session';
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

/**
 * @param db an open database
 * @param signupCode if set, a new company account needs this code
 * @param allowSignup false closes sign-up altogether
 */
export function createApp({ db, signupCode = '', allowSignup = true, secureCookie = false, distDir }) {
  const logins = failureLimit();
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

  const mine = (user, id) => {
    const row = db.prepare('SELECT * FROM projects WHERE id = ? AND org_id = ?').get(id, user.orgId);
    // another company's project is reported the same way as one that does not exist
    if (!row) throw new HttpError(404, 'That project was not found.');
    return row;
  };
  const summary = (p) => ({ id: p.id, name: p.name, clientName: p.client_name, version: p.version, updatedAt: p.updated_at });

  async function api(req, res, path) {
    const { method } = req;
    const origin = req.headers.origin;
    if (method !== 'GET' && origin && URL.parse(origin)?.host !== req.headers.host) throw new HttpError(403, 'Requests from other websites are not allowed.');
    const user = sessionUser(db, cookie(req, COOKIE));

    if (path === '/api/me' && method === 'GET') return { user: user ? me(user) : null, signup: allowSignup, codeNeeded: !!signupCode };

    if (path === '/api/signup' && method === 'POST') {
      if (!allowSignup) throw new HttpError(403, 'New accounts are closed. Ask for one to be made for you.');
      const body = await readJson(req);
      const from = req.socket.remoteAddress ?? '';
      if (signupCode) {
        if (signups.blocked(from)) throw new HttpError(429, 'Too many tries. Wait 15 minutes.');
        if (typeof body.code !== 'string' || !sameSecret(body.code, signupCode)) {
          signups.fail(from);
          throw new HttpError(403, 'That invite code is not right.');
        }
      }
      const company = text(body.company, 'Company name', 80);
      const email = text(body.email, 'Email', 200).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new HttpError(400, 'That email address does not look right.');
      const password = typeof body.password === 'string' ? body.password : '';
      if (password.length < 10 || password.length > 200) throw new HttpError(400, 'Use a password of at least 10 characters.');
      const hash = await hashPassword(password);
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'That email already has an account. Sign in instead.');
      const now = new Date().toISOString();
      const orgId = randomUUID();
      const userId = randomUUID();
      db.prepare('INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)').run(orgId, company, now);
      db.prepare('INSERT INTO users (id, org_id, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(userId, orgId, email, hash, now);
      return { user: me(signIn(res, userId)) };
    }

    if (path === '/api/login' && method === 'POST') {
      const body = await readJson(req);
      const email = text(body.email, 'Email', 200).toLowerCase();
      if (logins.blocked(email)) throw new HttpError(429, 'Too many wrong passwords. Wait 15 minutes.');
      const found = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
      const ok = await checkPassword(String(body.password ?? '').slice(0, 200), found?.password_hash ?? (await noUser));
      if (!found || !ok) {
        logins.fail(email);
        throw new HttpError(401, 'Wrong email or password.');
      }
      logins.clear(email);
      return { user: me(signIn(res, found.id)) };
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
        return { prices: JSON.parse(data) };
      }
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
      db.prepare('UPDATE projects SET doc = ?, version = version + 1, updated_at = ? WHERE id = ? AND org_id = ?').run(doc, new Date().toISOString(), id, user.orgId);
      return { project: summary(mine(user, id)) };
    }
    if (id && method === 'DELETE') {
      mine(user, id);
      db.prepare('DELETE FROM projects WHERE id = ? AND org_id = ?').run(id, user.orgId);
      return {};
    }
    throw new HttpError(405, 'Not allowed.');
  }

  const root = distDir ? resolve(distDir) : null;
  async function file(res, path) {
    if (!root) throw new HttpError(404, 'Not found.');
    let target = resolve(join(root, decodeURIComponent(path)));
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
    try {
      const path = new URL(req.url, 'http://local').pathname;
      if (!path.startsWith('/api/')) return await file(res, path);
      const body = await api(req, res, path);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    } catch (e) {
      if (!(e instanceof HttpError)) console.error(e);
      const status = e instanceof HttpError ? e.status : 500;
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: status === 500 ? 'Something went wrong on the server.' : e.message }));
    }
  };
}
