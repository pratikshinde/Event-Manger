import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, fakeCanvas, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { allDecor, defaultParams, getDecor } = await load('decor/registry.ts');
const { quoteLines, sampleRates, totalOf, totals } = await load('pricing/rates.ts');

fakeCanvas();

const item = (typeId, span) => {
  const t = getDecor(typeId);
  return { id: typeId, typeId, pos: [0, 0], rotY: 0, span: span ?? [...t.defaultSpan], params: defaultParams(t) };
};

test('every item has a sample rate', () => {
  const rates = sampleRates();
  for (const t of allDecor()) if (t.id !== 'chairRows') assert.ok(rates[t.id] > 0, `${t.id} has no rate`);
  assert.ok(rates.chair > 0);
});

test('tables are priced by the piece and all chairs on one line', () => {
  const lines = quoteLines([item('roundTable'), item('roundTable'), item('chairRows')], { roundTable: 1000, chair: 10 });
  assert.deepEqual(lines.map((l) => [l.key, l.qty, l.amount]), [['roundTable', 2, 2000], ['chair', 86, 860]]);
});

test('lengths and areas are multiplied by their rate, and GST is added', () => {
  const rates = { redCarpet: 100, stage: 500 };
  const lines = quoteLines([item('redCarpet', [12, 0]), item('stage', [8, 5])], rates);
  assert.deepEqual(lines.map((l) => l.amount), [1200, 20000]);
  assert.deepEqual(totals(lines, 18), { subtotal: 21200, tax: 3816, total: 25016 });
  assert.equal(totalOf([item('redCarpet', [12, 0])], rates), 1200);
});
