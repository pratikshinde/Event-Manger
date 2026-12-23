// Start the server:  npm start   (from the server folder)
//
//   PORT           8787
//   HOST           127.0.0.1 (this computer only). 0.0.0.0 to serve other computers.
//   DB_PATH        server/data/venue3d.db
//   SIGNUP_CODE    invite code that a new company account needs. Without it, sign-up is open only on 127.0.0.1.
//   SECURE_COOKIE  set to 1 when the site is served over https

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { openDb } from './db.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { PORT = '8787', HOST = '127.0.0.1', DB_PATH = here('../data/venue3d.db'), SIGNUP_CODE = '', SECURE_COOKIE } = process.env;

const local = HOST === '127.0.0.1' || HOST === '::1' || HOST === 'localhost';
const allowSignup = local || !!SIGNUP_CODE;
const app = createApp({
  db: openDb(DB_PATH),
  signupCode: SIGNUP_CODE,
  allowSignup,
  secureCookie: SECURE_COOKIE === '1',
  distDir: here('../../poc/viewer/dist'),
});

createServer(app).listen(Number(PORT), HOST, () => {
  console.log(`Venue 3D server on http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}`);
  if (!allowSignup) console.log('Sign-up is closed: set SIGNUP_CODE to allow new accounts.');
});
