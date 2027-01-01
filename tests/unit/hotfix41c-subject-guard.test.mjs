import test from 'node:test';
import assert from 'node:assert/strict';
import { droppedSubject, withSubjectInSpan, withSubjectKept } from '../../lib/b1b2/subject-guard.mjs';
import { falseCorrectionReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { atomicGrammarRepairs } from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import { checkedSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections, pickPracticeSentence, rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { checkMainPoint } from '../../lib/b1b2/writing-feedback-quality.mjs';

const proposal = (original, corrected_sentence, explanation = 'Use the present perfect with for or since for something that continues now.') => ({
  original, corrected_sentence, explanation, error_category: 'tense', severity: 'moderate',
});

/* --------------------------------------------------------- the guard --- */

test('droppedSubject names a subject the replacement removes', () => {
  assert.equal(droppedSubject('I lived there since three years', 'have lived there for three years'), 'i');
  assert.equal(droppedSubject('and I know have', 'and now have'), 'i', 'F18 r1 shape');
  assert.equal(droppedSubject('She works here since 2020', 'has worked here since 2020'), 'she');
  assert.equal(droppedSubject('We know each other since school', 'known each other since school'), 'we');
  assert.equal(droppedSubject('My sister live here', 'lives here'), 'sister');
  assert.equal(droppedSubject('nobody want', 'want'), 'nobody');
  assert.equal(droppedSubject('it have', 'has'), 'it');
});

test('droppedSubject allows real corrections that keep or replace the subject', () => {
  for (const [before, after] of [
    ['I lived there since three years', "I've lived there for three years"],
    ['I lived there since three years', 'I have lived there for three years'],
    ['She works here since 2020', 'She has worked here since 2020'],
    ['My brother he works', 'My brother works'], // resumptive pronoun
    ['I I lived', 'I lived'], // repeated word
    ['nobody want', 'nobody wants'],
    ['there is many', 'there are many'],
    ['I usually am waking up', 'I usually wake up'],
    ['I like relax and preparing', 'I like relaxing and preparing'],
    ['Me and him went', 'He and I went'],
    ['If I don\'t work out', 'If it doesn\'t work out'],
    ['It was built in 1500', 'It built in 1500'],
    ['My neighbour is quieter', 'My neighbourhood is quieter'],
    ['people can use', "people can't use"],
    ['I am agree', 'I agree'],
    ['it is close of my work', 'it is close to my work'],
  ]) {
    assert.equal(droppedSubject(before, after), null, `${before} → ${after}`);
  }
});

test('withSubjectKept puts the subject back before a verb-first replacement', () => {
  assert.equal(withSubjectKept(proposal('I lived there since three years', 'have lived there for three years')).corrected_sentence,
    'I have lived there for three years');
  assert.equal(withSubjectKept(proposal('She works here since 2020', 'has worked here since 2020')).corrected_sentence,
    'She has worked here since 2020');
  assert.equal(withSubjectKept(proposal('My sister live here', 'has lived here')).corrected_sentence, 'My sister has lived here');
  // A replacement that does not start at the verb is left for the guard to reject.
  const f18 = proposal('and I know have', 'and now have');
  assert.equal(withSubjectKept(f18), f18);
  assert.equal(falseCorrectionReason('and I know have', 'and now have', 'Before, I used to living in a small town, and I know have many friends there.'), 'subject_dropped');
});

test('withSubjectInSpan widens a verb-first span to the subject the learner said', () => {
  const source = 'Right now, I live in a small flat. I lived there since three years.';
  const widened = withSubjectInSpan(proposal('lived there since three years', 'have lived there for three years'), source);
  assert.equal(widened.original, 'I lived there since three years');
  assert.equal(widened.corrected_sentence, 'I have lived there for three years');
});

/* ------------------------------------------- every route keeps the subject --- */

const SUBJECT_CASES = [
  {
    source: 'I lived there since three years.',
    proposals: [
      ['I lived there since three years', 'have lived there for three years'],
      ['I lived there since three years', 'I have lived there for three years'],
      ['I lived there since three years', "I've lived there for three years"],
      ['lived there since three years', 'have lived there for three years'],
    ],
    accepted: ["I've lived there for three years.", 'I have lived there for three years.'],
  },
  {
    source: 'Right now, I live in Barcelona. I live here since three years.',
    proposals: [
      ['I live here since three years', 'have lived here for three years'],
      ['I live here since three years', "I've lived here for three years"],
    ],
    accepted: ["Right now, I live in Barcelona. I've lived here for three years.", 'Right now, I live in Barcelona. I have lived here for three years.'],
  },
  {
    source: 'She works here since 2020.',
    proposals: [
      ['She works here since 2020', 'has worked here since 2020'],
      ['She works here since 2020', 'She has worked here since 2020'],
    ],
    accepted: ["She's worked here since 2020.", 'She has worked here since 2020.'],
  },
  {
    source: 'We know each other since school.',
    proposals: [
      ['We know each other since school', 'have known each other since school'],
      ['We know each other since school', "We've known each other since school"],
    ],
    accepted: ["We've known each other since school.", 'We have known each other since school.'],
  },
];

for (const { source, proposals, accepted } of SUBJECT_CASES) {
  for (const [before, after] of proposals) {
    test(`speaking keeps the subject: "${before}" → "${after}"`, () => {
      const fixed = checkedSpeakingCorrections(source, [proposal(before, after)]);
      const better = applyAllCorrections(source, fixed).text;
      assert.ok(accepted.includes(better), better);
      // Every kept item, Fix these entry and practice sentence keeps its subject.
      for (const item of fixed) assert.equal(droppedSubject(item.original, item.corrected_sentence), null, JSON.stringify(item));
      for (const fix of rankTryTwoFixes(fixed)) assert.equal(droppedSubject(fix.before, fix.after), null, JSON.stringify(fix));
      const changes = applyAllCorrections(source, fixed).changes;
      const practice = pickPracticeSentence(source, better, changes);
      if (practice) assert.match(practice.corrected, /^(?:Right now, )?(?:I|She|We)\b/, practice.corrected);
    });
  }
}

test('the first sentence "Right now, I live in…" stays unchanged', () => {
  const source = 'Right now, I live in Barcelona. I live here since three years.';
  const fixed = checkedSpeakingCorrections(source, [proposal('I live here since three years', 'have lived here for three years')]);
  assert.ok(applyAllCorrections(source, fixed).text.startsWith('Right now, I live in Barcelona. '));
  for (const wrong of [
    proposal('Right now, I live in Barcelona', 'Right now, have lived in Barcelona'),
    proposal('I live in Barcelona', 'live in Barcelona'),
  ]) {
    // Only our own repair of the other clause is left.
    assert.deepEqual(checkedSpeakingCorrections(source, [wrong]).map((f) => [f.original, f.corrected_sentence]),
      [['I live here since three years', 'I have lived here for three years']], `${wrong.original} → ${wrong.corrected_sentence}`);
  }
});

test('a since→for swap that leaves a past simple is a half-fix, not a repair', () => {
  const source = 'Right now, I live in a small flat near the city centre. I lived there since three years.';
  assert.equal(speakingCorrectionDropReason(proposal('since three years', 'for three years'), source), 'half_fix_leftover');
  // A past simple with for is correct English and is never rewritten.
  assert.deepEqual(atomicGrammarRepairs('I lived there for three years', "I've lived there for three years", 'I lived there for three years.'), []);
});

test('deterministic repairs never drop a subject', () => {
  // The duration rule now covers past and third-person forms, with the subject.
  assert.deepEqual(atomicGrammarRepairs('I lived there since three years', 'I have lived there for three years', 'I lived there since three years.')
    .map((item) => [item.original, item.corrected_sentence]), [['I lived there since three years', 'I have lived there for three years']]);
  assert.deepEqual(atomicGrammarRepairs('She works here since 2020', 'She has worked here since 2020', 'She works here since 2020.')
    .map((item) => [item.original, item.corrected_sentence]), [['She works here since 2020', 'She has worked here since 2020']]);
  // A subject-less model rewrite gives the atomic rule nothing to borrow.
  assert.deepEqual(atomicGrammarRepairs('I lived there since three years', 'have lived there for three years', 'I lived there since three years.'), []);
  const source = 'Yesterday, I go to a cafe, and I eat a croissant.';
  for (const item of atomicGrammarRepairs(source, 'Yesterday, I went to a cafe and ate a croissant.', source)) {
    assert.equal(droppedSubject(item.original, item.corrected_sentence), null, JSON.stringify(item));
  }
});

test('writing proposals keep their subject too', () => {
  const learnerText = 'Right now, I live in a small flat. I lived there since three years. It is quiet.';
  const kept = checkMainPoint(proposal('I lived there since three years', 'have lived there for three years'), { learnerText });
  if (kept.ok) assert.match(kept.item?.corrected_sentence ?? kept.corrected ?? JSON.stringify(kept), /\bI\b/);
  const dropped = checkMainPoint(proposal('and I know have', 'and now have'), { learnerText: 'I used to live there, and I know have many friends.' });
  assert.equal(dropped.ok, false);
  assert.equal(dropped.reason, 'subject_dropped');
});

/* ------------------------------------------------ F25 (16 Dec retest) --- */

import { F25, F25_TASK42_SPANS, f25Transcript } from '../fixtures/speaking/hotfix41c.mjs';
import { matchExpected, outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';
import { taskTips } from '../../lib/b1b2/task-tips.mjs';

test('F25: every listed span, protected phrase and tip is grounded in the transcript', () => {
  for (const [wrong] of F25.expected) assert.ok(f25Transcript.includes(wrong), wrong);
  for (const phrase of F25.mustNotChange) assert.ok(f25Transcript.includes(phrase), phrase);
  for (const span of F25_TASK42_SPANS) assert.ok(F25.expected.some(([wrong]) => wrong === span), span);
  assert.ok(taskTips(f25Transcript, { weekNumber: 1 }).some((tip) => /film/.test(tip)), 'movie → film tip');
  const better = "Right now, I live in a small flat near the city centre. I've lived there for three years. My neighbourhood is very quiet and there are many nice cafes and small shops. I really like living there because it is close to my work. At weekends I usually wake up late and then I often go shopping with my friends. Sometimes we watch a movie at home because it is cheaper than going to the cinema. On Sundays I like relaxing and preparing my clothes for the week.";
  const matched = matchExpected(better, expectedPairs(F25));
  assert.ok(matched.every((item) => item.found), JSON.stringify(matched.filter((item) => !item.found)));
  assert.deepEqual(outsideExpectedEdits(f25Transcript, better, expectedPairs(F25)), []);
  for (const phrase of F25.mustNotChange) assert.ok(better.includes(phrase), phrase);
  for (const phrase of F25.mustNotProduce) assert.ok(!better.includes(phrase), phrase);
});

test('F25: the live subject-less proposal now keeps "I" in Better, Fix these and the practice sentence', () => {
  const proposals = [
    proposal('I lived there since three years', 'have lived there for three years'),
    proposal('there is many', 'there are many', 'Use are with a plural noun: there are many cafes.'),
    proposal('close of', 'close to', 'Use close to, not close of.'),
    proposal('go to shopping', 'go shopping', 'Say go shopping, without to.'),
    proposal('more cheap', 'cheaper', 'Use cheaper as the comparative of cheap.'),
  ];
  const fixed = checkedSpeakingCorrections(f25Transcript, proposals);
  const applied = applyAllCorrections(f25Transcript, fixed);
  assert.ok(applied.text.includes('city centre. I have lived there for three years.'), applied.text);
  for (const phrase of F25.mustNotChange) assert.ok(applied.text.includes(phrase), phrase);
  for (const phrase of F25.mustNotProduce) assert.ok(!applied.text.includes(phrase), phrase);
  const fixes = rankTryTwoFixes(fixed);
  const duration = fixes.find((fix) => /since three years/.test(fix.before));
  assert.ok(duration, JSON.stringify(fixes));
  assert.equal(duration.after, 'I have lived there for three years');
  const practice = pickPracticeSentence(f25Transcript, applied.text, [{ before: 'I lived there since three years', after: 'I have lived there for three years' }]);
  assert.equal(practice.corrected, 'I have lived there for three years.');
});
