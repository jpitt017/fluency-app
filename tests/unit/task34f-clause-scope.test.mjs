import test from 'node:test';
import assert from 'node:assert/strict';
import {
  atomicGrammarRepairs,
  clauseRangeFor,
  clauseSpans,
  pastTimeClauses,
} from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import {
  checkedSpeakingCorrections,
  hasObviousLeftoverError,
  speakingCorrectionDropReason,
} from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { soundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import { matchExpected, outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../../tests/fixtures/speaking/task34c-real-model.mjs';
import * as f23 from '../fixtures/speaking/task34f-clause-scope.mjs';

const proposal = (original, corrected_sentence, explanation = 'Use the correct form here.', error_category = 'tense') => ({
  original, corrected_sentence, explanation, error_category, severity: 'moderate',
});

/* ------------------------------------------------------- clause helpers --- */

test('clauseSpans splits sentences and commas, not decimal numbers', () => {
  const spans = clauseSpans('Right now, I live in Barcelona, Spain, and I live here since three years. It is 3,5 km away.');
  assert.deepEqual(spans.map(([start, end]) => 'Right now, I live in Barcelona, Spain, and I live here since three years. It is 3,5 km away.'.slice(start, end)),
    ['Right now,', ' I live in Barcelona,', ' Spain,', ' and I live here since three years.', ' It is 3,5 km away.']);
  assert.ok(clauseRangeFor('I live here since three years.', 0, 28));
  assert.equal(clauseRangeFor('I live here, and I eat.', 0, 22), null, 'a range across a comma is not one clause');
});

test('a fronted past-time phrase governs the next clause, not a routine clause', () => {
  const routine = pastTimeClauses('Every day I eat breakfast, but yesterday I eat nothing.');
  const [everyDay, butYesterday] = routine.clauses;
  assert.equal(routine.flags[routine.clauses.indexOf(everyDay)], false, 'the routine clause is not in a past frame');
  assert.equal(routine.flags[routine.clauses.indexOf(butYesterday)], true, 'yesterday + its clause is');
  const coordinated = pastTimeClauses('Yesterday, I go to a cafe, and I eat a croissant.');
  assert.ok(coordinated.flags.every(Boolean), 'a coordinated clause shares the past frame');
  const vetoed = pastTimeClauses('Yesterday, I go to a cafe, and I always eat croissant.');
  assert.equal(vetoed.flags.at(-1), false, 'a routine marker vetoes the shared frame');
});

/* ------------------------------------------------ present perfect scope --- */

test('present-perfect repair changes only the clause with the for/since duration', () => {
  const source = 'Right now, I live in Barcelona, Spain, and I live here since three years. My apartment is very small.';
  const item = proposal('I live here since three years', "I've lived here for three years", 'Use the present perfect with for or since.');
  const fixed = checkedSpeakingCorrections(source, [item]);
  assert.deepEqual(fixed.map((f) => [f.original, f.corrected_sentence]), [
    ['I live here since three years', "I've lived here for three years"],
  ]);
  assert.equal(applyAllCorrections(source, fixed).text,
    "Right now, I live in Barcelona, Spain, and I've lived here for three years. My apartment is very small.");
  // The correct present-context clause is never rewritten.
  for (const wrong of [
    proposal('Right now, I live in Barcelona', "Right now, I've lived in Barcelona", 'Use the present perfect with for or since.'),
    proposal('Right now, I live', 'Right now, I have lived', 'Use the present perfect with for or since.'),
    proposal('I live in Barcelona', "I've lived in Barcelona", 'Use the present perfect with for or since.'),
  ]) {
    assert.equal(checkedSpeakingCorrections(source, [wrong]).length, 0, `${wrong.original} → ${wrong.corrected_sentence}`);
  }
});

test('a whole-sentence present-perfect proposal salvages only the broken clause', () => {
  const source = 'Right now, I live in Barcelona, Spain, and I live here since three years.';
  const wide = proposal(
    'Right now, I live in Barcelona, Spain, and I live here since three years',
    "Right now, I live in Barcelona, Spain, and I've lived here for three years",
    'Use the present perfect with for or since.',
  );
  assert.equal(speakingCorrectionDropReason(wide, source), 'unexplained_change');
  const fixed = checkedSpeakingCorrections(source, [wide]);
  assert.deepEqual(fixed.map((f) => [f.original, f.corrected_sentence]), [
    ['I live here since three years', "I've lived here for three years"],
  ]);
  assert.equal(applyAllCorrections(source, fixed).text, "Right now, I live in Barcelona, Spain, and I've lived here for three years.");
});

test('the clause repair is kept, not dropped as a half-fix leftover', () => {
  const source = "Right now, I live in Barcelona, Spain, and I live here since three years.";
  const item = proposal('I live here since three years', "I've lived here for three years", 'Use the present perfect with for or since.');
  assert.equal(speakingCorrectionDropReason(item, source), null);
  // A half-fix that only swaps since→for is still rejected.
  assert.equal(speakingCorrectionDropReason(proposal('since three years', 'for three years', 'Use for with a period.'), source), 'half_fix_leftover');
  // The leftover check itself is clause-local: the corrected clause is clean
  // even though the same sentence still has a wrong present verb elsewhere.
  assert.equal(hasObviousLeftoverError("Right now, I live in Barcelona, Spain, and I've lived here for three years."), false);
  assert.equal(hasObviousLeftoverError('Every day I live here for two years.'), false);
  assert.equal(hasObviousLeftoverError('I live in Barcelona for two years. I like it.'), true);
});

/* --------------------------------------------------- past-simple scope --- */

test('a finished-past repair never rewrites a routine clause', () => {
  const routine = 'Every day I eat breakfast, but yesterday, I eat nothing.';
  // Only the clause with "yesterday" is repaired.
  const fixed = checkedSpeakingCorrections(routine, [proposal('I eat nothing', 'I ate nothing', 'Use the past simple for a finished past action.')]);
  assert.deepEqual(fixed.map((f) => [f.original, f.corrected_sentence]), [['I eat nothing', 'I ate nothing']]);
  assert.equal(applyAllCorrections(routine, fixed).text, 'Every day I eat breakfast, but yesterday, I ate nothing.');
  // The routine clause is out of reach for the atomic rule.
  assert.deepEqual(atomicGrammarRepairs('I eat breakfast', 'I ate breakfast', routine), []);
  // A routine marker beside a past-time clause forbids the rewrite there too.
  assert.deepEqual(atomicGrammarRepairs('I usually go', 'I usually went', 'Yesterday, I go to a cafe, and I usually go to the park.'), []);
});

test('one past-time marker repairs a coordinated clause and bare verbs', () => {
  const source = 'Yesterday, I go to a small cafe near my house, and I eat a croissant with jam.';
  for (const [before, after] of [['I go', 'I went'], ['I go to a small cafe near my house', 'I went to a small cafe near my house'], ['I eat', 'I ate'], ['eat', 'ate']]) {
    const fixed = checkedSpeakingCorrections(source, [proposal(before, after, 'Use the past simple for a finished past action.')]);
    assert.deepEqual(fixed.map((f) => [f.original, f.corrected_sentence]), [[before, after]], `${before} → ${after}`);
  }
  const wide = proposal(
    'Yesterday, I go to a small cafe near my house, and I eat a croissant with jam',
    'Yesterday, I went to a small cafe near my house, and I ate a croissant with jam',
    'Use the past simple for a finished past action.',
  );
  const fixed = checkedSpeakingCorrections(source, [wide]);
  assert.equal(applyAllCorrections(source, fixed).text,
    'Yesterday, I went to a small cafe near my house, and I ate a croissant with jam.');
  // No duplicates: the wide proposal is applied once, or its two edits are.
  const pairs = fixed.map((f) => [f.original, f.corrected_sentence]);
  assert.ok(pairs.length === 1 || pairs.length === 2, JSON.stringify(pairs));
  assert.equal(new Set(pairs.map(([before, after]) => `${before}\u0000${after}`)).size, pairs.length);
});

test('a repaired clause never borrows the other clause’s past verb', () => {
  // The model drops the second subject ("…went… and ate…"). The remaining
  // "I went" must not be used to repair "I eat": that produced
  // "I eat → I went", a worse error than the one being fixed.
  const source = 'Yesterday, I go to a small cafe near my house, and I eat a croissant with jam.';
  const wide = proposal(
    'Yesterday, I go to a small cafe near my house, and I eat a croissant with jam.',
    'Yesterday, I went to a small café near my house and ate a croissant with jam.',
    'Use the past simple for a finished past action.',
  );
  const fixed = checkedSpeakingCorrections(source, [wide]);
  const pairs = fixed.map((f) => [f.original, f.corrected_sentence]);
  assert.ok(pairs.length === 1, JSON.stringify(pairs));
  assert.equal(pairs[0][1], 'went', 'the past form of go, not a copy of another clause');
  assert.match(applyAllCorrections(source, fixed).text, /Yesterday, I went to a small cafe near my house, and I eat a croissant with jam\./);
});

/* --------------------------------------------------------------- finders --- */

test('week-grammar finders stay inside the clause that carries the evidence', () => {
  const structures = weekGrammarStructures(1);
  assert.ok(structures.length > 0);
  const candidates = findWeekGrammarCandidates(f23.transcript, 1, structures);
  const presentPerfect = candidates.filter((c) => c.kind === 'present perfect');
  assert.ok(presentPerfect.length >= 1, JSON.stringify(candidates));
  assert.ok(presentPerfect.some((c) => c.span === 'I live here since three years'), JSON.stringify(presentPerfect));
  // Every present-perfect candidate stays inside the since-duration clause:
  // none reaches back across the comma into the correct clause.
  for (const item of presentPerfect) {
    assert.ok(!/I live in Barcelona|Spain/.test(item.span), item.span);
    assert.match(item.span, /since/);
  }
  const past = candidates.filter((c) => c.kind === 'past time + present verb').map((c) => c.span);
  assert.ok(past.includes('I go'), JSON.stringify(past));
  assert.ok(past.includes('I eat'), JSON.stringify(past));
  assert.ok(!past.some((span) => /usually|I live|I meet/.test(span)), JSON.stringify(past));
});

/* --------------------------------------------------------------- fixture --- */

test('F23: every listed span is in the learner text and the fixed text passes the matcher', () => {
  for (const [wrong] of f23.expected) {
    assert.ok(f23.transcript.toLowerCase().includes(String(wrong).toLowerCase()), `"${wrong}" is not in the transcript`);
  }
  for (const phrase of [...f23.mustNotChange, ...f23.protectedNames]) {
    assert.ok(f23.transcript.includes(phrase), `"${phrase}" is not in the transcript`);
  }
  const better = "Right now, I live in Barcelona, Spain, and I've lived here for three years. My apartment is very small, and it has a nice balcony with plants. I like living here because the weather is warm, and I can walk to the beach easily. At the weekends, I usually go to the park, or I meet my friends for coffee. Yesterday, I went to a small cafe near my house, and I ate a croissant with jam. I do this because I want to relax after a busy week and talk with people. Sometimes I also stay at home and watch movies because I am very tired from work.";
  const matched = matchExpected(better, expectedPairs(f23));
  assert.ok(matched.every((item) => item.found), JSON.stringify(matched.filter((item) => !item.found)));
  for (const phrase of f23.mustNotChange) assert.ok(better.includes(phrase), phrase);
  for (const phrase of f23.mustNotProduce) assert.ok(!better.includes(phrase), phrase);
  assert.deepEqual(outsideExpectedEdits(f23.transcript, better, expectedPairs(f23)), []);
  assert.equal(hasObviousLeftoverError(better), false);
});

/* ------------------------------------------------- sound tips (item 2) --- */

test('sound tips keep a proper noun and never fall back to a generic placeholder', () => {
  const tips = soundTips('Right now, I live in Barcelona, Spain, and I think it is warm.');
  assert.deepEqual(tips.map((tip) => tip.word), ['Spain', 'think']);
  // A sentence-initial ordinary word is shown in lower case.
  assert.deepEqual(soundTips('Strict rules matter. I think it is important.').map((tip) => tip.word), ['strict', 'think']);
  for (const tip of soundTips('I speak Spanish and I visited Spain with students.')) {
    assert.doesNotMatch(tip.tip, /move to the next sound/i);
    assert.match(tip.tip, /\//, 'the tip names the sound');
  }
});
