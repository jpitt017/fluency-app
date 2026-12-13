import test from 'node:test';
import assert from 'node:assert/strict';
import { hasObviousLeftoverError, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { pickPracticeSentence } from '../../lib/b1b2/speaking-corrections.mjs';

/**
 * A3/A4 (34e live retest): no half-fixes. A correction that leaves the week's
 * structure wrong in the same clause (e.g. since→for but the verb still
 * present simple) is rejected, and the "Record this sentence again" model
 * never uses a half-fixed / still-wrong sentence.
 */

test('A3: F17 half-fix (since→for only) is an obvious leftover error', () => {
  assert.equal(hasObviousLeftoverError('I live in Barcelona for two years.'), true);
  // The original is also wrong.
  assert.equal(hasObviousLeftoverError('I live in Barcelona since two years.'), true);
  // Present continuous + for is also a half-fix.
  assert.equal(hasObviousLeftoverError("Since then, I am living here for one year."), true);
  // A correct present perfect is not flagged.
  assert.equal(hasObviousLeftoverError("I've lived in Barcelona for two years."), false);
  assert.equal(hasObviousLeftoverError('I have been living here for a year.'), false);
});

test('A3: no false positives on habitual present simple / correct forms', () => {
  assert.equal(hasObviousLeftoverError('I study English for an hour every day.'), false);
  assert.equal(hasObviousLeftoverError('I work for a big company.'), false);
  assert.equal(hasObviousLeftoverError('I wait for two hours every day.'), false);
  assert.equal(hasObviousLeftoverError('I live here for a long time every summer.'), false);
  assert.equal(hasObviousLeftoverError('We work here since 2020.'), true); // real error
  assert.equal(hasObviousLeftoverError('She lives in Madrid for three months.'), true); // real error
});

test('A3: the since→for swap is dropped when the clause is still wrong (half-fix)', () => {
  const transcript = 'I live in Barcelona since two years. I like it here.';
  const reason = speakingCorrectionDropReason(
    {
      original: 'since two years',
      corrected_sentence: 'for two years',
      error_category: 'tense',
      explanation: 'Use for with a period of time.',
    },
    transcript,
  );
  assert.equal(reason, 'half_fix_leftover');
});

test('A3: a full whole-clause correction is not dropped as a half-fix', () => {
  const transcript = 'I live in Barcelona since two years. I like it here.';
  const reason = speakingCorrectionDropReason(
    {
      original: 'I live in Barcelona since two years',
      corrected_sentence: "I've lived in Barcelona for two years",
      error_category: 'tense',
      explanation: 'Use the present perfect with for or since.',
    },
    transcript,
  );
  assert.notEqual(reason, 'half_fix_leftover');
});

test('A4: "Record this sentence again" never uses a half-fixed or still-wrong sentence', () => {
  const transcript = 'I live in Barcelona since two years. I like it here.';
  // A half-fixed better text (only since→for) must not produce a practice model.
  const halfFixedBetter = 'I live in Barcelona for two years. I like it here.';
  const practice = pickPracticeSentence(
    transcript,
    halfFixedBetter,
    [{ before: 'since two years', after: 'for two years' }],
    { isClean: (text) => !hasObviousLeftoverError(text) },
  );
  assert.equal(practice, null);

  // A fully corrected sentence is fine.
  const fullBetter = "I've lived in Barcelona for two years. I like it here.";
  const ok = pickPracticeSentence(
    transcript,
    fullBetter,
    [{ before: 'I live in Barcelona since two years', after: "I've lived in Barcelona for two years" }],
    { isClean: (text) => !hasObviousLeftoverError(text) },
  );
  assert.ok(ok);
  assert.match(ok.corrected, /I've lived/);
});
