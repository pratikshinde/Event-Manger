import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { backup } from '../src/backup.mjs';
import { openDb } from '../src/db.mjs';

test('a backup opens with the data in it, and old copies are removed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'venue3d-backup-'));
  const db = openDb(':memory:');
  db.prepare('INSERT INTO orgs (id, name, created_at) VALUES (?, ?, ?)').run('1', 'A', 'now');
  for (let d = 1; d <= 5; d++) writeFileSync(join(dir, `venue3d-2000-01-0${d}.db`), '');
  writeFileSync(join(dir, 'notes.txt'), 'not a backup');
  const file = backup(db, dir, 3);
  backup(db, dir, 3); // a second time on the same day replaces that day's copy
  const copy = openDb(file);
  assert.equal(copy.prepare('SELECT name FROM orgs').get().name, 'A');
  copy.close();
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.db')).length, 3);
  assert.ok(readdirSync(dir).includes('notes.txt'));
  rmSync(dir, { recursive: true, force: true });
});
