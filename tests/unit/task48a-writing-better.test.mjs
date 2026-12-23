// Task 48a · C: a refused suggestion never hides the Better text of a draft
// that needs no correction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { P1 } from '../fixtures/writing/task44.mjs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { validateWritingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { writingFeedbackDisplay } from '../../lib/b1b2/writing-revision.mjs';

const MOVE = `Dear Marta,

Thank you for your email. I'm glad that you like your new flat, and I'd love to see it.

I can visit you on Saturday morning because I don't work at weekends. Would you like me to bring anything for lunch? I could make a salad or buy some bread on the way.

See you soon,
Nuria`;
const REVIEW = `Last month I went to a small restaurant near the station with two friends. The food was simple but delicious, and the staff were friendly.

I ordered grilled fish with vegetables, which was fresh and not too expensive. The only problem was the noise, so I would choose a table outside next time.

I would recommend this restaurant to anyone who wants a relaxed meal in the city centre.`;
const HABITS = `I used to spend a lot of time on my phone, but last year I decided to change that. Now I leave it in the kitchen when I go to bed.

At first, it was difficult. However, I have slept better since I started, and I read a book almost every night.

If you want to try this, start with one evening a week. Small steps are easier than big promises.`;

/** An optional comma, an unexplained word and an invented rule: all refused. */
const TEXTS = [
  { name: 'P1', week: P1.week, text: P1.text, refused: [['In my opinion, future', 'In my opinion future'], ['many cities, young', 'many cities young'], ['quickly, and', 'quickly and']] },
  { name: 'a letter', week: 6, text: MOVE, refused: [['on Saturday morning because', 'on Saturday morning, because'], ["I'd love to see", 'I would like to see']] },
  { name: 'a review', week: 12, text: REVIEW, refused: [['simple but delicious', 'simple, but delicious'], ['with two friends', 'together with two friends']] },
  { name: 'an article', week: 20, text: HABITS, refused: [['almost every night', 'nearly every night'], ['when I go to bed', 'when I am going to bed']] },
];
const rawFor = (refused) => ({ corrections: refused.map(([original, corrected_sentence]) => ({ original, corrected_sentence, error_category: 'punctuation', explanation: 'This is better.', severity: 'minor' })) });
/** A verifier that finds the learner's own words correct. */
const answers = (original_correct) => ({ chat: { completions: { create: async (params) => {
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct, corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
} } } });

test('13: at least one of these refusals used to hide the Better text', () => {
  const hidden = TEXTS.filter(({ week, text, refused }) => !validateWritingFeedback(rawFor(refused), text, { weekNumber: week, approvedEditKeys: new Set() }).correctedAvailable);
  assert.ok(hidden.some((item) => item.name === 'P1'));
  assert.ok(hidden.length >= 2, hidden.map((item) => item.name).join(', '));
});

for (const { name, week, text, refused } of TEXTS) {
  test(`13: ${name}: the text is shown unchanged with "No corrections needed"`, async () => {
    for (const raw of [rawFor(refused), ...refused.map((one) => rawFor([one])), { corrections: [] }]) {
      const { validated } = await verifiedWritingFeedback(answers('yes'), raw, text, { weekNumber: week });
      assert.deepEqual(validated.allCorrections, []);
      assert.equal(validated.correctedAvailable, true);
      assert.equal(validated.corrected, text);
      const display = writingFeedbackDisplay({ draftText: text, corrected: validated.corrected, correctedAvailable: validated.correctedAvailable, corrections: validated.corrections, upgrades: validated.b2Upgrades, b2Text: validated.b2Text });
      assert.equal(display.showNoCorrections, true);
      assert.equal(display.showCorrected, false);
    }
  });
}

test('13: a real correction is still shown, and a known mistake is never called correct', async () => {
  const wrong = 'I depend of my sister. She helps me every day.';
  const fixed = await verifiedWritingFeedback(answers('no'), { corrections: [{ original: 'depend of', corrected_sentence: 'depend on', error_category: 'preposition', explanation: 'Use depend on, not depend of.', severity: 'moderate' }] }, wrong, { weekNumber: 1 });
  assert.equal(fixed.validated.corrected, 'I depend on my sister. She helps me every day.');
  // "Camp" is the wrong fix for "a camping", but "a camping" is still wrong.
  const camping = await verifiedWritingFeedback(answers('yes'), { corrections: [{ original: 'a camping', corrected_sentence: 'a camp', error_category: 'word_choice', explanation: 'Use camp.', severity: 'moderate' }] }, 'We stayed at a camping near the sea.', { weekNumber: 1 });
  assert.equal(camping.validated.allCorrections.some((item) => /\bcamp$/.test(item.corrected_sentence)), false);
  if (!camping.validated.allCorrections.length) assert.equal(camping.validated.correctedAvailable, false);
});

test('13: the writing page and My work use the new words', () => {
  for (const file of ['components/labs/WritingFeedbackView.tsx', 'src/app/portfolio/page.tsx']) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.match(source, /No corrections needed/);
    assert.doesNotMatch(source, /No language errors were flagged/);
  }
});
