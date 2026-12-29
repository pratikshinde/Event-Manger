import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
const { readPhotos, photosInHall } = await load('planner/photos.ts');

const good = { image: 'data:image/jpeg;base64,AAAA', pos: [1, 1.5, 2], forward: [0, 0, -1], up: [0, 1, 0], fov: 50 };

test('only pictures held in the file itself get through', () => {
  const read = readPhotos([good, { ...good, image: 'https://example.com/a.jpg' }, { ...good, pos: [1, 2] }, null]);
  assert.equal(read.length, 1);
});

test('camera places are moved into the drawn room and turned with it', () => {
  const filmed = [[[0, 1.5, 0], [0, 1.5, -4]], [[2, 1.5, 4], [2, 1.5, 0]]];
  assert.deepEqual(photosInHall([good], filmed, 0)[0].pos, [0, 1.5, 0]);
  const turned = photosInHall([{ ...good, pos: [3, 1.5, 2] }], filmed, 90)[0];
  assert.deepEqual(turned.pos.map((v) => v + 0), [0, 1.5, -2]);
});
