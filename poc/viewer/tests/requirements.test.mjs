import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
const { answersFrom, scriptOf } = await load('agent/requirements.ts');
const { questionsFor, nextQuestion } = await load('planner/questions.ts');
const ask = (id, so_far = {}) => questionsFor(so_far).find((q) => q.id === id);

test('one sentence answers several questions, and they are not asked again', () => {
  const got = answersFrom({ event: 'Birthday', guests: 80, stage: 'jhoola', stage_side: 'left', theme: 'Pink & white', area: '15 x 15 feet', balloons: [] }, ask('event'), {});
  assert.equal(got.event, 'Birthday');
  assert.deepEqual(got.stage, { type: 'jhoola', wall: 'west' });
  assert.deepEqual(got.hall, { width: 4.6, length: 4.6, height: 3 });
  assert.equal('balloons' in got, false, 'an empty list is not an answer');
  assert.equal(nextQuestion(got, {}).id, 'venue');
});

test('no and you-decide answer the question asked; made-up values are dropped', () => {
  assert.deepEqual(answersFrom({ none_wanted: true }, ask('balloons'), {}).balloons, []);
  assert.ok(answersFrom({ usual: true }, ask('seating', { event: 'Wedding' }), { event: 'Wedding' }).seating);
  assert.deepEqual(answersFrom({ event: 'Funeral', theme: '__proto__', guests: -3, stage: 'throne' }, ask('guests'), {}), {});
});

test('the script a message is written in is noticed', () => {
  assert.equal(scriptOf('ಜೋಕಾಲಿ ಬೇಕು'), 'kn');
  assert.equal(scriptOf('झूला चाहिए'), 'hi');
  assert.equal(scriptOf('jhoola chahiye'), null);
});
