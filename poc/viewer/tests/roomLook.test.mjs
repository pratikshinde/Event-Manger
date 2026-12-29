import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
const { readLook, hallFromLook } = await load('planner/roomLook.ts');
const { parseHall } = await load('venue/hall.ts');

const look = readLook({
  wallColor: '#d0d0d0', floor: 'checker', pillarColor: 'navy',
  walls: {
    north: [{ kind: 'door', at: -1, width: 1.8, color: '#8a2e36' }, { kind: 'window', at: 1, width: 1.4 }, { kind: 'door', at: -0.9, width: 1 }],
    east: [{ kind: 'stairs', at: 0, width: 1.2 }, { kind: 'pillar', at: 1, width: 0.4 }],
    west: [{ kind: 'table', at: 30, width: 1.5 }, { kind: 'nonsense', at: 'x', width: 2 }],
  },
});
const size = { width: 8, length: 9, height: 4 };

test('what was seen is put on the wall it was seen on', () => {
  const hall = hallFromLook(size, 0, look);
  assert.deepEqual(hall.walls.stage.map((o) => [o.type, o.fromLeft]), [['door', 2.1], ['window', 4.3]], 'the overlapping door is dropped');
  assert.equal(hall.fixtures.find((f) => f.type === 'stairs').wall, 'right');
  assert.equal(hall.pillars.length, 1);
  assert.equal(hall.pillarColor, undefined, 'not a colour');
  assert.equal(hall.floor, 'checker');
});

test('the side never filmed is made up, and there is a way in', () => {
  const hall = hallFromLook(size, 0, look);
  assert.deepEqual(look.imagined, ['south']);
  assert.ok(hall.walls.entrance.some((o) => o.type === 'door'));
  assert.ok(parseHall(JSON.parse(JSON.stringify(hall))).hall, parseHall(hall).error);
});

test('a turned hall is still a proper hall', () => {
  for (const bearing of [90, 180, 270]) {
    const read = parseHall(JSON.parse(JSON.stringify(hallFromLook(size, bearing, look))));
    assert.ok(read.hall, read.error);
  }
});

test('pictures from the video go on their wall, and only real pictures', () => {
  const tex = 'data:image/jpeg;base64,AAAA';
  const seen = readLook({
    walls: {
      north: [{ kind: 'door', at: -1, width: 1.2, photo: tex }, { kind: 'painting', at: 1, width: 0.6, bottom: 2, top: 2.6, photo: tex }, { kind: 'sign', at: 2.5, width: 1, photo: 'https://example.com/x.jpg' }],
      west: [{ kind: 'grille', at: 0, width: 3, bottom: 1.2, top: 3.4 }],
    },
  });
  const hall = hallFromLook(size, 0, seen);
  assert.equal(hall.photos.length, 2);
  const slats = hall.walls.left[0];
  assert.deepEqual([slats.style, slats.sill, slats.height], ['grille', 1.2, 2.2]);
  assert.equal(parseHall(JSON.parse(JSON.stringify(hall))).hall.photos.length, 2);
});
