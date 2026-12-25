import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeWordDiff, hasRealChanges } from '../../lib/b1b2/diff.ts';
import { answersEquivalent } from '../../lib/b1b2/contractions.mjs';
import {
  aiReasonIsOnlySuperficial,
  safeAiReviewReason,
  safeReviewReason,
} from '../../lib/curriculum/fix-feedback.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const enricher = createReviewEnricher({
  details: read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'),
  vocabularyBank: read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: read('lib/curriculum/vocabulary-meanings.json'),
  inputReasons: read('lib/curriculum/input-reasons.json'),
  vocabPractice: read('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
});

const W2_REASON = "Use the present continuous (am/is/are + -ing) for a fixed arrangement.";
const W2_CARD = {
  prompt_sentence: "I'm visit my parents on Saturday because we arranged it last week.",
  corrected_sentence: "I'm visiting my parents on Saturday because we arranged it last week.",
  explanation: 'Use the present continuous.',
};
const W1_REASON = "Know is a state verb, so we don't say 'was knowing'. Use had + past participle (had known) for something that started before another past action.";
const W1_CARD = {
  prompt_sentence: 'I was knowing her for years before we worked together.',
  corrected_sentence: 'I had known her for years before we worked together.',
  explanation: 'Use the past perfect.',
};

function tokenText(tokens, type) {
  return tokens.filter((token) => token.type === type).map((token) => token.text);
}

test('W2-F2 review card accepts the repair on its own and full contracted/uncontracted answers', () => {
  for (const answer of [
    "I'm visiting my parents on Saturday because we arranged it last week.",
    'I am visiting my parents on Saturday because we arranged it last week.',
    "i'm visiting my parents on saturday because we arranged it last week",
    'I am visiting my parents on Saturday because we arranged it last week',
  ]) {
    const result = enricher.checkReviewCardAnswer(W2_CARD, answer);
    assert.equal(result.matched, true, answer);
    assert.equal(result.fixed, true, answer);
    assert.equal(result.canonicalCorrectedSentence, "I'm visiting my parents on Saturday because we arranged it last week.", answer);
    assert.equal(result.reason, W2_REASON, answer);
  }
});

test('W2-F2 review card does not use AI for the unchanged wrong form and gives the B1 reason', () => {
  for (const answer of [
    "I'm visit my parents on Saturday because we arranged it last week.",
    "i'm visit my parents on saturday because we arranged it last week",
  ]) {
    const result = enricher.checkReviewCardAnswer(W2_CARD, answer);
    assert.equal(result.matched, true, answer);
    assert.equal(result.fixed, false, answer);
    assert.equal(result.nearly, false, answer);
    assert.equal(result.reason, `Not yet. ${W2_REASON}`, answer);
  }
});

test('W1-F3 keeps accepting a bare fix and the natural past-simple alternative', () => {
  for (const answer of ['i had known', 'I had known', 'I had known her for years before we worked together.', 'I knew her for years before we worked together.']) {
    const result = enricher.checkReviewCardAnswer(W1_CARD, answer);
    assert.equal(result.fixed, true, answer);
    assert.equal(result.reason, W1_REASON, answer);
  }
  assert.equal(enricher.enrichErrorReviewCard(W1_CARD).formBox?.line, 'had + past participle · know → knew → known · I had known / I\'d known');
});

test('W1-F3 rejects the wrong phrase and participle slips with their own messages', () => {
  const wrongPhrase = enricher.checkReviewCardAnswer(W1_CARD, 'was knowing');
  assert.equal(wrongPhrase.fixed, false);
  assert.match(wrongPhrase.reason, /^Not yet\./);
  assert.doesNotMatch(wrongPhrase.reason, /still contains errors/i);

  for (const [answer, pattern] of [
    ['had knew', /After had, use the past participle: known/],
    ['had know', /After had, use the past participle: known/],
    ['had knowed', /Know is irregular: know → knew → known/],
    ['I was known by everyone.', /passive/],
  ]) {
    const result = enricher.checkReviewCardAnswer(W1_CARD, answer);
    assert.equal(result.fixed, false, answer);
    assert.match(result.reason, pattern, answer);
    assert.doesNotMatch(result.reason, /still contains errors/i, answer);
  }

  // A missing phrase is not proof of a mistake: this is good English, so the
  // AI checks it instead of the word rules refusing it.
  const shorter = enricher.checkReviewCardAnswer(W1_CARD, 'I had known her before we worked together.');
  assert.equal(shorter.matched, false);
  assert.equal(shorter.fixed, false);
});

