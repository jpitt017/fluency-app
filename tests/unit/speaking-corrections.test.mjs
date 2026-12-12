import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAllCorrections,
  detectUsedFixes,
  pickRerecordSentence,
  rankTryTwoFixes,
} from '../../lib/b1b2/speaking-corrections.mjs';

/**
 * Week 2 fixture (syllabus mainGrammar: "Future forms"): a transcript with
 * six real errors. Every correction keeps the learner's own words and changes
 * as little as possible.
 */
// Week 2 syllabus mainGrammar.
const WEEK_GRAMMAR = 'Future forms';
const TRANSCRIPT =
  'Next year I am go to Spain. I have went twice before. I will travelled to France last summer. It was more better than my friend say. We should to visit my family too.';

const CORRECTIONS = [
  {
    original: 'I am go',
    corrected_sentence: 'I am going',
    error_category: 'tense',
    explanation: 'Use the present continuous for a fixed future plan: I am going.',
    severity: 'moderate',
  },
  {
    original: 'I have went twice before',
    corrected_sentence: "I've been there twice before",
    error_category: 'tense',
    explanation: 'Use been for completed visits; gone means the person is still away.',
    severity: 'moderate',
  },
  {
    original: 'will travelled',
    corrected_sentence: 'travelled',
    error_category: 'tense',
    explanation: 'Use the past simple for finished past time; will travelled is not English.',
    severity: 'major',
  },
  {
    original: 'more better',
    corrected_sentence: 'better',
    error_category: 'comparative',
    explanation: 'Use better for the comparative, not more better.',
    severity: 'moderate',
  },
  {
    original: 'friend say',
    corrected_sentence: 'friend says',
    error_category: 'subject_verb',
    explanation: 'Use says after my friend: third person singular takes -s.',
    severity: 'moderate',
  },
  {
    original: 'should to visit',
    corrected_sentence: 'should visit',
    error_category: 'modal_verb',
    explanation: 'Use should visit without to after the modal verb.',
    severity: 'moderate',
  },
];

test('word-sized fixes never alter matching letters inside other words', () => {
  const source = 'Tourists visit cities in Europe is crowded.';
  const out = applyAllCorrections(source, [{ original: 'is', corrected_sentence: 'are', explanation: 'Use are with a plural subject.' }]);
  assert.equal(out.text, 'Tourists visit cities in Europe are crowded.');
  assert.equal(out.changes.length, 1);
  assert.equal(applyAllCorrections('Tourists visit cities.', [{ original: 'is', corrected_sentence: 'are' }]).text, null);
  assert.equal(applyAllCorrections('The city is busy. The coast is quiet.', [{ original: 'is', corrected_sentence: 'are' }]).text, null, 'an ambiguous short source is not applied everywhere');
});

test('a Week 2 transcript with six errors is fully corrected, keeping the learner’s words', () => {
  const applied = applyAllCorrections(TRANSCRIPT, CORRECTIONS);
  assert.equal(applied.missing.length, 0);
  assert.equal(
    applied.text,
    "Next year I am going to Spain. I've been there twice before. I travelled to France last summer. It was better than my friend says. We should visit my family too.",
  );
  // Every change is the learner's words → the corrected words, minimal edits only.
  assert.equal(applied.changes.length, 6);
  for (const change of applied.changes) {
    assert.ok(TRANSCRIPT.includes(change.before), `original kept from the transcript: ${change.before}`);
    assert.ok(change.after.trim().length > 0, 'each change carries the corrected words');
    assert.ok(change.reason.trim().length > 0, 'each change carries a B1 reason');
  }
  // None of the error strings survive as errors (word-boundary check so
  // "I am go" is not counted inside "I am going").
  for (const error of ['have went', 'will travelled', 'more better', 'should to visit']) {
    assert.equal(new RegExp(`\\b${error}\\b`).test(applied.text), false, `${error} must be gone`);
  }
  assert.equal(/\bam go\b(?!ing)/.test(applied.text), false, 'I am go must be gone');
  assert.equal(/\bfriend say\b(?!s)/.test(applied.text), false, 'friend say must be gone');
});

test('overlapping compatible corrections are merged without hiding Better', () => {
  const out = applyAllCorrections('It is more better travel by train.', [
    { original: 'more better', corrected_sentence: 'better', explanation: 'Use better on its own.' },
    { original: 'better travel', corrected_sentence: 'better to travel', explanation: 'Use to before travel.' },
  ]);
  assert.equal(out.text, 'It is better to travel by train.');
  assert.deepEqual(out.missing, []);
  assert.equal(out.changes.length, 1);
  assert.equal(out.changes[0].before, 'more better travel');
  assert.equal(out.changes[0].after, 'better to travel');
});

test('conflicting overlaps keep a usable version and identify the omitted edit', () => {
  const out = applyAllCorrections('They are finish now.', [
    { original: 'are finish', corrected_sentence: 'are finishing', explanation: 'Use the continuous.' },
    { original: 'finish now', corrected_sentence: 'finished now', explanation: 'Use the past.' },
  ]);
  assert.ok(out.text);
  assert.equal(out.missing.length, 1);
});

