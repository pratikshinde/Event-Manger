import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fakeBrowser, loader } from './load.mjs';

fakeBrowser();
const load = await loader();
const { questionsFor, nextQuestion, answerFrom , areaFrom } = await load('planner/questions.ts');

/** reply to every question, typing what is given and otherwise taking the usual choice */
function talk(said, replies) {
  const answers = {};
  const asked = [];
  for (let q; (q = nextQuestion(answers, said)); ) {
    asked.push(q.id);
    assert.ok(asked.length < 30, 'the conversation ends');
    const all = { ...said, ...answers };
    const patch = q.id in replies ? answerFrom(q, replies[q.id], all) : q.answer(q.many ? q.usual : [q.usual[0] ?? q.options[0].value], all);
    assert.ok(patch, `understood the reply to ${q.id}`);
    Object.assign(answers, patch);
  }
  return { asked, answers };
}

test('a silent video is asked everything', () => {
  const { asked, answers } = talk({}, { event: 'it is a naming ceremony', venue: 'Sri Krishna Sabha Bhavan', guests: 'around 60 people', side: 'on the left', balloons: 'arch and columns', florals: 'none', atEntrance: 'welcome board and carpet', message: 'Welcome baby Anika', catering: 'food and water', cateringSide: 'north east' });
  assert.deepEqual(asked, ['event', 'venue', 'area', 'guests', 'seating', 'stage', 'side', 'theme', 'traditional', 'florals', 'balloons', 'lights', 'atEntrance', 'message', 'catering', 'cateringSide']);
  assert.equal(answers.event, 'Naming ceremony');
  assert.equal(answers.venue, 'Sri Krishna Sabha Bhavan');
  assert.equal(answers.guests, 60);
  assert.deepEqual(answers.stage, { type: 'cradle', wall: 'west' });
  assert.deepEqual(answers.balloons, ['arch', 'columns']);
  assert.deepEqual(answers.florals, []);
  assert.deepEqual(answers.atEntrance, ['carpet', 'sign']);
  assert.equal(answers.message, 'Welcome baby Anika');
  assert.equal(answers.cateringSide, 'north-east');
});

test('what was said in the video is not asked again', () => {
  const said = { event: 'Wedding', guests: 200, stage: { wall: 'east' } };
  const { asked, answers } = talk(said, {});
  assert.ok(!asked.includes('event') && !asked.includes('guests') && !asked.includes('side'), asked.join());
  assert.deepEqual(answers.stage, { type: 'mandap', wall: 'east' });
});

test('questions that do not apply are left out', () => {
  const ids = questionsFor({ stage: { type: 'none' }, atEntrance: [], catering: [] }).map((q) => q.id);
  assert.ok(!ids.includes('side') && !ids.includes('message') && !ids.includes('cateringSide'));
});

test('a reply that names nothing is not guessed', () => {
  const stage = questionsFor({}).find((q) => q.id === 'stage');
  assert.equal(answerFrom(stage, 'something nice', {}), null);
});

test('a size typed in feet or metres is understood', () => {
  assert.equal(areaFrom('15x15 feet'), '4.6x4.6');
  assert.equal(areaFrom('our area is 15 by 20 ft'), '4.6x6.1');
  assert.equal(areaFrom('5 m x 6 m'), '5x6');
  assert.equal(areaFrom('big'), null);
});
