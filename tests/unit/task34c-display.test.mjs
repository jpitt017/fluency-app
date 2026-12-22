import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  dedupeFixes,
  distinctNextStep,
  fixCountText,
  minimalFixDisplay,
} from '../../lib/b1b2/feedback-display.mjs';
import { pickPracticeSentence } from '../../lib/b1b2/speaking-corrections.mjs';
import { hasObviousLeftoverError } from '../../lib/b1b2/speaking-quality.mjs';
import { applyCorrections, closingNote } from '../../lib/b1b2/writing-feedback-quality.mjs';

/**
 * Task 34c · B1, F1, F2, F4, F5, F6.
 *
 * B1 — "Record this sentence again" shows only a sentence whose corrected
 * version carries no leftover error.
 * F1 — "One thing to try next time" never repeats a listed fix.
 * F2 — overlapping fixes are deduplicated and the count text follows.
 * F4 — fixes show the changed span plus a few words of context.
 * F5 — the corrected writing draft keeps its paragraphs.
 * F6 — the generic full-stops line only appears when a boundary error was
 * actually corrected.
 */

/* ------------------------------------------------------------------ B1 --- */

test('B1: the practice sentence comes from a kept change and has no error left in it', () => {
  const transcript = 'Every day, we would, eating, dinner together and ride my bike to school. My mum cooked very well.';
  const corrected = 'Every day, we would eat dinner together and ride my bike to school. My mum cooked very well.';
  const changes = [{ before: 'we would, eating, dinner', after: 'we would eat dinner' }];
  const practice = pickPracticeSentence(transcript, corrected, changes, {
    isClean: (text) => !hasObviousLeftoverError(text),
  });
  assert.ok(practice, 'a clean sentence is found');
  assert.doesNotMatch(practice.corrected, /eating/);
  assert.match(practice.corrected, /we would eat dinner/, 'the verified correction is in the model sentence');
});

test('B1: a sentence that still contains an error is skipped, and the card hides if none qualifies', () => {
  const transcript = 'Every day, we would, eating, dinner together and ride my bike to school.';
  const corrected = 'Every day, we would eat dinner together and ride my bike to school.';
  const changes = [{ before: 'we would, eating, dinner', after: 'we would eat dinner' }];
  // The one-candidate transcript is still broken after the fix ("and ride my
  // bike" — no subject), so nothing is offered.
  assert.equal(pickPracticeSentence(transcript, corrected, changes, { isClean: () => false }), null);
  assert.equal(pickPracticeSentence(transcript, corrected, [], { isClean: () => true }), null, 'no changes, no card');
});

test('B1: a correction missing from Better is never offered as a practice model', () => {
  const transcript = 'I never lived alone before. It was hard.';
  const corrected = 'I had never lived alone before. It was hard.';
  assert.equal(
    pickPracticeSentence(transcript, 'I never lived alone before. It was hard.', [{ before: 'I never lived alone before', after: 'I had never lived alone before' }], { isClean: () => true }),
    null,
    'the corrected sentence is not in the verified text',
  );
  assert.ok(pickPracticeSentence(transcript, corrected, [{ before: 'I never lived alone before', after: 'I had never lived alone before' }], { isClean: () => true }));
});

/* ------------------------------------------------------------------ F1 --- */

test('F1: "One thing to try next time" does not repeat a listed fix', () => {
  const fixes = [
    { before: 'we would, eating, dinner', after: 'we would eat dinner' },
    { before: 'was cook', after: 'was cooking' },
  ];
  const repeated = distinctNextStep({
    modelNextStep: 'Try: “we would, eating, dinner” → “we would eat dinner”.',
    fixes,
    weekGrammar: 'used to / would',
  });
  assert.doesNotMatch(repeated, /eating/);
  // B1 (2026-12-13 retest): never show an internal syllabus label. Fall back
  // to a tip or a neutral B1 sentence, not "Practise Narrative tenses…".
  assert.doesNotMatch(repeated, /used to \/ would|Narrative tenses|present perfect vs past simple/i);

  const restated = distinctNextStep({ modelNextStep: 'Next time, say “we would eat dinner”.', fixes, weekGrammar: 'used to / would' });
  assert.doesNotMatch(restated, /we would eat dinner/);
  assert.doesNotMatch(restated, /used to \/ would/i);

  // Another point (a concrete corrected phrase not in the listed fixes) is used
  // when the model next step repeats a fix.
  const anotherPoint = distinctNextStep({
    modelNextStep: 'Try: “was cook” → “was cooking”.',
    fixes,
    alternativeAfter: "I've lived in Barcelona for two years",
  });
  assert.equal(anotherPoint, 'Try again: "I\'ve lived in Barcelona for two years".');

  // A tip is picked when there is no alternative point.
  const tipFallback = distinctNextStep({
    modelNextStep: 'Try: “was cook” → “was cooking”.',
    fixes,
    tips: ['Say the time word at the end: "for two years".'],
  });
  assert.equal(tipFallback, 'Say the time word at the end: "for two years".');

  const distinct = distinctNextStep({ modelNextStep: 'Add one reason for each idea.', fixes, weekGrammar: '' });
  assert.equal(distinct, 'Add one reason for each idea.');
});

test('F1: a model next step that is separate from the fixes is kept as written', () => {
  const fixes = [{ before: 'there is many', after: 'there are many' }];
  assert.equal(
    distinctNextStep({ modelNextStep: 'Try using the past perfect once.', fixes, weekGrammar: '' }),
    'Try using the past perfect once.',
  );
});

/* ------------------------------------------------------------------ F2 --- */

