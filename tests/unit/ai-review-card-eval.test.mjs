import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluateAiCorrectionForCard } from '../../lib/b1b2/ai-review-card-filter.mjs';
import { normalizeAiReviewCard, toBritishEnglish } from '../../lib/b1b2/british-english.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';
import { isTrueFalseCard, reviewCardLabel, reviewRetryHint } from '../../lib/b1b2/review-card-format.mjs';
import { computeWordDiff, normalizeSentenceForCompare } from '../../lib/b1b2/diff.ts';
import { reviewCardFor } from '../../lib/curriculum/free-text-marking.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const readJson = (path) => JSON.parse(read(path));
const evalSet = readJson('tests/fixtures/ai-review-card-eval.json');
const enricher = createReviewEnricher({
  details: readJson('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'),
  vocabularyBank: readJson('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: readJson('lib/curriculum/vocabulary-meanings.json'),
  inputReasons: readJson('lib/curriculum/input-reasons.json'),
  vocabPractice: readJson('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
  retiredGrammar: readJson('lib/curriculum/retired-grammar-items.json'),
});

test('offline AI Review card eval set: CI fails if a known-bad correction would be created again', () => {
  for (const item of evalSet.cases) {
    const normalized = normalizeAiReviewCard({
      promptSentence: item.original,
      correctedSentence: item.corrected,
      explanation: item.explanation,
    });
    const result = evaluateAiCorrectionForCard({
      original: item.original,
      corrected: normalized.correctedSentence,
      category: item.category,
      explanation: normalized.explanation,
      requireExplanation: true,
    });
    assert.equal(
      result.ok,
      item.expectOk,
      `Eval case "${item.id}" (${item.note}): expected ok=${item.expectOk}, got ok=${result.ok} (${result.reason ?? 'accepted'})`,
    );

    if (item.expectOk) {
      if (item.expectedCorrected) {
        assert.equal(result.correctedSentence, item.expectedCorrected, `${item.id} British correction`);
      }
      if (item.expectedSpanishWord) {
        assert.match(
          normalized.explanation,
          new RegExp(item.expectedSpanishWord, 'i'),
          `${item.id} Spanish note`,
        );
      }
      if (Array.isArray(item.acceptedVariants)) {
        const fakeCard = {
          id: item.id,
          category: item.category,
          prompt_sentence: item.original,
          corrected_sentence: item.corrected,
          explanation: item.explanation,
        };
        for (const variant of item.acceptedVariants) {
          const mark = enricher.checkReviewCardAnswer(fakeCard, variant);
          assert.equal(mark.fixed, true, `${item.id} must accept "${variant}"`);
        }
      }
    }
  }
});

test('1. Typed cards 2-try hint works for "I have moved to Leeds in 2023.", had known, and I\'m visiting without leaking answers', () => {
  // "I have moved to Leeds in 2023." (W1-F1: pure deletion)
  const leedsCard = {
    id: 'w1-f1',
    category: 'tense',
    prompt_sentence: 'I have moved to Leeds in 2023.',
    corrected_sentence: 'I moved to Leeds in 2023.',
    explanation: '"In 2023" is a finished time, so use the past simple.',
  };
  const leedsEnriched = enricher.enrichErrorReviewCard(leedsCard);
  const leedsHint = reviewRetryHint({
    hint: leedsEnriched.hint,
    explanation: leedsEnriched.rule?.reason,
    prompt: leedsCard.prompt_sentence,
    corrected: leedsEnriched.displayCorrectedSentence,
  });
  assert.equal(leedsHint, 'The year 2023 is a finished time. Which tense fits a finished past time?');
  assert.equal(enricher.checkReviewCardAnswer(leedsCard, 'I moved to Leeds in 2023.').fixed, true);
  assert.equal(enricher.checkReviewCardAnswer(leedsCard, 'I have moved to Leeds yesterday.').fixed, false);

  // "had known" (W1-F3)
  const knownCard = {
    id: 'w1-f3',
    category: 'tense',
    prompt_sentence: 'I was knowing her for five years before we moved.',
    corrected_sentence: 'I had known her for five years before we moved.',
    explanation: "Know is a state verb, so we don't say 'was knowing'. Use the past perfect (had known) for time before moving.",
  };
  const knownEnriched = enricher.enrichErrorReviewCard(knownCard);
  const knownHint = reviewRetryHint({
    hint: knownEnriched.hint,
    explanation: knownEnriched.rule?.reason,
    prompt: knownCard.prompt_sentence,
    corrected: knownEnriched.displayCorrectedSentence,
  });
  assert.ok(knownHint && !/\bhad known\b/i.test(knownHint), `had known hint leaked answer: ${knownHint}`);
  assert.equal(enricher.checkReviewCardAnswer(knownCard, 'had known').fixed, true);

  // "I'm visiting" (W2-F2) — fixed-content D1: one clear form error (visit -> visiting)
  const visitingCard = {
    id: 'w2-f2',
    category: 'tense',
    prompt_sentence: "I'm visit my parents on Saturday because we arranged it last week.",
    corrected_sentence: "I'm visiting my parents on Saturday because we arranged it last week.",
    explanation: "Use the present continuous (am/is/are + -ing) for a fixed arrangement.",
  };
  const visitingEnriched = enricher.enrichErrorReviewCard(visitingCard);
  const visitingHint = reviewRetryHint({
    hint: visitingEnriched.hint,
    explanation: visitingEnriched.rule?.reason,
    prompt: visitingCard.prompt_sentence,
    corrected: visitingEnriched.displayCorrectedSentence,
  });
  assert.ok(visitingHint && !/\bvisiting\b/i.test(visitingHint), `visiting hint leaked answer: ${visitingHint}`);
  assert.equal(enricher.checkReviewCardAnswer(visitingCard, "I'm visiting my parents on Saturday because we arranged it last week.").fixed, true);
});

test('3. Card labels use plain B1 words with spaces, never camelCase or internal keys', () => {
  const labels = [
    reviewCardLabel({ type: 'error', category: 'tense', cardFormat: 'fix_sentence' }),
    reviewCardLabel({ type: 'error', category: 'collocation', cardFormat: 'choice', hasChoices: true, isVocabulary: true }),
    reviewCardLabel({ type: 'error', category: 'tense', cardFormat: 'cloze', isGap: true, isParticiple: true }),
    reviewCardLabel({ type: 'error', category: 'countable_uncountable', cardFormat: 'fix_sentence' }),
    reviewCardLabel({ type: 'error', category: 'subject_verb', cardFormat: 'cloze', isGap: true }),
    reviewCardLabel({ type: 'error', category: 'word_order', cardFormat: 'fix_sentence' }),
    reviewCardLabel({ type: 'vocab' }),
  ];
  // Task 37 · F3: the tense card is named for learners as 'Verb tenses'.
  assert.equal(labels[0], 'Verb tenses · Fix the sentence');
  assert.equal(labels[1], 'Vocabulary · Choose the word');
  assert.equal(labels[2], 'Verb forms · Fill the gap');
  for (const label of labels) {
    assert.ok(label.includes(' · '), `missing separator in "${label}"`);
    assert.doesNotMatch(label, /_/, `underscore leaked in "${label}"`);
    assert.doesNotMatch(label, /[a-z][A-Z]/, `camelCase leaked in "${label}"`);
    assert.doesNotMatch(label, /\b(fix_sentence|cloze|vocab|collocation|countable_uncountable|subject_verb|word_order|tenseSentence)\b/i);
  }
});

test('4c/d & 5. British English, Spanish notes, non-mixed word diffs, and hidden duplicate Context', () => {
  // Diff never mixes old and new words ("the finding", "changed my house moved houses")
  const jobDiff = computeWordDiff('the job was difficult', 'finding a new job was difficult');
  assert.deepEqual(jobDiff.map((t) => t.type), ['removed', 'added', 'added', 'added', 'same', 'same', 'same']);

  const houseDiff = computeWordDiff('I changed my house', 'I moved house.');
  assert.deepEqual(houseDiff.map((t) => t.type), ['same', 'removed', 'removed', 'added', 'same']);

  const housesDiff = computeWordDiff('I changed my house', 'I moved houses');
  assert.deepEqual(housesDiff.map((t) => t.type), ['same', 'removed', 'removed', 'removed', 'added', 'added']);

  // British English: learnt and learned both accepted; gotten -> got
  assert.equal(toBritishEnglish('I have gotten better.'), 'I have got better.');
  assert.equal(toBritishEnglish('She learnt English.'), 'She learnt English.');
  assert.equal(toBritishEnglish('She learned English.'), 'She learned English.');
  const learntCard = {
    id: 'learnt-card',
    category: 'tense',
    prompt_sentence: 'She has learn a lot.',
    corrected_sentence: 'She has learnt a lot.',
    explanation: 'After has, use the past participle.',
  };
  assert.equal(enricher.checkReviewCardAnswer(learntCard, 'She has learnt a lot.').fixed, true);
  assert.equal(enricher.checkReviewCardAnswer(learntCard, 'She has learned a lot.').fixed, true);

  // Duplicate context is omitted on AI cards
  const sameContext = reviewCardFor({
    kind: 'vocabulary-sentence',
    prompt: 'Today I went school',
    answer: 'Today I went school',
    corrected: 'Today I went to school',
    target: 'go to',
    explanation: 'After the verb "go" you need the preposition "to" before a place.',
  });
  assert.ok(sameContext);
  assert.equal(
    sameContext.context_sentence === null
      || normalizeSentenceForCompare(sameContext.context_sentence) !== normalizeSentenceForCompare(sameContext.prompt_sentence),
    true,
  );
});

test('2 & 8. Review studio & report route satisfy wording, 2-try finality, confirmation, and zero-migration reporting contracts', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  const route = read('src/app/api/review/check-rewrite/route.ts');
  const reportRoute = read('src/app/api/review/report/route.ts');

  assert.match(studio, /Not quite\. Try again\./);
  assert.match(studio, /Your answer → Better/);
  assert.match(studio, /✓ Correct/);
  assert.match(studio, /How easy was it\?/);
  assert.match(studio, /buttonLabel\('good'\)/);
  assert.match(studio, /buttonLabel\('easy'\)/);
  assert.match(studio, /You will see this card again/);
  assert.doesNotMatch(studio, /Finished ✓|finish this card</);
  assert.doesNotMatch(studio, /This card comes back once more in about a week\./);
  assert.match(studio, /Report this card/);
  assert.match(studio, /\/api\/review\/report/);

  assert.match(route, /isFirstWrongTypedTry/);
  assert.match(route, /reviewRetryHint/);

  assert.match(reportRoute, /suspended:\s*true/);
  assert.match(reportRoute, /from\('issue_reports'\)/);
  assert.match(reportRoute, /\[Reported Review card\]/);
});

test('a statement card says "True or false?", for new and older cards', () => {
  assert.equal(isTrueFalseCard('True'), true);
  assert.equal(isTrueFalseCard('false'), true);
  assert.equal(isTrueFalseCard('True, he moved.'), false);
  assert.equal(isTrueFalseCard('She moved in May.'), false);
  assert.equal(isTrueFalseCard(null), false);
  assert.equal(reviewCardLabel({ category: 'word_choice', isQuestion: true, isTrueFalse: true }), 'Word choice · True or false?');
  assert.equal(reviewCardLabel({ category: 'word_choice', isQuestion: true }), 'Word choice · Answer the question');
  assert.equal(reviewCardLabel({ category: 'tense', isRewrite: true }), 'Verb tenses · Rewrite the sentence');
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /isTrueFalse = isQuestion && isTrueFalseCard\(card\.corrected_sentence\)/);
});
