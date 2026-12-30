// Start the server:  npm start   (from the server folder)
//
//   PORT           8787
//   HOST           127.0.0.1 (this computer only). 0.0.0.0 to serve other computers.
//   DB_PATH        server/data/venue3d.db
//   SIGNUP_CODE    invite code that a new company account needs. Without it, sign-up is open only on 127.0.0.1.
//   SECURE_COOKIE  set to 1 when the site is served over https
//   TRUST_PROXY    set to 1 behind a reverse proxy, so limits apply to each visitor and not to the proxy
//   BACKUP_DIR     server/data/backups. A daily copy of the database; better on another drive.
//   VIDEO          set to 0 to switch off video uploads (they are processed by pipeline/video_to_event.ps1, Windows)
//   AGENT          set to 0 to switch off the design chat (it uses the local model in ../../ai/ollama)
//   LOG_DIR        server/data/logs. One file a day, the last 30 kept. /api/health says whether the server is well.

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createAgent } from './agent.mjs';
import { createApp } from './app.mjs';
import { backup } from './backup.mjs';
import { openDb } from './db.mjs';
import { fileLog } from './log.mjs';
import { createVideoJobs } from './video.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { PORT = '8787', HOST = '127.0.0.1', DB_PATH = here('../data/venue3d.db'), SIGNUP_CODE = '', SECURE_COOKIE, TRUST_PROXY, BACKUP_DIR = here('../data/backups'), LOG_DIR = here('../data/logs') } = process.env;
const log = fileLog(LOG_DIR);

const local = HOST === '127.0.0.1' || HOST === '::1' || HOST === 'localhost';
const allowSignup = local || !!SIGNUP_CODE;
const db = openDb(DB_PATH);
const saveCopy = () => {
  try {
    backup(db, BACKUP_DIR);
  } catch (e) {
    console.error('The backup failed:', e.message);
    log('backup-failed', { message: e.message });
  }
};
saveCopy();
setInterval(saveCopy, 6 * 3600_000).unref();

const video =
  process.env.VIDEO === '0'
    ? null
    : createVideoJobs({ script: here('../../pipeline/video_to_event.ps1'), uploadDir: here('../data/uploads'), outDir: here('../../pipeline/data/out'), log });
const agent = process.env.AGENT === '0' ? null : createAgent({ modelsDir: here('../../ai/ollama'), log });
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    video?.stopAll();
    agent?.stop();
    process.exit(0);
  });
}

const app = createApp({
  db,
  video,
  agent,
  openLocally: local && TRUST_PROXY !== '1' && SECURE_COOKIE !== '1',
  log,
  trustProxy: TRUST_PROXY === '1',
  signupCode: SIGNUP_CODE,
  allowSignup,
  secureCookie: SECURE_COOKIE === '1',
  distDir: here('../../poc/viewer/dist'),
});

createServer(app).listen(Number(PORT), HOST, () => {
  log('started', { port: Number(PORT), host: HOST });
  console.log(`Venue 3D server on http://${HOST.includes(':') ? `[${HOST}]` : HOST}:${PORT}`);
  if (!allowSignup) console.log('Sign-up is closed: set SIGNUP_CODE to allow new accounts.');
});
