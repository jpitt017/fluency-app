import test from 'node:test';
import assert from 'node:assert/strict';
import { findWeekGrammarCandidates, candidateChecklist } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarCheckPrompt } from '../../lib/b1b2/week-grammar-pass.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';

const spans = (text, week) => findWeekGrammarCandidates(text, week).map((item) => item.span.toLowerCase());

test('B2: Week 4 finders propose comparisons and passives without editing text', () => {
  const text = 'It is more quiet than Madrid. It is the most pretty area and the better city. It was build in 1500. It started in 1882 by the architect.';
  const found = spans(text, 4);
  for (const phrase of ['more quiet than', 'the most pretty', 'the better city', 'was build']) {
    assert.ok(found.includes(phrase), `${phrase}: ${JSON.stringify(found)}`);
  }
  assert.ok(found.some((span) => span.startsWith('it started in 1882 by the architect')), JSON.stringify(found));
  assert.equal(text, 'It is more quiet than Madrid. It is the most pretty area and the better city. It was build in 1500. It started in 1882 by the architect.');
});

test('B2: Week 1 finders propose past habits and perfect-aspect candidates', () => {
  const text = 'We would, eating dinner. I live here for two years. I never lived alone before. You should to visit.';
  const found = spans(text, 1);
  for (const phrase of ['would, eating', 'i live here for two years', 'i never lived alone before', 'should to visit']) {
    assert.ok(found.includes(phrase), `${phrase}: ${JSON.stringify(found)}`);
  }
});

test('B2: only week structures plus the small always-on set run', () => {
  const comparison = 'This road is more quiet than the other one.';
  assert.ok(spans(comparison, 4).includes('more quiet than'));
  assert.equal(spans(comparison, 1).includes('more quiet than'), false);
  // Modal morphology is always on.
  assert.ok(spans('You can hearing music here.', 1).includes('can hearing'));
  assert.ok(spans('You can hearing music here.', 4).includes('can hearing'));
});

test('B2: candidate checklist is sent to the narrow model prompt', () => {
  const found = findWeekGrammarCandidates('It was build in 1500.', 4);
  const checklist = candidateChecklist(found);
  const prompt = weekGrammarCheckPrompt(weekGrammarBrief(4), checklist);
  assert.deepEqual(checklist, [{ kind: 'passive participle', phrase: 'was build' }]);
  assert.match(prompt, /contains 1 deterministic candidate phrase/);
  assert.match(prompt, /Only propose changes to the listed candidate phrases/);
});
