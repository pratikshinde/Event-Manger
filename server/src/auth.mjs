// Passwords and sign-in sessions. Passwords are stored only as salted scrypt hashes; the browser holds a
// random session token in a cookie that page scripts cannot read, and the database holds only its hash.

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
export const SESSION_DAYS = 14;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const want = Buffer.from(key, 'base64');
  const got = await derive(password, Buffer.from(salt, 'base64'), want.length);
  return timingSafeEqual(got, want);
}

const sha = (s) => createHash('sha256').update(s).digest('hex');

/** true when the two secrets match, taking the same time whether they do or not */
export const sameSecret = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

export function startSession(db, userId) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha(token), userId, Date.now() + SESSION_DAYS * 86_400_000);
  return token;
}

export function endSession(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token));
}

/** signs the person out everywhere except where they are now */
export function endOtherSessions(db, userId, token) {
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?').run(userId, sha(token ?? ''));
}

/** who a session token belongs to, or undefined */
export function sessionUser(db, token) {
  if (!token) return undefined;
  return db
    .prepare(
      `SELECT u.id, u.email, u.org_id AS orgId, o.name AS company
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN orgs o ON o.id = u.org_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha(token), Date.now());
}

/** Slows password guessing: after `max` failures for one key, refuse it until `windowMs` has passed. */
export function failureLimit(max = 8, windowMs = 15 * 60_000) {
  const seen = new Map();
  const get = (key) => {
    const e = seen.get(key);
    if (e && e.until < Date.now()) seen.delete(key);
    return seen.get(key);
  };
  return {
    blocked: (key) => (get(key)?.n ?? 0) >= max,
    fail(key) {
      if (seen.size > 10_000) seen.clear();
      seen.set(key, { n: (get(key)?.n ?? 0) + 1, until: Date.now() + windowMs });
    },
    clear: (key) => seen.delete(key),
  };
}
