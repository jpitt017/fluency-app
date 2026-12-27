/**
 * Task 41 · items 4 and 5: Part 3 feedback.
 *   4. "Try next time" rewrites one of the learner's own turns with the
 *      missing phrase and a correct option phrase; "One thing to try next
 *      time" is real advice, never a list of options.
 *   5. Better never turns a mishearing into a new error, and leaves an
 *      unclear word unchanged.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPart3Feedback, guardPart3Better } from '../../lib/b1b2/part3-feedback.mjs';
import { inventedOptionForms } from '../../lib/b1b2/part3-option-phrase.mjs';
import { labDiscussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';
import { WEEK2_16DEC } from '../fixtures/speaking/part3-week2-16dec.mjs';

const conversation16Dec = WEEK2_16DEC.turns.flatMap((turn, index) => [
  { role: 'user', content: turn },
  { role: 'assistant', content: WEEK2_16DEC.livePartnerReplies[index] },
]);

const rewriteOf = (feedback) => feedback.phraseLine.split('Try next time:')[1].trim();

test('item 4: the 16 Dec conversation gets a Try next time built from the learner’s own turn, with no invented word', () => {
  const feedback = buildPart3Feedback({ conversation: conversation16Dec, options: WEEK2_16DEC.options });
  const rewrite = rewriteOf(feedback);
  assert.deepEqual(inventedOptionForms(feedback.phraseLine, WEEK2_16DEC.options), []);
  assert.doesNotMatch(rewrite, /mountaining|museuming|beaching|fooding/);
  // The learner used "I think" and "So shall we go with", so the missing one is
  // "That's a good point, but", put in front of their own "but" clause.
  assert.equal(feedback.keyPhrases.find(({ phrase }) => phrase === "That's a good point, but").count, 0);
  // Task 42 · 22: the rewrite uses a turn that reacts to the partner's
  // museum suggestion, not the learner's first opinion.
  assert.equal(rewrite, '“The museum is OK, but some students think museums are boring” → “That\'s a good point, but some students think museums are boring.”');
});

test('item 4: a missing decision frame uses the learner’s suggestion as a correct option phrase', () => {
  const feedback = buildPart3Feedback({
    conversation: [
      { role: 'user', content: 'I think the mountain walk is good because we get fresh air.' },
      { role: 'assistant', content: 'That’s a good point, but it is far. What do you think?' },
      { role: 'user', content: 'Maybe we should choose mountain walk.' },
    ],
    options: WEEK2_16DEC.options,
  });
  assert.equal(rewriteOf(feedback), '“Maybe we should choose mountain walk” → “So, shall we go with the mountain walk?”');

  // No suggestion of their own: the turn that names an option is rewritten.
  const named = buildPart3Feedback({
    conversation: [{ role: 'user', content: 'I think the food market is fun. That’s a good point, but it is busy.' }],
    options: WEEK2_16DEC.options,
  });
  assert.match(rewriteOf(named), /→ “So, shall we go with the food market\?”$/);
});

test('item 4: a lead-in phrase goes in front of the learner’s sentence, not in front of an option name', () => {
  const feedback = buildPart3Feedback({
    conversation: [{ role: 'user', content: 'The museum is boring for teenagers. So, shall we go with the beach? What do you think?' }],
    options: WEEK2_16DEC.options,
    keyPhrases: ['I think', 'So, shall we go with'],
  });
  assert.equal(rewriteOf(feedback), '“The museum is boring for teenagers” → “I think the museum is boring for teenagers.”');
});

test('item 4: "One thing to try next time" is real advice and never lists the options (all 32 weeks)', () => {
  const learnerTurns = [
    ['Where should we go?', 'I like the first one.'],
    ['I think it is good. What do you think?', 'Which one do you prefer?', 'So, shall we go with it?'],
    ['I think the first one is good because it is cheap. What do you think?', 'Which one do you prefer?', 'So, shall we go with it?'],
  ];
  for (let n = 1; n <= 32; n++) {
    const { options } = labDiscussAndDecideForWeek(n);
    for (const turns of learnerTurns) {
      const conversation = turns.flatMap((content, index) => [
        { role: 'user', content: index === 0 ? `${content} ${options[0]} or ${options[1]}?` : content },
        { role: 'assistant', content: 'I see your point, but I prefer another idea. What do you think?' },
      ]);
      const { nextStep } = buildPart3Feedback({ conversation, options });
      for (const option of options) assert.ok(!nextStep.toLowerCase().includes(option.toLowerCase()), `week ${n}: "${nextStep}" lists ${option}`);
      assert.doesNotMatch(nextStep, /You mentioned|such as|bring in another option/i, `week ${n}`);
      assert.ok(nextStep.split(/\s+/).length >= 8, `week ${n}: "${nextStep}"`);
    }
  }
});

test('item 4: the advice follows what the learner actually did', () => {
  const ask = (conversation) => buildPart3Feedback({ conversation, options: WEEK2_16DEC.options }).nextStep;
  assert.match(ask([{ role: 'user', content: 'I like the beach because it is relaxing. What about you?' }]), /check that your partner agrees/);
  assert.match(ask([{ role: 'user', content: 'I like the beach because it is relaxing. So, shall we go with the beach?' }]), /partner’s opinion/);
  assert.match(ask([
    { role: 'user', content: 'I like the beach. What do you think?' },
    { role: 'user', content: 'Which one do you like? So, shall we go with the beach?' },
  ]), /Give a reason/);
  assert.match(ask([
    { role: 'user', content: 'I like the beach because it is sunny. What do you think about the museum?' },
    { role: 'user', content: 'Which one do you like? So, shall we go with the beach?' },
  ]), /better than/);
});

test('item 5: "beet going" stays as the learner said it; Better never becomes "being going"', () => {
  const better = {
    text: 'I think the historic town is being going for everyone because it has old streets.',
    changes: [
      { before: 'is beet going', after: 'is being going', reason: 'verb form' },
      { before: 'it have old streets', after: 'it has old streets', reason: 'agreement' },
    ],
  };
  const { wordsToBetter, dropped } = guardPart3Better(better);
  assert.deepEqual(dropped, [{ before: 'is beet going', after: 'is being going' }]);
  assert.equal(wordsToBetter.text, 'I think the historic town is beet going for everyone because it has old streets.');
  assert.deepEqual(wordsToBetter.changes.map((change) => change.after), ['it has old streets'], 'the other confident correction is still shown');
});

test('item 5: a word Whisper heard with low confidence is left unchanged; clear corrections stay', () => {
  const better = {
    text: 'We can go to the good market. I agree with you.',
    changes: [
      { before: 'the fooled market', after: 'the good market' },
      { before: 'I am agree', after: 'I agree' },
    ],
  };
  const { wordsToBetter, dropped } = guardPart3Better(better, { unclearWords: ['fooled'] });
  assert.equal(dropped.length, 1);
  assert.equal(wordsToBetter.text, 'We can go to the fooled market. I agree with you.');
  // Nothing unclear and nothing wrong: every change is kept.
  assert.deepEqual(guardPart3Better(better).dropped, []);
  assert.equal(guardPart3Better(null).wordsToBetter, null);
});

test('item 5: the evaluate route applies the guard to Part 3 only, with Whisper’s low-confidence words', () => {
  const route = readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8');
  assert.match(route, /if \(includeInteractive && validated\.wordsToBetter\) \{/);
  assert.match(route, /entry\.probability < LOW_CONFIDENCE/);
  assert.match(route, /guardPart3Better\(validated\.wordsToBetter, \{ unclearWords \}\)/);
});
