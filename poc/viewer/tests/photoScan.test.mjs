import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
const { roomCentre, scanOffset } = await load('planner/photoScan.ts');

test('the middle of a scanned room is found, whatever strays lie outside it', () => {
  const points = [];
  for (let x = 1; x <= 5; x += 0.1) for (let z = -6; z <= -2; z += 0.1) points.push([x, z]);
  points.push([90, 90], [-70, -80]);
  const bytes = new ArrayBuffer(points.length * 32);
  const view = new DataView(bytes);
  points.forEach(([x, z], i) => (view.setFloat32(i * 32, x, true), view.setFloat32(i * 32 + 8, z, true)));
  const [x, z] = roomCentre(bytes);
  assert.ok(Math.abs(x - 3) < 0.15 && Math.abs(z + 4) < 0.15, `${x}, ${z}`);
});

test('the scan is moved and turned with the hall', () => {
  assert.deepEqual(scanOffset([3, -4], 0), [-3, 0, 4]);
  // turned a quarter: what was at (3, -4) is now at (-4, -3)
  assert.deepEqual(scanOffset([3, -4], 90), [4, 0, 3]);
});
