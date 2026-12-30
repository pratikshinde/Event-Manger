import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, fakeCanvas, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { generatePlan } = await load('planner/generate.ts');
const { checkDesign, fixDesign } = await load('agent/check.ts');
fakeCanvas();

const { hall, items } = generatePlan({ eventType: 'Birthday', hall: { width: 12, length: 18, height: 4 }, seating: 'rows', guests: 40, stage: 'platform', balloons: ['arch'], florals: [], lights: ['fairy'], entrance: ['sign'], theme: 'Pastel', message: 'Hi' }, null);
const item = (id, typeId, pos, span = [0, 0], params = {}) => ({ id, typeId, pos, rotY: 0, span, params });

test('an ordinary design has nothing wrong with it', () => assert.deepEqual(checkDesign(hall, items), []));

test('a small room is planned with the main door clear, and says how many fit', () => {
  for (const seating of ['rows', 'round', 'floor']) {
    const plan = generatePlan({ eventType: 'Birthday', hall: { width: 4.6, length: 4.6, height: 3 }, seating, guests: 40, stage: 'platform', balloons: [], florals: [], lights: [], entrance: [], theme: 'Pastel', message: '' }, null);
    assert.deepEqual(checkDesign(plan.hall, plan.items).filter((p) => /door/.test(p.text)), [], seating);
    assert.ok(plan.seats > 0 && plan.notes.some((n) => /seats fit/.test(n)), seating);
  }
});

test('a hall too narrow for the usual spacing still gets a table on each side of the aisle', () => {
  for (const width of [8, 8.5, 9, 12]) {
    const plan = generatePlan({ eventType: 'Birthday', hall: { width, length: 14, height: 4 }, seating: 'round', guests: 60, stage: 'platform', balloons: [], florals: ['stands'], lights: [], entrance: [], theme: 'Pastel', message: '' }, null);
    const xs = plan.items.filter((i) => i.typeId === 'roundTable').map((i) => i.pos[0]);
    assert.ok(xs.some((x) => x < 0) && xs.some((x) => x > 0) && plan.seats >= 24, `${width} m: ${plan.seats} seats`);
    assert.deepEqual(checkDesign(plan.hall, plan.items).filter((p) => /table/.test(p.text)), []);
  }
});

test('tables come closer only when more people must sit', () => {
  const plan = (guests) => generatePlan({ eventType: 'Birthday', hall: { width: 14, length: 16, height: 4 }, seating: 'round', guests, stage: 'platform', balloons: [], florals: [], lights: [], entrance: [], theme: 'Pastel', message: '' }, null);
  const few = plan(24);
  const many = plan(80);
  assert.ok(few.items.filter((i) => i.typeId === 'roundTable').every((i) => i.params.diameter === 1.8));
  assert.ok(!few.notes.some((n) => /closer or smaller/.test(n)));
  assert.ok(many.seats >= 60 && many.notes.some((n) => /closer or smaller/.test(n)), `${many.seats} seats`);
  assert.deepEqual(checkDesign(many.hall, many.items).filter((p) => /table/.test(p.text)), []);
});

test('a thing on the chairs is found, moved clear, and nothing is taken away', () => {
  const chairs = items.find((i) => i.typeId === 'chairRows');
  const bad = [...items, item('w', 'balloonWall', [...chairs.pos], [3, 0])];
  assert.ok(checkDesign(hall, bad).some((p) => /balloon wall and the chairs/.test(p.text)));
  const done = fixDesign(hall, bad);
  assert.deepEqual(done.left, []);
  assert.equal(done.items.length, bad.length);
});

test('a blocked door, a wall gone through and missing seats are reported', () => {
  const texts = checkDesign(hall, [...items, item('a', 'waterStation', [0, 8.6]), item('b', 'flowerStand', [5.95, 0])], 100).map((p) => p.text);
  assert.ok(texts.some((t) => /in the way of the main door/.test(t)));
  assert.ok(texts.some((t) => /goes through a wall/.test(t)));
  assert.ok(texts.includes('Only 40 of the 100 seats are there.'));
});

test('something tall in front of the stage is moved aside', () => {
  const bad = [...items, item('h', 'balloonShape', [0, -4], [0, 0], { size: 1.5 })];
  assert.ok(checkDesign(hall, bad).some((p) => /hides the stage/.test(p.text)));
  assert.deepEqual(fixDesign(hall, bad).left, []);
});

test('a long wall across the view is moved until all of it is out of the way', () => {
  const done = fixDesign(hall, [...items, item('f', 'floralWall', [0, 0], [4, 0])]);
  assert.deepEqual(done.left, []);
  const wall = done.items.find((i) => i.id === 'f');
  const stage = done.items.find((i) => i.typeId === 'stage');
  const behindSeats = wall.pos[1] > Math.max(...done.items.filter((i) => i.typeId === 'chairRows').map((i) => i.pos[1] + i.span[1] / 2));
  assert.ok(behindSeats || Math.abs(wall.pos[0]) - 2 >= stage.span[0] / 4 - 0.01, `still in view at ${wall.pos}`);
});