test('diff treats capitals, final full stops, and contractions as unchanged', () => {
  for (const [original, revised] of [
    ["I'm visiting my parents.", 'i am visiting my parents'],
    ["I'm visiting my parents.", 'i am visiting my parents.'],
    ['I had known her.', "i'd known her"],
    ["She's finished.", 'She has finished.'],
    ["You don't have to book.", 'You do not have to book.'],
    ['hello', 'Hello.'],
  ]) {
    const diff = computeWordDiff(original, revised);
    assert.equal(hasRealChanges(diff), false, `${original} → ${revised}: ${JSON.stringify(diff)}`);
  }
});

test('W2-F2 changes are word-level with spaces and no false capital/contraction change', () => {
  const diff = computeWordDiff('I will visit my parents.', "I'm visiting my parents.");
  assert.deepEqual(tokenText(diff, 'same'), ['I', 'my', 'parents.']);
  assert.deepEqual(tokenText(diff, 'removed'), ['will', 'visit']);
  assert.deepEqual(tokenText(diff, 'added'), ['am', 'visiting']);
  assert.equal(hasRealChanges(diff), true);
  assert.equal(tokenText(diff, 'removed').includes('I'), false);

  const learnerDiff = computeWordDiff('I will visit my parents.', 'i am visiting my parents');
  assert.deepEqual(tokenText(learnerDiff, 'same'), ['i', 'my', 'parents']);
  assert.equal(tokenText(learnerDiff, 'removed').includes('I'), false);
  assert.equal(tokenText(learnerDiff, 'added').includes('i'), false);
});

test('AI reasons that only mention capitals, punctuation, or context not retyped are discarded', () => {
  const prompt = 'I will visit my parents.';
  const corrected = "I'm visiting my parents.";
  for (const reason of [
    'You need a capital I.',
    'The sentence needs a capital letter and a full stop.',
    "You missed 'my parents'.",
    'You missed "my parents".',
  ]) {
    assert.equal(aiReasonIsOnlySuperficial(reason, { prompt, corrected }), true, reason);
    assert.equal(safeAiReviewReason(reason, { prompt, corrected, fallback: W2_REASON }), W2_REASON, reason);
  }

  const mixed = safeAiReviewReason('You need a capital I. Use the present continuous.', {
    prompt,
    corrected,
    fallback: W2_REASON,
  });
  assert.equal(mixed, 'Use the present continuous.');
  assert.doesNotMatch(mixed, /capital/i);

  const real = safeAiReviewReason("You missed 'visiting'.", { prompt, corrected, fallback: W2_REASON });
  assert.equal(real, "You missed 'visiting'.");
});

test('safeReviewReason never leaves a contradictory still-contains-errors message', () => {
  assert.doesNotMatch(safeReviewReason('It still contains errors.', { fixed: false, partial: null }), /still contains errors/i);
  assert.equal(safeReviewReason('It still contains errors.', { fixed: true, partial: null }), 'This fixes the mistake.');
});

test('answersEquivalent itself ignores capitals and final full stops', () => {
  assert.equal(answersEquivalent('i am visiting my parents', "I'm visiting my parents."), true);
  assert.equal(answersEquivalent('i had known', 'I had known.'), true);
});

