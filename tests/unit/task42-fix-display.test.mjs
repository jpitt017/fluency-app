// Task 42 · Part D: what the learner reads in "Fix these".
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixChangeKey, rankTryTwoFixes, sameFixSpan } from '../../lib/b1b2/speaking-corrections.mjs';

const fix = (original, corrected_sentence, explanation = 'Use the right form here.') => ({ original, corrected_sentence, explanation });

test('item 13: the change key ignores shared context', () => {
  assert.equal(fixChangeKey('to help she', 'to help her'), fixChangeKey('help she', 'help her'));
  assert.notEqual(fixChangeKey('help she', 'help her'), fixChangeKey('put it in', 'put them in'));
});

test('item 13 (Week 3, F28): one row per change, shortest context kept', () => {
  const ranked = rankTryTwoFixes([
    fix("You don't have come to the kitchen", "You don't have to come to the kitchen"),
    fix("don't have come", "don't have to come"),
    fix('in night', 'at night'),
  ]);
  assert.deepEqual(ranked.map((item) => item.before), ["don't have come", 'in night']);
});

test('item 13 (Week 1, F27): a duplicate never pushes a different fix out of the top three', () => {
  const ranked = rankTryTwoFixes([
    fix('so I want to help she', 'so I want to help her'),
    fix('help she', 'help her'),
    fix('put it', 'put them'),
    fix('wanted that we listen', 'wanted us to listen'),
  ]);
  assert.equal(ranked.length, 3);
  assert.deepEqual(ranked.map((item) => item.before), ['help she', 'put it', 'wanted that we listen']);
});

test('item 13 (Week 4, F30): must to follow is listed once', () => {
  const ranked = rankTryTwoFixes([
    fix('people must to follow the rules', 'people must follow the rules'),
    fix('must to follow', 'must follow'),
    fix('rules is', 'rules are'),
  ]);
  assert.equal(ranked.filter((item) => /must/.test(item.before)).length, 1);
});

test('item 13 (Week 16): the same words changed in two different places stay two fixes', () => {
  const ranked = rankTryTwoFixes([
    fix('My brother go to work', 'My brother goes to work'),
    fix('my sister go home', 'my sister goes home'),
  ]);
  assert.equal(ranked.length, 2);
});

import { distinctNextStep, explanationForFix, weekGrammarNextStep } from '../../lib/b1b2/feedback-display.mjs';
import { fixedSentenceFor } from '../../lib/b1b2/speaking-quality.mjs';

test('item 14 (Week 3): an explanation quoting another fix is replaced by one about this fix', () => {
  assert.equal(explanationForFix("Use 'at night' for times.", 'or you can', 'but you can'), 'Say "but" instead of "or" here.');
  assert.equal(explanationForFix("Use 'have to' + verb for a rule.", 'we have cleaned', 'we have to clean'), "Use 'have to' + verb for a rule.");
});

test('item 14 (Week 6, Week 10, Week 24): matching explanations are kept, empty ones are written from the change', () => {
  assert.equal(explanationForFix("After 'enjoy', use the -ing form.", 'enjoy to cook', 'enjoy cooking'), "After 'enjoy', use the -ing form.");
  assert.equal(explanationForFix('', 'many informations', 'a lot of information'), 'Say "a lot of information" instead of "many informations" here.');
  assert.equal(explanationForFix("Don't use 'for' before a verb.", 'for to save', 'to save'), "Don't use 'for' before a verb.");
  assert.equal(explanationForFix('', 'so that to save', 'so that I can save'), 'Say "I can" instead of "to" here.');
});

test('item 14: "One thing to try next time" is a full phrase from the learner\'s sentence, never one word', () => {
  assert.equal(weekGrammarNextStep('', { after: 'her' }), '');
  const transcript = 'I do this job because my mother cook, so I want to help she.';
  const corrections = [{ original: 'help she', corrected_sentence: 'help her' }, { original: 'mother cook', corrected_sentence: 'mother cooks' }];
  const sentence = fixedSentenceFor(transcript, corrections[0], corrections);
  assert.equal(sentence, 'I do this job because my mother cooks, so I want to help her.');
  assert.equal(weekGrammarNextStep('', { after: sentence }), `Try again: "${sentence}".`);
  assert.notEqual(distinctNextStep({ alternativeAfter: 'her', tips: [] }), 'Try again: "her".');
});

test('eval 50170237864: overlapping spans with the same change are one fix ("everybody feel" / "feel angry")', () => {
  assert.equal(sameFixSpan('everybody feel', 'feel angry'), true);
  assert.equal(sameFixSpan('beaches is', 'There is'), false);
  // F1 "My goal is run": both edits add "to" at the same place.
  const goal = rankTryTwoFixes([
    { original: 'goal is', corrected_sentence: 'goal is to', explanation: 'Add to after goal is.', error_category: 'grammar', severity: 'moderate' },
    { original: 'is run', corrected_sentence: 'is to run', explanation: 'Add to after goal is.', error_category: 'grammar', severity: 'moderate' },
    { original: 'beaches is', corrected_sentence: 'beaches are', explanation: 'Use are with beaches.', error_category: 'subject_verb', severity: 'moderate' },
    { original: 'There is', corrected_sentence: 'There are', explanation: 'Use are with a plural noun.', error_category: 'subject_verb', severity: 'moderate' },
  ], { limit: 3 });
  assert.deepEqual(goal.map(fix => fix.before).sort(), ['There is', 'beaches is', 'goal is']);
  const fixes = rankTryTwoFixes([
    { original: 'everybody feel', corrected_sentence: 'everybody feels', explanation: 'Use feels after everybody.', error_category: 'subject_verb', severity: 'moderate' },
    { original: 'feel angry', corrected_sentence: 'feels angry', explanation: 'Use feels after everybody.', error_category: 'subject_verb', severity: 'moderate' },
    { original: 'hours is', corrected_sentence: 'hours are', explanation: 'Use are with a plural noun.', error_category: 'subject_verb', severity: 'moderate' },
  ], { limit: 3 });
  assert.deepEqual(fixes.map(fix => fix.before), ['everybody feel', 'hours is']);
});
