import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { parseEventFile, pathInHall } = await load('planner/eventFile.ts');
const { planFromBrief } = await load('planner/brief.ts');
const { parseHall } = await load('venue/hall.ts');
const { buildStops } = await load('present/stops.ts');

const file = {
  format: 'venue3d-event',
  version: 1,
  name: 'birthday',
  heard: 'We need a stage on the east side for 20 people',
  brief: { event: 'Birthday', guests: 20, stage: { wall: 'east', type: 'castle' }, catering: ['counter', 'bar'], theme: 'Beige' },
  hall: { width: 11.3, length: 9.6, height: 1.9 },
  filmed: [[[40, 1.6, 40], [41, 1.5, 40]], [[44, 1.6, 43], [44, 1.5, 47]], [['x'], [0, 0, 0]]],
};

test('only what makes sense is taken from the event file', () => {
  const read = parseEventFile(file);
  assert.deepEqual(read.said, { event: 'Birthday', guests: 20, stage: { type: undefined, wall: 'east', facing: undefined }, catering: ['counter'] });
  assert.equal(read.room.height, 3);
  assert.equal(read.filmed.length, 2);
  assert.ok('error' in parseEventFile({ items: [] }));
  assert.ok('error' in parseEventFile(null));
});

test('the design is built from it, and the preview repeats the filmed walk inside the hall', () => {
  const read = parseEventFile(file);
  const plan = planFromBrief({ ...read.said, hall: read.room, seating: 'rows' }, null);
  assert.ok(!('error' in plan), plan.error);
  assert.ok(plan.seats >= 20);
  const filmed = pathInHall(read.filmed, plan.hall);
  for (const [[x, y, z]] of filmed) assert.ok(Math.abs(x) < plan.hall.size.width / 2 && Math.abs(z) < plan.hall.size.length / 2 && y < plan.hall.size.height);
  const saved = parseHall(JSON.parse(JSON.stringify({ ...plan.hall, filmed }))).hall;
  assert.equal(saved.filmed.length, 2); // still there after the design is saved and opened again
  assert.ok(buildStops(plan.items, saved).some((s) => s.title === 'As you filmed it' && s.path.length === 2));
});

test('a video design keeps the camera\'s directions: north is where it first looked', async () => {
  const { planFromVideo } = await load('planner/brief.ts');
  // a room 8 m wide (left to right) and 12 m long (ahead), filmed walking east from the middle
  const filmed = [[[0, 1.5, 0], [1, 1.5, 0]], [[2, 1.5, 0], [3, 1.5, 0]]];
  const brief = { event: 'Birthday', guests: 20, hall: { width: 8, length: 12, height: 3 } };
  const north = planFromVideo({ ...brief, stage: { wall: 'north' } }, filmed, null);
  assert.deepEqual([north.plan.hall.size.width, north.plan.hall.size.length], [8, 12]);
  assert.ok(north.filmed[1][0][0] > north.filmed[0][0][0], 'stage north: east stays to the right');
  const east = planFromVideo({ ...brief, stage: { wall: 'east' } }, filmed, null);
  assert.deepEqual([east.plan.hall.size.width, east.plan.hall.size.length], [12, 8]);
  assert.ok(east.filmed[1][0][2] < east.filmed[0][0][2], 'stage east: walking east goes towards the stage');
});
