import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
await load('decor/index.ts');
const { generatePlan, simpleHall } = await load('planner/generate.ts');
const { READY, themeAnswers } = await load('planner/themes.ts');

test('every ready theme builds with no hall, and in small, long and large halls', () => {
  const halls = [null, ...[[5, 6, 3], [10, 30, 4], [30, 45, 8]].map((s) => simpleHall('h', ...s).hall)];
  for (const { event, name } of READY)
    for (const hall of halls) {
      const plan = generatePlan(themeAnswers(event, hall), hall);
      const where = `${name} in ${hall ? `${hall.size.width} x ${hall.size.length}` : 'no hall'}`;
      assert.ok(!('error' in plan), `${where}: ${plan.error}`);
      assert.ok(plan.items.length > 3, `${where}: only ${plan.items.length} items`);
      assert.equal(plan.newHall, !hall, where);
    }
});
