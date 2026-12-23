import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, fakeCanvas, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { CATEGORIES, allDecor, defaultParams } = await load('decor/registry.ts');

const item = (type) => ({ id: 't', typeId: type.id, pos: [0, 0], rotY: 0, span: [...type.defaultSpan], params: defaultParams(type) });

fakeCanvas();

test('the catalogue is complete', () => {
  assert.ok(allDecor().length >= 45, `only ${allDecor().length} decor types`);
  for (const c of CATEGORIES) assert.ok(allDecor().some((t) => t.category === c), `nothing under ${c}`);
});

test('every decor type has sensible settings', () => {
  for (const t of allDecor()) {
    assert.ok(CATEGORIES.includes(t.category), `${t.id}: unknown category`);
    for (const p of t.params) {
      if (p.kind === 'number') assert.ok(p.default >= p.min && p.default <= p.max, `${t.id}.${p.key}: default outside its limits`);
      if (p.kind === 'select') assert.ok(p.options.includes(p.default), `${t.id}.${p.key}: default is not an option`);
      if (p.kind === 'color') assert.match(p.default, /^#[0-9a-f]{6}$/i, `${t.id}.${p.key}`);
    }
  }
});

test('every decor type can be drawn, priced and described', () => {
  for (const t of allDecor()) {
    assert.ok(t.render(item(t)), `${t.id}: draws nothing`);
    for (const line of t.quote(item(t))) assert.ok(Number.isFinite(line.amount) && line.amount >= 0, `${t.id}: bad price ${line.amount}`);
    assert.equal(typeof t.summary(item(t)), 'string', t.id);
  }
});
