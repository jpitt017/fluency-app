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
import { F24, f24MustNotChange, f24Transcript } from '../fixtures/speaking/task34f-clause-scope.mjs';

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
    ['I live here since three years', 'I have lived here for three years'],
  ]);
  assert.equal(applyAllCorrections(source, fixed).text,
    'Right now, I live in Barcelona, Spain, and I have lived here for three years. My apartment is very small.');
  // The correct present-context clause is never rewritten.
  for (const wrong of [
    proposal('Right now, I live in Barcelona', "Right now, I've lived in Barcelona", 'Use the present perfect with for or since.'),
    proposal('Right now, I live', 'Right now, I have lived', 'Use the present perfect with for or since.'),
    proposal('I live in Barcelona', "I've lived in Barcelona", 'Use the present perfect with for or since.'),
  ]) {
    // Only our own repair of the other clause is left.
    assert.deepEqual(checkedSpeakingCorrections(source, [wrong]).map((f) => [f.original, f.corrected_sentence]),
      [['I live here since three years', 'I have lived here for three years']], `${wrong.original} → ${wrong.corrected_sentence}`);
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
    ['I live here since three years', 'I have lived here for three years'],
  ]);
  assert.equal(applyAllCorrections(source, fixed).text, 'Right now, I live in Barcelona, Spain, and I have lived here for three years.');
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
    // Task 42: the past-frame rule adds the clause's other repair; the
    // proposal's own repair is kept or equalled, and Better is fully past.
    assert.equal(applyAllCorrections(source, fixed).text.includes('and I ate a croissant'), true, `${before} → ${after}`);
    assert.equal(applyAllCorrections(source, fixed).text.startsWith('Yesterday, I went'), true, `${before} → ${after}`);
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
  // Task 42: the shared past-frame rule now repairs "I eat" itself, so the
  // second clause is right — with its own past verb, never the borrowed one.
  assert.equal(applyAllCorrections(source, fixed).text,
    'Yesterday, I went to a small cafe near my house, and I ate a croissant with jam.');
  // Nothing kept may put the wrong verb ("went") on "eat".
  for (const f of fixed) {
    if (/\beat\b/i.test(f.original)) assert.match(f.corrected_sentence.toLowerCase(), /\bate\b/, JSON.stringify(f));
    assert.doesNotMatch(`${f.original} → ${f.corrected_sentence}`, /\beat\b.*→.*\bwent\b/i);
  }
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

/* ------------------------------------------------------ F24 (16 Dec 2026) --- */

test('F24: the good present-perfect clause survives while the duration clause is repaired', () => {
  // Week 1 Part 2 retest: "Since then, I've made good friends and I live here
  // for three years now." Only the second clause changes.
  assert.ok(f24Transcript.includes("Since then, I've made good friends and I live here for three years now."));
  assert.ok(f24Transcript.includes('In the weekends, I usually go to the park'));
  for (const [wrong] of F24.expected) {
    assert.ok(f24Transcript.toLowerCase().includes(String(wrong).toLowerCase()), `"${wrong}" is not in the transcript`);
  }
  for (const phrase of f24MustNotChange) assert.ok(f24Transcript.includes(phrase), phrase);

  // A wide proposal that rewrites the whole sentence keeps the good clause:
  // extraction rejects the contraction boundary and the atomic repair lands.
  const wide = proposal(
    "Since then, I've made good friends and I live here for three years now",
    "Since then, I've made good friends and I've lived here for three years now",
    'Use the present perfect with for or since for something that continues now.',
  );
  const fixed = checkedSpeakingCorrections(f24Transcript, [wide]);
  const better = applyAllCorrections(f24Transcript, fixed).text;
  assert.ok(better.includes("Since then, I've made good friends and I've lived here for three years now."), better);
  assert.ok(better.includes("Since then, I've made good friends"), 'the good clause is untouched');

  // The full Week 1 Part 2 pair: duration clause + weekend preposition.
  const pair = checkedSpeakingCorrections(f24Transcript, [
    proposal('I live here for three years now', "I've lived here for three years now", 'Use the present perfect with for or since for something that continues now.'),
    proposal('In the weekends', 'At the weekends', 'Use at with the weekend, not in: at the weekends.', 'preposition'),
  ]);
  const full = applyAllCorrections(f24Transcript, pair).text;
  assert.ok(full.includes("Since then, I've made good friends and I've lived here for three years now."), full);
  assert.ok(full.includes('At the weekends, I usually go to the park'), full);
  for (const phrase of f24MustNotChange) assert.ok(full.includes(phrase), phrase);
  const matched = matchExpected(full, expectedPairs(F24));
  assert.ok(matched.every((item) => item.found), JSON.stringify(matched.filter((item) => !item.found)));
  assert.deepEqual(outsideExpectedEdits(f24Transcript, full, expectedPairs(F24)), []);
  assert.equal(hasObviousLeftoverError(full), false);
});

test('F24: the weekend repair accepts at the weekend / at the weekends, not in the weekends', () => {
  for (const accepted of ['At the weekends', 'At the weekend']) {
    const item = proposal('In the weekends', accepted, 'Use at with the weekend: at the weekend.', 'preposition');
    assert.equal(speakingCorrectionDropReason(item, f24Transcript), null, accepted);
  }
  // The good clause is never pushed into the past simple or the present perfect.
  for (const wrong of [
    proposal("Since then, I've made good friends", 'Since then, I made good friends', 'Use the past simple for finished actions.'),
    proposal("Since then, I've made good friends", "Since then, I've lived in Barcelona", 'Use the present perfect with for or since.'),
  ]) {
    // Hotfix 41c: the deterministic "In the weekends → At the weekends" repair
    // is always present now, so only the wrong proposal's absence is checked.
    const kept = checkedSpeakingCorrections(f24Transcript, [wrong]);
    assert.ok(!kept.some((item) => /Since then/.test(item.original)), `${wrong.original} → ${wrong.corrected_sentence}: ${JSON.stringify(kept)}`);
  }
});