test('CI audit: every Fix card has a reason, an accepted key/alternative, and no accepted whyNot', async () => {
  const { practiceErrorCard } = await import('../../lib/curriculum/week-practice-review.mjs');
  const details = read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
  const failures = [];
  for (const week of details.weeks) {
    for (const item of week.grammar.practice.items) {
      if (item.step !== 'Fix') continue;
      const card = practiceErrorCard({ userId: 'learner', item, answer: 'wrong', category: 'grammar' });
      if (!card) {
        failures.push(`${item.id}: no review card`);
        continue;
      }
      if (!item.reason || item.reason.trim().split(/\s+/).length < 8) {
        failures.push(`${item.id}: reason missing or shorter than eight words`);
      }
      const answers = [item.key, ...(Array.isArray(item.accepted) ? item.accepted : [])]
        .filter((answer) => typeof answer === 'string');
      for (const answer of answers) {
        const result = enricher.checkReviewCardAnswer(card, answer);
        if (!result.fixed) failures.push(`${item.id}: accepted answer rejected: ${answer}`);
        const noCapitalsOrStop = answer.charAt(0).toLowerCase() + answer.slice(1).replace(/[.!?]+$/, '');
        const surface = enricher.checkReviewCardAnswer(card, noCapitalsOrStop);
        if (!surface.fixed) failures.push(`${item.id}: capitals/full stop marked wrong: ${noCapitalsOrStop}`);
      }
      for (const wrong of Object.keys(item.whyNot ?? {})) {
        const result = enricher.checkReviewCardAnswer(card, wrong);
        if (result.fixed) failures.push(`${item.id}: whyNot answer accepted: ${wrong}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('CI audit: every past/present perfect grammar card has a form box and a reason', async () => {
  const { practiceErrorCard } = await import('../../lib/curriculum/week-practice-review.mjs');
  const { inferPerfectFormBox } = await import('../../lib/curriculum/fix-feedback.mjs');
  const details = read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
  const failures = [];
  for (const week of details.weeks) {
    for (const item of week.grammar.practice.items) {
      if (item.step === 'Use it' || item.step === 'Meaning') continue;
      const key = Array.isArray(item.key) ? item.key.join(' ... ') : item.key;
      const answers = [key, ...(Array.isArray(item.accepted) ? item.accepted : [])].filter((a) => typeof a === 'string');
      if (!answers.some((answer) => inferPerfectFormBox(answer))) continue;
      const card = practiceErrorCard({ userId: 'learner', item, answer: 'wrong', category: 'grammar' });
      if (!card) {
        failures.push(`${item.id}: no review card`);
        continue;
      }
      const meta = enricher.enrichErrorReviewCard(card);
      if (!meta.formBox) failures.push(`${item.id}: perfect card has no form box`);
      if (!item.reason || !item.reason.trim()) failures.push(`${item.id}: perfect card has no reason`);
      const result = enricher.checkReviewCardAnswer(card, key);
      if (!result.fixed) failures.push(`${item.id}: perfect key rejected: ${key}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('W2-F2 works when the review card carries the whole teaching prompt', () => {
  const card = {
    prompt_sentence: "I'm visit my parents on Saturday because we arranged it last week.",
    corrected_sentence: "I'm visiting my parents on Saturday because we arranged it last week.",
    explanation: 'Use the present continuous.',
  };
  for (const answer of [
    "I'm visiting my parents on Saturday because we arranged it last week.",
    'I am visiting my parents on Saturday because we arranged it last week.',
  ]) {
    assert.equal(enricher.checkReviewCardAnswer(card, answer).fixed, true, answer);
  }
  const wrong = enricher.checkReviewCardAnswer(card, "I'm visit my parents on Saturday because we arranged it last week.");
  assert.equal(wrong.matched, true);
  assert.equal(wrong.fixed, false);
  assert.equal(wrong.reason, `Not yet. ${W2_REASON}`);
});

test('an unmatched Labs fix card still rejects participle slips and accepts a bare fix', () => {
  const card = {
    prompt_sentence: 'I had knew the answer before the teacher asked me.',
    corrected_sentence: 'I had known the answer before the teacher asked me.',
    explanation: 'Use had known.',
  };
  for (const answer of ['I had known the answer before the teacher asked me.', 'i had known']) {
    const result = enricher.checkReviewCardAnswer(card, answer);
    assert.equal(result.matched, true, answer);
    assert.equal(result.fixed, true, answer);
    assert.equal(result.canonicalCorrectedSentence, card.corrected_sentence, answer);
  }
  for (const answer of ['had knew', 'I had know the answer before the teacher asked me.', 'I had knowed the answer before the teacher asked me.']) {
    const result = enricher.checkReviewCardAnswer(card, answer);
    assert.equal(result.matched, true, answer);
    assert.equal(result.fixed, false, answer);
    assert.match(result.reason, /past participle|irregular/i, answer);
    assert.doesNotMatch(result.reason, /still contains errors/i, answer);
  }
  assert.ok(enricher.enrichErrorReviewCard(card).formBox);
});