test('a correction that cannot be applied exactly drops the whole corrected version', () => {
  const applied = applyAllCorrections(TRANSCRIPT, [
    ...CORRECTIONS,
    {
      original: 'words the learner never said',
      corrected_sentence: 'words the learner never said either',
      error_category: 'tense',
      explanation: 'This original is not in the transcript at all.',
      severity: 'moderate',
    },
  ]);
  assert.equal(applied.text, null);
});

test('try-2 fixes rank meaning-changing errors before this week’s grammar', () => {
  const ranked = rankTryTwoFixes(CORRECTIONS, { weekGrammar: WEEK_GRAMMAR });
  assert.equal(ranked.length, 3);
  // Task 34c · A2: meaning-changing errors lead, in the learner's order
  // ("will travelled" is major; "friend say" and "should to visit" are
  // meaning-changing categories). The week's grammar ("I am go", future forms)
  // comes next, after every decided meaning error.
  assert.equal(ranked[0].before, 'will travelled');
  assert.equal(ranked[1].before, 'friend say');
  // The week's grammar is kept in the top three after the meaning errors.
  assert.equal(ranked[2].before, 'I am go');
  assert.equal(
    rankTryTwoFixes(CORRECTIONS, { weekGrammar: WEEK_GRAMMAR, limit: 6 }).findIndex((fix) => fix.before === 'I am go'),
    3,
    'with room for every fix, the week-grammar fix still follows the meaning errors',
  );
  for (const fix of ranked) {
    assert.ok(fix.before.trim().length > 0);
    assert.ok(fix.after.trim().length > 0);
    assert.equal(fix.reason.includes('\n'), false, 'one plain B1 sentence of reason');
  }
  // The ranking is stable and capped at three even with a bigger list.
  assert.equal(rankTryTwoFixes(CORRECTIONS, { weekGrammar: WEEK_GRAMMAR, limit: 2 }).length, 2);
  assert.deepEqual(
    rankTryTwoFixes(CORRECTIONS, { weekGrammar: WEEK_GRAMMAR }).map((fix) => fix.before),
    rankTryTwoFixes(CORRECTIONS, { weekGrammar: WEEK_GRAMMAR }).map((fix) => fix.before),
  );
});

test('try-2 credit is only claimed when the transcript really shows the fix', () => {
  const fixes = [
    { before: 'I am go', after: 'I am going', reason: 'Use the present continuous.' },
    { before: 'more better', after: 'better', reason: 'Use better.' },
    { before: 'friend say', after: 'friend says', reason: 'Use says.' },
    { before: 'should to visit', after: 'should visit', reason: 'Use should visit.' },
  ];
  const [went, comparative, subjectVerb, untouched] = detectUsedFixes(
    'Next year I am going to Spain. It was better than my friend says. We should to visit my family too.',
    fixes,
  );
  // Fixed: the corrected words are there and the originals are not — even
  // when the original is a prefix of the correction ("I am go" → "I am going").
  assert.equal(went.used, true);
  assert.equal(comparative.used, true);
  assert.equal(subjectVerb.used, true);
  // Still present: reported as not fixed, never as a ✓.
  assert.equal(untouched.used, false);
  // Nothing to judge: neither the original nor the correction appears.
  const [unknown] = detectUsedFixes('I talked about other things.', [
    { before: 'will travelled', after: 'travelled', reason: 'Use the past simple.' },
  ]);
  assert.equal(unknown.used, null);
  // No fixes at all → no claims.
  assert.deepEqual(detectUsedFixes('Anything.', []), []);
});

test('the sentence to re-record is the first fix’s sentence, with a sensible fallback', () => {
  const fixes = [{ before: 'more better', after: 'better', reason: 'Use better.' }];
  assert.equal(
    pickRerecordSentence(TRANSCRIPT, fixes),
    'It was more better than my friend say.',
  );
  // Without a fix the longest usable sentence is the practice sentence.
  assert.equal(pickRerecordSentence(TRANSCRIPT, []), 'I will travelled to France last summer.');
  assert.equal(pickRerecordSentence('Hi.', fixes), null);
  assert.equal(pickRerecordSentence('', fixes), null);
});

test('nested proposals cannot duplicate text or combine incompatible alternatives', () => {
  const cases = [
    ['My goal is run half marathon in spring and do more stamina.', [
      ['My goal is run half marathon in spring and do more stamina', 'My goal is to run a half marathon in spring and build more stamina'],
      ['goal is run', 'goal is to run'],
    ], 'My goal is to run a half marathon in spring and build more stamina.'],
    ["we don't have nowhere to go", [
      ["we don't have nowhere to go", 'there is nowhere to go'],
      ["don't have nowhere", "don't have anywhere"],
    ], 'there is nowhere to go'],
  ];
  for (const [source, edits, expected] of cases) {
    const result = applyAllCorrections(source, edits.map(([original, corrected_sentence]) => ({ original, corrected_sentence })));
    assert.equal(result.text, expected);
  }
});

test('equivalent insertions anchored either side of whitespace apply only once', () => {
  const text = 'popular because social media matters.';
  const corrections = [
    { original: 'because social media', corrected_sentence: 'because of social media' },
    { original: 'popular because', corrected_sentence: 'popular because of' },
  ];
  assert.equal(applyAllCorrections(text, corrections).text, 'popular because of social media matters.');
});
