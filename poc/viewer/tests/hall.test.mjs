import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loader } from './load.mjs';

const load = await loader();
const { parseHall, onWall, planToWorld, mainDoorX } = await load('venue/hall.ts');
const { DIRECTIONS, opposite, wallDirection, wallTowards } = await load('venue/compass.ts');

const size = { width: 10, length: 20, height: 4 };
const door = (fromLeft, width) => ({ type: 'door', name: 'Door', fromLeft, width, height: 2.4 });

test('the sample venue file loads', () => {
  const file = JSON.parse(readFileSync(new URL('../../../docs/sample-venue-pack/venue.json', import.meta.url), 'utf8'));
  const r = parseHall(file);
  assert.ok('hall' in r, r.error);
});

test('mistakes in a venue file are explained', () => {
  assert.match(parseHall(null).error, /not a venue file/);
  assert.match(parseHall({ size: { ...size, width: 1 } }).error, /Hall width/);
  assert.match(parseHall({ size, walls: { entrance: [door(9, 3)] } }).error, /does not fit/);
  assert.match(parseHall({ size, walls: { entrance: [door(1, 3), door(2, 3)] } }).error, /overlap/);
});

test('walls, plan positions and the main door line up', () => {
  const { hall } = parseHall({ size, walls: { entrance: [door(4, 2)] } });
  assert.deepEqual(onWall(hall, 'entrance', 0), [5, 10]);
  assert.deepEqual(onWall(hall, 'stage', 10), [5, -10]);
  assert.deepEqual(planToWorld(hall, 0, 0), [-5, 10]);
  assert.equal(mainDoorX(hall), 0);
});

test('compass directions agree with the walls', () => {
  for (const d of DIRECTIONS) assert.equal(opposite(opposite(d)), d);
  for (const bearing of [0, 90, 180, 270]) {
    for (const wall of ['stage', 'left', 'right', 'entrance']) assert.equal(wallTowards(bearing, wallDirection(bearing, wall)), wall);
  }
});
