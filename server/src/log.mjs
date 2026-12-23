// The server's log: one line of JSON for each thing that happened, one file a day, the last 30 days kept.
// Passwords, email addresses and design contents are never written here; people appear as ids.

import { appendFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const NAME = /^venue3d-\d{4}-\d{2}-\d{2}\.log$/;

export function fileLog(dir, keep = 30) {
  mkdirSync(dir, { recursive: true });
  let day = '';
  return (event, fields = {}) => {
    const time = new Date().toISOString();
    const file = join(dir, `venue3d-${time.slice(0, 10)}.log`);
    try {
      appendFileSync(file, `${JSON.stringify({ time, event, ...fields })}\n`);
      if (day !== time.slice(0, 10)) {
        day = time.slice(0, 10);
        for (const old of readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -keep)) rmSync(join(dir, old));
      }
    } catch (e) {
      console.error('Could not write the log:', e.message); // a full disk must not stop the server answering
    }
  };
}
