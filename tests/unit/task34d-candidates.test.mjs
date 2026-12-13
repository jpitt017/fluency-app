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
  for (const [source, before, after, expectedReason] of [
    ['It was built in 1500.', 'It was built in 1500', 'It built in 1500', 'week_structure_correct'],
    ['The festival is held in August.', 'is held in August', 'holds in August', 'week_structure_correct'],
    // A3 (34e): this "correction" also produces a present-simple + for-duration
    // leftover clause, so the more specific half-fix guard rejects it first.
    ["I've lived here for two years.", "I've lived here for two years", 'I live here for two years', 'half_fix_leftover'],
  ]) {
    const candidate = { original: before, corrected_sentence: after, explanation: 'Use this form.', error_category: 'tense', severity: 'moderate' };
    assert.equal(speakingCorrectionDropReason(candidate, source), expectedReason, before);
    // Writing guard still rejects via the week-structure guard (it does not run the A3 speaking leftover clause check).
    assert.equal(checkMainPoint(candidate, { learnerText: source }).reason, expectedReason === 'half_fix_leftover' ? 'week_structure_correct' : expectedReason, before);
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

test('B4: next-time coaching uses a whole corrected phrase, with no internal syllabus label', () => {
  // B1 (2026-12-13 retest): "One thing to try next time" must not show
  // internal syllabus labels like "Practise Passive voice…"; use a B1
  // sentence with the learner's own corrected phrase.
  assert.equal(
    weekGrammarNextStep('Passive voice', { after: 'was built' }),
    'Try again: "was built".',
  );
  // No example means no next-step sentence (never invent one from a label).
  assert.equal(weekGrammarNextStep('Passive voice', { after: '' }), '');
  assert.equal(weekGrammarNextStep('', { after: '' }), '');
});

test('B1: always-on finders see modal + irregular past, so/but contrast and past time + present verb', () => {
  const modal = spans('You can bought fresh fruit and local cheese.', 4);
  assert.ok(modal.includes('can bought'), JSON.stringify(modal));
  const contrast = spans('It is small so it has a nice balcony.', 1);
  assert.ok(contrast.includes('is small so it has'), JSON.stringify(contrast));
  const pastTime = spans('I went there last spring with my sister and we spend five days in the old town.', 4);
  assert.ok(pastTime.includes('we spend'), JSON.stringify(pastTime));
  // A past verb after the same time expression is not a candidate.
  const correct = 'Last year we spent five days in the old town and it was quiet.';
  assert.equal(spans(correct, 4).includes('we spent'), false);
  // Finders never edit text.
  const source = 'You can bought fresh fruit. It is small so it has a balcony. We spend five days there last spring.';
  spans(source, 1);
  assert.equal(source, 'You can bought fresh fruit. It is small so it has a balcony. We spend five days there last spring.');
});

test('B1: each week runs its own profile finders, not another week’s', () => {
  const text = 'If I would have known, I would have told you. I wish I can speak Japanese. The journey was more easy than I expected.';
  const week8 = findWeekGrammarCandidates(text, 8).map((item) => `${item.kind}:${item.span}`);
  assert.ok(week8.some((item) => item.startsWith('conditional:If I would')), JSON.stringify(week8));
  assert.ok(week8.some((item) => item.startsWith('wish:wish I can')), JSON.stringify(week8));
  // Week 4 has no conditional or wish structures, so its checklist never
  // carries those kinds for the same text (its own comparative finder may).
  const week4 = findWeekGrammarCandidates(text, 4).map((item) => item.kind);
  assert.equal(week4.includes('conditional'), false);
  assert.equal(week4.includes('wish'), false);
  // The mixed-review weeks (16, 32) recycle the core finders.
  const review = 'I live in this neighbourhood for three years. The old castle was damage in the storm.';
  for (const week of [16, 32]) {
    const kinds = findWeekGrammarCandidates(review, week).map((item) => item.kind);
    assert.ok(kinds.includes('present perfect'), `week ${week}: ${kinds}`);
    assert.ok(kinds.includes('passive participle'), `week ${week}: ${kinds}`);
  }
  assert.equal(findWeekGrammarCandidates(review, 4).some((item) => item.kind === 'present perfect'), false);
});

test('B1: the grammar pass prompt carries the week profiles and their corrections', () => {
  const brief = weekGrammarBrief(8);
  const checklist = candidateChecklist(findWeekGrammarCandidates('If I would have known, I would have told you.', 8));
  const prompt = weekGrammarCheckPrompt(brief, checklist);
  assert.match(prompt, /TARGET STRUCTURE PROFILES/);
  assert.match(prompt, /I wish I can speak Japanese\./);
  assert.match(prompt, /I wish I had started earlier\./);
  assert.match(prompt, /use the profile's correction/i);
  assert.match(prompt, /contains 1 deterministic candidate phrase/);
});