test('F2: overlapping fixes for the same error collapse into one', () => {
  const fixes = [
    { before: 'we eating', after: 'we eat' },
    { before: 'eating', after: 'eat' },
    { before: 'was cook', after: 'was cooking' },
  ];
  const deduped = dedupeFixes(fixes);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].before, 'we eating', 'the longer, more informative span is kept');
  assert.equal(deduped[1].before, 'was cook');
});

test('F2: the count text always matches the number of fixes', () => {
  assert.equal(fixCountText(1), 'Try this fix');
  assert.equal(fixCountText(2), 'Try these two fixes');
  assert.equal(fixCountText(3), 'Try these three fixes');
  const component = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(component, /tryTwoFixes\.length === 1 \? 'Try this fix' : tryTwoFixes\.length === 2 \? 'Try these two fixes' : 'Try these three fixes'/);
});

/* ------------------------------------------------------------------ F4 --- */

test('F4: a long sentence is shown as the changed span with a few words of context', () => {
  const before = 'When I was a child, every day after school, we would, eating, dinner together and then we washed the dishes';
  const after = 'When I was a child, every day after school, we would eat dinner together and then we washed the dishes';
  const display = minimalFixDisplay(before, after, before);
  assert.ok(display.before.length < before.length, 'the whole sentence is not quoted');
  assert.match(display.before, /we would/);
  assert.match(display.after, /we would eat dinner/);
  assert.match(display.before, /^…/, 'trimmed text starts with an ellipsis');
  assert.match(display.after, /…$/, 'trimmed text ends with an ellipsis');
});

test('F4: a short phrase is quoted exactly, and a bare one-word edit borrows its sentence', () => {
  const display = minimalFixDisplay('was cook', 'was cooking', 'It was cook by my mum, and it was delicious.');
  assert.deepEqual(display, { before: 'was cook', after: 'was cooking' });
  // A bare verb edit ("go → went") reads in its sentence, not as one word:
  // otherwise the learner sees "go → went" with no place to put it.
  const verb = minimalFixDisplay('go', 'went', 'Yesterday, I go to a small cafe near my house.');
  assert.match(verb.before, /Yesterday, I go to a small/);
  assert.match(verb.after, /Yesterday, I went to a small/);
  assert.ok(verb.before.endsWith('…'), 'the sentence is trimmed to the changed window');
  // Without the learner's sentence, or when the span is ambiguous in it, the
  // one-word edit stays exactly as it is.
  assert.deepEqual(minimalFixDisplay('go', 'went', ''), { before: 'go', after: 'went' });
  assert.deepEqual(minimalFixDisplay('go', 'went', 'I go. You go.'), { before: 'go', after: 'went' });
});

/* ------------------------------------------------------------------ F5 --- */

test('F5: the corrected writing draft keeps its paragraph breaks', () => {
  const text = 'My favourite place is Seville.\n\nLast year I go there with my family. We spend five days in the old town.\n\nAll in all, I would recommend it.';
  const { text: corrected } = applyCorrections(text, [
    { original: 'I go there', corrected_sentence: 'I went there', error_category: 'tense', explanation: 'Use the past simple.' },
    { original: 'We spend', corrected_sentence: 'We spent', error_category: 'tense', explanation: 'Use the past simple.' },
  ]);
  assert.ok(corrected, 'the corrections apply');
  assert.match(corrected, /went there/);
  assert.match(corrected, /spent five days/);
  assert.equal(corrected.split('\n').filter((line) => line.trim()).length, 3, 'three paragraphs survive');
  assert.match(corrected, /Seville\.\n\nLast year/);
});

/* ------------------------------------------------------------------ F6 --- */

test('F6: the full-stops advice only appears when a sentence boundary was corrected', () => {
  const runOn = 'I live in Barcelona, I work in a school every day';
  const fixed = 'I live in Barcelona. I work in a school every day.';
  const withFix = closingNote({ learnerText: runOn, correctedText: fixed });
  // Task 44: the learner's own words are quoted, never a generic reminder.
  assert.match(withFix ?? '', /Two sentences run together here: “Barcelona, I” → “Barcelona\. I”/);

  // A draft that already had its full stops gets no generic advice.
  const clean = 'I live in Barcelona. I work in a school every day.';
  assert.equal(closingNote({ learnerText: clean, correctedText: clean }), null);
});

/* ------------------------------------------------------------------ F7 --- */

test('F7: no stray "Your first recording" label, and the model player never sits at 0:00 / 0:00', () => {
  const details = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.doesNotMatch(details, /Your first recording/);
  // The empty "Your saved answer" heading is gone; the player keeps an
  // accessible name so screen-reader users still know what it plays.
  assert.doesNotMatch(details, /Your saved answer/);
  assert.match(details, /aria-label="Your earlier recording"/);

  const player = readFileSync('components/b1b2/SpeakingModelPlayer.tsx', 'utf8');
  // The controls are only rendered once a real duration is known.
  assert.match(player, /const \[loading, setLoading\] = useState\(Boolean\(audioUrl\)\)/);
  assert.match(player, /setLoading\(false\)/);
  assert.match(player, /data-testid="audio-loading"/);
  assert.match(player, /duration > 0/);
  // A file that never loads falls back to the recorded-audio message.
  assert.match(player, /data-testid="audio-coming-soon"/);
  assert.match(player, /readyState < 1/);
});

/* ------------------------------------------------------------------ F3 --- */

test('F3: later tries are labelled "Fix these in try N+1" with "Tips for this task"', () => {
  const details = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(details, /aria-label=\{`Fix these in try \$\{tryNumber \+ 1\}`\}/);
  assert.match(details, /Fix these in try \{tryNumber \+ 1\}/);
  assert.match(details, /<h4 className="font-semibold">Tips for this task<\/h4>/);
});
