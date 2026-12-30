import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, fakeCanvas, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { generatePlan } = await load('planner/generate.ts');
const { runTool, seatCount, describe } = await load('agent/designTools.ts');
const { converse } = await load('agent/converse.ts');
fakeCanvas();

const plan = generatePlan({ eventType: 'Birthday', hall: { width: 12, length: 18, height: 4 }, seating: 'rows', guests: 40, stage: 'platform', balloons: ['arch'], florals: [], lights: ['fairy'], entrance: ['sign'], theme: 'Pastel', message: 'Hi' }, null);
const { hall, items } = plan;
const run = (name, args, from = items) => runTool(hall, from, name, args);

test('seats are added, counted and capped by what fits', () => {
  assert.equal(seatCount(items), 40);
  const more = run('set_seating', { extra: 20 });
  assert.equal(seatCount(more.items), 60);
  assert.match(more.said, /60 seats/);
  assert.match(run('set_seating', { total: 2000 }).said, /Only \d+ of 2000/);
  assert.equal(seatCount(run('set_seating', { total: 0 }).items), 0);
});

test('the stage moves to a side wall and the chairs follow', () => {
  const moved = run('set_stage', { side: 'left' });
  const stage = moved.items.find((i) => i.typeId === 'stage');
  assert.ok(stage.pos[0] < -2, 'the stage is by the left wall');
  assert.equal(seatCount(moved.items), 40);
  assert.equal(moved.items.filter((i) => i.typeId === 'stage').length, 1);
});

test('things are added, moved, removed and repainted, and nothing else changes', () => {
  const added = run('add_item', { item: 'rangoli' });
  assert.ok(added.changed && added.items.some((i) => i.typeId === 'rangoli'));
  assert.equal(run('add_item', { item: 'balloon_arch' }).changed, false, 'not twice');
  const gone = run('remove_items', { item: 'arches' });
  assert.ok(!gone.items.some((i) => i.typeId === 'balloonArch'));
  assert.equal(gone.items.length, items.length - 1);
  const pink = run('paint_items', { item: 'seating', colour: 'pink' });
  assert.ok(pink.items.filter((i) => i.typeId === 'chairRows').every((i) => i.params.chairColor === '#ff6fa5'));
  assert.match(describe(hall, run('set_theme', { theme: 'Red & gold' }).items), /Red & gold/);
  assert.match(run('set_welcome_text', { text: 'Happy birthday Asha' }).items.find((i) => i.typeId === 'welcomeSign').params.text, /Asha/);
  for (const [name, args] of [['add_item', { item: '__proto__' }], ['remove_items', {}], ['nonsense', null], ['set_theme', { theme: 'constructor' }]]) assert.equal(run(name, args).changed, false);
});

test('a request is carried out through the model until it answers in words', async () => {
  const answers = [
    { content: '', tool_calls: [{ function: { name: 'set_seating', arguments: { extra: 10 } } }, { function: { name: 'remove_items', arguments: { item: 'urli' } } }] },
    { content: 'Done: 50 seats.', tool_calls: [] },
  ];
  const seen = [];
  const turn = await converse(async (m) => (seen.push(m.length), answers.shift()), hall, items, [], 'add 10 chairs and remove the urli');
  assert.equal(turn.reply, 'Done: 50 seats.');
  assert.equal(turn.changes.length, 1);
  assert.equal(turn.failed.length, 1);
  assert.equal(seatCount(turn.items), 50);
  assert.deepEqual(seen, [1, 4]);
});
