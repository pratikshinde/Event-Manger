// A copy of the whole database, one file a day, keeping the last two weeks. Put BACKUP_DIR on another drive or a
// synced folder: a copy on the same disk does not survive that disk failing.

import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const NAME = /^venue3d-\d{4}-\d{2}-\d{2}\.db$/;

export function backup(db, dir, keep = 14) {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `venue3d-${new Date().toISOString().slice(0, 10)}.db`);
  const part = `${file}.part`;
  rmSync(part, { force: true });
  db.prepare('VACUUM INTO ?').run(part); // a consistent copy, even while the server is writing
  renameSync(part, file);
  for (const old of readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -keep)) rmSync(join(dir, old));
  return file;
}
