import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser('this is not a saved design');
const load = await loader();
await load('decor/index.ts');
const { useEditor, sanitize } = await load('scene/store.ts');
const st = () => useEditor.getState();

beforeEach(() => st().load({ items: [] }));

test('a damaged autosave does not stop the editor starting', () => {
  assert.deepEqual(st().items, []);
});

test('placing, changing, undo and redo', () => {
  const id = st().place('chandelier', [1, 2]);
  assert.equal(st().items.length, 1);
  st().updateParam(id, 'size', 2);
  assert.equal(st().items[0].params.size, 2);
  st().undo();
  assert.equal(st().items[0].params.size, 1.3);
  st().redo();
  assert.equal(st().items[0].params.size, 2);
  st().remove(id);
  assert.equal(st().items.length, 0);
  assert.equal(st().place('no-such-thing', [0, 0]), null);
});

test('a saved design opens again as it was', () => {
  st().load({ hall: { name: 'Test', size: { width: 10, length: 20, height: 4 } }, items: [] });
  st().place('roundTable', [2, 3]);
  const doc = JSON.parse(JSON.stringify(st().toDoc()));
  st().load({ items: [] });
  assert.equal(st().hall, null);
  assert.equal(st().load(doc), 0);
  assert.equal(st().hall.name, 'Test');
  assert.deepEqual(st().toDoc(), doc);
});

test('unknown or broken items are left out and counted', () => {
  const r = sanitize([{ id: 'a', typeId: 'chandelier', pos: ['1', 'x'] }, { id: 'b', typeId: 'gone', pos: [0, 0] }, null]);
  assert.equal(r.dropped, 2);
  assert.deepEqual(r.items[0].pos, [1, 0]);
  assert.equal(r.items[0].params.size, 1.3);
});
