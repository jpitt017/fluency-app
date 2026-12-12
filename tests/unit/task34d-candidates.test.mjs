import test from 'node:test';
import assert from 'node:assert/strict';
import { findWeekGrammarCandidates, candidateChecklist } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarCheckPrompt } from '../../lib/b1b2/week-grammar-pass.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import { speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { checkMainPoint, selectCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { weekGrammarNextStep } from '../../lib/b1b2/feedback-display.mjs';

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
  const text = 'We would, eating dinner. My mum was cook for us. I live here for two years. I never lived alone before. You should to visit.';
  const found = spans(text, 1);
  for (const phrase of ['would, eating', 'was cook for', 'i live here for two years', 'i never lived alone before', 'should to visit']) {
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

test('B3: correct week structures are rejected by both speaking and writing guards', () => {
  for (const [source, before, after] of [
    ['It was built in 1500.', 'It was built in 1500', 'It built in 1500'],
    ['The festival is held in August.', 'is held in August', 'holds in August'],
    ["I've lived here for two years.", "I've lived here for two years", 'I live here for two years'],
  ]) {
    const candidate = { original: before, corrected_sentence: after, explanation: 'Use this form.', error_category: 'tense', severity: 'moderate' };
    assert.equal(speakingCorrectionDropReason(candidate, source), 'week_structure_correct', before);
    assert.equal(checkMainPoint(candidate, { learnerText: source }).reason, 'week_structure_correct', before);
  }
});

test('B3: independent verifier still judges every candidate edit', async () => {
  const edits = [{ original: 'was construct', corrected_sentence: 'was constructed' }];
  const result = await verifySelectedEdits(async () => ({
    choices: [{ message: { content: JSON.stringify({ edits: [{ id: 0, original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' }] }) } }],
    usage: {},
  }), 'The church was construct in 1500.', edits);
  assert.deepEqual(result.accepted, []);
  assert.equal(result.decisions[0].verdict, 'original_correct');
});

test('B3: authored atomic grammar still needs a correct, meaning-preserving verifier result', async () => {
  const edit = [{ original: 'was build', corrected_sentence: 'was built' }];
  const verdict = (corrected_correct, same_meaning) => async () => ({
    choices: [{ message: { content: JSON.stringify({ edits: [{ id: 0, original_correct: 'yes', corrected_correct, same_meaning }] }) } }], usage: {},
  });
  assert.deepEqual((await verifySelectedEdits(verdict('yes', 'yes'), 'It was build here.', edit)).accepted, edit);
  assert.deepEqual((await verifySelectedEdits(verdict('no', 'yes'), 'It was build here.', edit)).accepted, []);
  assert.deepEqual((await verifySelectedEdits(verdict('yes', 'no'), 'It was build here.', edit)).accepted, []);
});

test('B4: finder-backed week grammar ranks after meaning even with a generic category', () => {
  const corrections = [
    { original: 'friend say', corrected_sentence: 'friend says', error_category: 'subject_verb', severity: 'major', explanation: 'Use says.' },
    { original: 'in the coast', corrected_sentence: 'on the coast', error_category: 'preposition', severity: 'moderate', explanation: 'Use on.' },
    { original: 'was build', corrected_sentence: 'was built', error_category: 'other', severity: 'moderate', explanation: 'Use the past participle.' },
  ];
  const ranked = rankTryTwoFixes(corrections, { weekGrammar: 'Passive voice', weekGrammarCandidates: ['was build'] });
  assert.deepEqual(ranked.map((fix) => fix.before), ['friend say', 'was build', 'in the coast']);
});

test('B4: writing Fix these also ranks finder-backed grammar after meaning', () => {
  const learnerText = 'My friend say it was build in 1500 and it stands in the coast.';
  const raw = [
    { original: 'My friend say', corrected_sentence: 'My friend says', error_category: 'subject_verb', severity: 'major', explanation: 'Use says for he or she.' },
    { original: 'in the coast', corrected_sentence: 'on the coast', error_category: 'preposition', severity: 'moderate', explanation: 'Use on the coast.' },
    { original: 'was build', corrected_sentence: 'was built', error_category: 'other', severity: 'moderate', explanation: 'Use the past participle built.' },
  ];
  const selected = selectCorrections(raw, { learnerText, candidateSpans: ['was build'], limit: 3 });
  assert.deepEqual(selected.accepted.map((item) => item.original), ['My friend say', 'was build', 'in the coast']);
});

test('B4: next-time coaching names the structure with the learner example', () => {
  assert.equal(
    weekGrammarNextStep('Passive voice', { after: 'was built' }),
    'Practise Passive voice again with your example: “was built”.',
  );
  assert.equal(weekGrammarNextStep('', { after: 'was built' }), '');
});
