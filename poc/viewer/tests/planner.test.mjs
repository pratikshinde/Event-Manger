import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { getDecor } = await load('decor/registry.ts');
const { generatePlan, USUAL, THEMES } = await load('planner/generate.ts');
const { planFromBrief } = await load('planner/brief.ts');
const { sampleDesign } = await load('planner/sample.ts');

const halls = [[5, 4, 3], [8, 12, 3.2], [12, 20, 4], [20, 30, 6], [40, 60, 8]];
const seatings = ['rows', 'round', 'banquet', 'floor', 'standing'];
const SEATING = ['chairRows', 'roundTable', 'banquetTable', 'baithak', 'cocktailTable'];

function answers(event, [width, length, height], seating, guests) {
  const u = USUAL[event];
  return { eventType: event, hall: { width, length, height }, seating, guests, stage: u.stage, balloons: u.balloons, florals: u.florals, lights: u.lights, entrance: u.entrance, traditional: u.traditional, theme: u.theme, message: '' };
}

test('every usual event uses a theme that exists', () => {
  for (const u of Object.values(USUAL)) assert.ok(THEMES[u.theme], u.theme);
});

test('layouts keep seating inside the hall and use only known decor', () => {
  for (const event of Object.keys(USUAL))
    for (const hall of halls)
      for (const seating of seatings)
        for (const guests of [20, 200]) {
          const name = `${event}, ${hall.join('x')}, ${seating}, ${guests} guests`;
          const plan = generatePlan(answers(event, hall, seating, guests), null);
          assert.ok(!('error' in plan), `${name}: ${plan.error}`);
          for (const i of plan.items) {
            assert.ok(getDecor(i.typeId), `${name}: unknown ${i.typeId}`);
            assert.ok([...i.pos, ...i.span, i.rotY].every(Number.isFinite), `${name}: bad numbers on ${i.typeId}`);
            if (SEATING.includes(i.typeId)) assert.ok(Math.abs(i.pos[0]) <= hall[0] / 2 && Math.abs(i.pos[1]) <= hall[1] / 2, `${name}: ${i.typeId} outside the hall`);
          }
          if (seating !== 'standing' && plan.seats < guests) assert.ok(plan.notes.length, `${name}: seats short without saying so`);
        }
});

test('the same answers give the same layout', () => {
  const layout = () => generatePlan(answers('Wedding', [20, 30, 6], 'rows', 150), null).items.map(({ id, ...rest }) => rest);
  assert.deepEqual(layout(), layout());
});

test('a stage cannot block the main door', () => {
  const plan = generatePlan({ ...answers('Wedding', [20, 30, 6], 'rows', 50), stageSide: 'south', entranceSide: 'south' }, null);
  assert.match(plan.error, /block/);
});

test('a brief fills in the usual choices', () => {
  const plan = planFromBrief({ event: 'Wedding', guests: 100, hall: { width: 20, length: 30, height: 6 } }, null);
  assert.ok(plan.items.some((i) => i.typeId === 'stageMandap'));
  assert.equal(plan.seats, 100);
});

test('the sample hall is complete and fits', () => {
  const s = sampleDesign();
  assert.ok(!('error' in s), s.error);
  const { width, length, height } = s.hall.size;
  for (const type of ['stageRoyal', 'roundTable', 'chandelier', 'drapeCurtain', 'floralWall']) assert.ok(s.items.some((i) => i.typeId === type), `no ${type}`);
  assert.equal(new Set(s.items.map((i) => i.id)).size, s.items.length, 'two items share an id');
  const seats = s.items.filter((i) => i.typeId === 'roundTable').reduce((n, i) => n + Number(i.params.seats), 0);
  assert.equal(seats, 80);
  for (const i of s.items.filter((i) => i.typeId === 'chandelier')) {
    assert.ok(Number(i.params.height) + Number(i.params.size) <= height, 'a chandelier goes through the ceiling');
    assert.ok(Math.abs(i.pos[0]) < width / 2 && Math.abs(i.pos[1]) < length / 2);
  }
});
