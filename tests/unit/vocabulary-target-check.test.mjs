import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  checkVocabularyTarget,
  oneSentenceGuidance,
  repairVocabularyTarget,
  targetExample,
  targetFeedbackMessage,
} from '../../lib/curriculum/vocabulary-target-check.mjs';
import {
  specificWritingTip,
  writingCapitalisationNote,
} from '../../lib/curriculum/answer-feedback.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const bank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));
const items = bank.weeks.flatMap((week) => week.yourSentence);

const check = (id, answer) => {
  const item = items.find((entry) => entry.id === id);
  return checkVocabularyTarget({ id, onTargetWhen: item.onTargetWhen, answer, model: item.model });
};

test('every authored model answer satisfies the observable onTargetWhen check', () => {
  for (const item of items) {
    // Do not pass `model`: the model-answer shortcut must not be what makes
    // this pass. The observable check itself has to recognise the target.
    const result = checkVocabularyTarget({
      id: item.id,
      onTargetWhen: item.onTargetWhen,
      answer: item.model,
    });
    assert.equal(result.checked, true, item.id);
    assert.equal(result.met, true, `${item.id}: ${result.missing.join(', ')}`);
  }
});

test('every yourSentence item rejects an answer that is missing its target', () => {
  const missingTarget = {
    'V1-S1': 'It was difficult at first, but I kept trying.',
    'V1-S2': 'I made an important decision last year.',
    'V2-S1': 'I will take an English exam in June.',
    'V2-S2': 'I am excited about visiting my cousins in May.',
    'V3-S1': 'We should clean the kitchen every Saturday.',
    'V3-S2': 'I like my neighbours and we often chat.',
    'V4-S1': 'People sell fresh fish at the local market every morning.',
    'V4-S2': 'People in my town are friendly and welcoming.',
  };
  for (const item of items) {
    const result = checkVocabularyTarget({
      id: item.id,
      onTargetWhen: item.onTargetWhen,
      answer: missingTarget[item.id],
    });
    assert.equal(result.checked, true, item.id);
    assert.equal(result.met, false, `${item.id} should need its target language`);
    assert.ok(result.missing.length > 0, `${item.id} should name what is missing`);
  }
});

test('the V3-S1 target check names the forms that are present and missing', () => {
  const answer = 'we should all cook. we have to make house rules';
  const result = check('V3-S1', answer);
  assert.equal(result.met, false);
  assert.deepEqual(Array.from(result.praise), ['should', 'have to']);
  assert.deepEqual(Array.from(result.missing), ['arrange or routine']);
  assert.equal(
    targetFeedbackMessage(result, targetExample('V3-S1', '')),
    'Good: you used should and have to correctly. Now add arrange or routine, e.g. We should arrange a time to cook together.',
  );
  assert.equal(
    oneSentenceGuidance(result),
    'The task asks for one sentence. Choose your best one and add arrange or routine.',
  );
});

test('contracted and full future forms both meet the V2-S1 target', () => {
  for (const answer of [
    "I'm going to save money for a holiday.",
    'We are going to save money for a holiday.',
    'I intend to take an English exam in June.',
  ]) {
    assert.equal(check('V2-S1', answer).met, true, answer);
  }
  for (const answer of ['I am going to London.', 'I intend to taking a break.']) {
    assert.equal(check('V2-S1', answer).met, false, answer);
  }
});

test('a wrong modal is a form problem and can be repaired without changing the idea', () => {
  for (const answer of [
    'We must arrange a cleaning routine.',
    'We would arrange a cleaning routine.',
    'We should to arrange a cleaning routine.',
    'We should arranging a cleaning routine.',
  ]) {
    const result = check('V3-S1', answer);
    assert.equal(result.met, false, answer);
    assert.equal(result.needsAiCorrection, true, answer);
    assert.equal(repairVocabularyTarget({ id: 'V3-S1', answer }), 'We should arrange a cleaning routine.');
  }
});

test('capitalisation is a note only, never a verdict', () => {
  assert.equal(
    writingCapitalisationNote('we should all cook. we have to make house rules'),
    'Remember: start each sentence with a capital letter.',
  );
  assert.equal(writingCapitalisationNote('We should arrange a cleaning routine.'), null);
  assert.equal(writingCapitalisationNote('I should arrange a cleaning routine.'), null);
});

test('generic AI advice is removed when it does not describe the answer', () => {
  const answer = 'We should arrange a cleaning routine.';
  assert.equal(specificWritingTip('Keep it short.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Read your sentence again.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Good job!', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Check your spelling.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Make your sentence better.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Check your grammar.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Make sure it is correct.', { answer, corrected: answer }), '');
  assert.equal(specificWritingTip('Use appropriate vocabulary.', { answer, corrected: answer }), '');
  assert.equal(
    specificWritingTip('Use arrange or routine.', { answer, corrected: answer, targetTerms: ['arrange', 'routine'] }),
    'Use arrange or routine.',
  );
  assert.equal(
    specificWritingTip('Keep it short.', { answer: `We ${'really '.repeat(20)}should arrange a cleaning routine.`, corrected: answer }),
    'Keep it short.',
  );
});

test('the personal writing card uses Nearly, a word-level correction, and no corrected-sentence label', () => {
  const source = read('components/b1b2/PersonalSentenceBox.tsx');
  assert.match(source, /Nearly/);
  assert.match(source, /Your answer → Better/);
  assert.match(source, /✓ Your sentence is correct\./);
  assert.match(source, /writingCapitalisationNote/);
  assert.equal(
    writingCapitalisationNote('we should arrange a cleaning routine.'),
    'Remember: start each sentence with a capital letter.',
  );
  assert.doesNotMatch(source, /Corrected sentence/);
  assert.doesNotMatch(source, /Corrected version/);
});
