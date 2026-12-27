import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markFixedGrammarAnswer, matchesGrammarAnswer, grammarBranch, projectLearnerGrammar } from '../../lib/curriculum/grammar-marking.mjs';
import { LEARNER_GRAMMAR_ALTERNATIVES, markLearnerGrammarAnswer, nearlyRightGrammarFeedback } from '../../lib/curriculum/learner-grammar-marking.mjs';
import { fullSentenceFor } from '../../lib/curriculum/answer-feedback.mjs';
import { learnerGrammarPraise } from '../../lib/curriculum/learner-grammar-reasons.mjs';
import { grammarAnswerSentence, grammarLearnerSentence } from '../../lib/curriculum/grammar-marking.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url)));

test('learner projection never includes teacher keys, reasons or models', () => {
  for (const week of details.weeks) {
    const projection = projectLearnerGrammar(week.grammar.practice);
    assert.equal(projection.items.length, week.grammar.practice.items.length);
    const serialised = JSON.stringify(projection);
    for (const property of ['"key"', '"accepted"', '"reason"', '"model"', '"modelAnswer"']) assert.ok(!serialised.includes(property));
    for (const item of week.grammar.practice.items) assert.ok(!serialised.includes(JSON.stringify(item.reason)), item.id);
  }
});

test('learner data excludes a real secret answer for each week', () => {
  for (const week of details.weeks) {
    const practice = week.grammar.practice;
    const rendered = JSON.stringify(projectLearnerGrammar(practice));
    // Correct multiple-choice options must be displayed as choices, so use an
    // unseen free-text answer as the sentinel for each week instead.
    const item = practice.items.find(entry => entry.step === 'Fix' && typeof entry.key === 'string');
    assert.ok(item, `Week ${week.number} needs a private key sentinel`);
    assert.ok(!rendered.includes(item.key), `Week ${week.number} exposed ${item.id}'s key`);
    const intentionallyLeaky = JSON.stringify({ ...projectLearnerGrammar(practice), key: item.key });
    assert.ok(intentionallyLeaky.includes(item.key), 'the sentinel detects a leak');
  }
});

test('fixed questions accept their keys and alternatives and reject wrong answers', () => {
  for (const week of details.weeks) for (const item of week.grammar.practice.items) {
    if (item.step === 'Use it') {
      assert.throws(() => markFixedGrammarAnswer(item, 'My answer'), /AI feedback/);
      continue;
    }
    if (Array.isArray(item.key)) {
      assert.equal(markFixedGrammarAnswer(item, item.key), true, item.id);
      if (item.options.length) assert.equal(markFixedGrammarAnswer(item, item.key.join(' ... ')), true, item.id);
      assert.equal(markFixedGrammarAnswer(item, item.key.map(() => 'incorrect')), false, item.id);
      for (let i = 0; i < item.key.length; i++) for (const alt of item.accepted[i] ?? []) {
        const parts = [...item.key]; parts[i] = alt;
        assert.equal(markFixedGrammarAnswer(item, parts), true, item.id);
      }
    } else {
      assert.equal(markFixedGrammarAnswer(item, item.key), true, item.id);
      for (const alt of item.accepted) {
        // Alternatives outside the provided choices are used when typing, not selectable options.
        if (!item.options.length || item.options.includes(alt)) assert.equal(markFixedGrammarAnswer(item, alt), true, item.id);
      }
      if (item.options.length) {
        const wrong = item.options.find(option => option !== item.key && !item.accepted.includes(option));
        if (wrong) assert.equal(markFixedGrammarAnswer(item, wrong), false, item.id);
        assert.throws(() => markFixedGrammarAnswer(item, 'not an option'), /choose/);
      } else assert.equal(markFixedGrammarAnswer(item, 'incorrect'), false, item.id);
    }
  }
});

test('all weeks: gap fills accept gap words or the whole sentence in one or every box', () => {
  for (const week of details.weeks) {
    const items = week.grammar.practice.items.filter((item) => item.step === 'Complete' && !item.options.length);
    assert.ok(items.length, `Week ${week.number} has typed Complete items`);
    for (const item of items) {
      const expectedSentence = fullSentenceFor(item.prompt, item.key);
      if (Array.isArray(item.key)) {
        assert.equal(markLearnerGrammarAnswer(item, item.key), true, `${item.id}: gap words`);
        assert.equal(markLearnerGrammarAnswer(item, [expectedSentence, '']), true, `${item.id}: sentence in first gap`);
        assert.equal(markLearnerGrammarAnswer(item, [expectedSentence, expectedSentence]), true, `${item.id}: sentence in both gaps`);
        assert.equal(markLearnerGrammarAnswer(item, ['is', 'make']), false, `${item.id}: wrong form`);
      } else {
        assert.equal(markLearnerGrammarAnswer(item, item.key), true, `${item.id}: gap word`);
        assert.equal(markLearnerGrammarAnswer(item, expectedSentence), true, `${item.id}: full sentence`);
        assert.equal(markLearnerGrammarAnswer(item, 'wrong form'), false, `${item.id}: wrong form`);
      }
    }
  }
  const week4 = details.weeks[3].grammar.practice.items.find((entry) => entry.id === 'W4-G5');
  assert.equal(week4.prompt, 'Where ___ your car ___ (make)?');
  assert.deepEqual(week4.key, ['was', 'made']);
  // Task 49 (7.30): the present passive is also right for where a car is made.
  assert.deepEqual(week4.accepted, [['is'], []]);
  assert.equal(markLearnerGrammarAnswer(week4, ['is', 'made']), true);
  assert.equal(grammarAnswerSentence(week4, ['was', 'made']), 'Where was your car made?');
  // The marking route passes the checked parts joined; each part keeps its gap.
  assert.equal(grammarAnswerSentence(week4, 'was ... made'), 'Where was your car made?');
  const week3 = details.weeks[2].grammar.practice.items;
  assert.equal(grammarAnswerSentence(week3.find((entry) => entry.id === 'W3-G5'), 'Can ... borrow'), 'Can I borrow your charger?');
  assert.equal(grammarLearnerSentence(week3.find((entry) => entry.id === 'W3-E3'), 'could ... ask'), 'Could I ask you a question?');
  assert.equal(grammarAnswerSentence(week4, ['Where is your car make?', 'Where is your car make?']), 'Where is your car make?');
});

test('learner alternatives are explicit; the two former alternatives are Nearly naming the form used', () => {
  assert.deepEqual(LEARNER_GRAMMAR_ALTERNATIVES, {
    'W1-F3': ['I knew her for years before we worked together.'],
  });
  const items = details.weeks[0].grammar.practice.items;
  for (const [id, alternatives] of Object.entries(LEARNER_GRAMMAR_ALTERNATIVES)) {
    const item = items.find((entry) => entry.id === id);
    for (const answer of alternatives) assert.equal(markLearnerGrammarAnswer(item, answer), true, `${id}: ${answer}`);
  }
  // Task 49 (7.31): the train item is W1-C7, "had ... left / has ... left",
  // a final-on-first-check choice with no Nearly answer.
  const w1c7 = items.find((entry) => entry.id === 'W1-C7');
  assert.equal(markLearnerGrammarAnswer(w1c7, 'had ... left'), true);
  assert.equal(markLearnerGrammarAnswer(w1c7, 'has ... left'), false);
  assert.equal(markLearnerGrammarAnswer(w1c7, ['had', 'left']), true);
  // W1-C5 "Did ... live" (past simple): "No, not yet" needs the present perfect, so it is Nearly.
  const w1c5 = items.find((entry) => entry.id === 'W1-C5');
  assert.equal(markLearnerGrammarAnswer(w1c5, ['Have', 'lived']), true);
  assert.equal(markLearnerGrammarAnswer(w1c5, 'Have ... lived'), true);
  assert.equal(markLearnerGrammarAnswer(w1c5, 'Did ... live'), false);
  assert.equal(markLearnerGrammarAnswer(w1c5, ['Did', 'live']), false);
  assert.equal(
    nearlyRightGrammarFeedback(w1c5, 'Did ... live'),
    '"Did ... live" asks about a finished time. "Not yet" means up to now, so use the present perfect: Have you ever lived.',
  );
  // W1-G1: the past simple is also correct after while, with its own note.
  const w1g1 = items.find((entry) => entry.id === 'W1-G1');
  assert.equal(markLearnerGrammarAnswer(w1g1, 'were driving'), true);
  assert.equal(markLearnerGrammarAnswer(w1g1, 'drove'), true);
  assert.equal(learnerGrammarPraise(w1g1, 'drove'), 'The past simple is also correct after while: both actions happened in the same period.');
  assert.equal(learnerGrammarPraise(w1g1, 'were driving'), 'You used the past continuous: were driving — it shows what was happening when the rain interrupted it.');
  // A two-part answer can still be restored as an array as well as as an option.
  assert.equal(markLearnerGrammarAnswer(items.find((item) => item.id === 'W1-C5'), ['Have', 'lived']), true);
  assert.equal(markLearnerGrammarAnswer(items.find((item) => item.id === 'W1-G1'), 'drive'), false);
  assert.equal(markLearnerGrammarAnswer(items.find((item) => item.id === 'W1-F3'), 'I had knew her for years before we worked together.'), false);
  assert.equal(markLearnerGrammarAnswer(items.find((item) => item.id === 'W1-C2'), 'made'), false);
  assert.throws(() => markLearnerGrammarAnswer(items.find((item) => item.id === 'W1-C1'), 'left-ish'), /choose/);
});

test('Correct + tip: an accepted alternative keeps Correct and its note explains why it is right', () => {
  const items = details.weeks[0].grammar.practice.items;
  // W1-L1: "lived" stays Correct; the note explains the past simple.
  const w1l1 = items.find((entry) => entry.id === 'W1-L1');
  assert.equal(markLearnerGrammarAnswer(w1l1, 'lived'), true);
  assert.equal(markLearnerGrammarAnswer(w1l1, 'used to live'), true);
  const altPraise = learnerGrammarPraise(w1l1, 'lived');
  assert.match(altPraise, /^You used the past simple: lived\. Tip: /);
  assert.match(altPraise, /finished period in the past\.$/);
  assert.doesNotMatch(altPraise, /Also practise|used to live/);
  // The target answer gets no tip.
  assert.doesNotMatch(learnerGrammarPraise(w1l1, 'used to live'), /Tip:/);
  // W2-C7: same pattern on a week-2 timetable item.
  const w2c3 = details.weeks[1].grammar.practice.items.find((entry) => entry.id === 'W2-C7');
  assert.equal(markLearnerGrammarAnswer(w2c3, 'is leaving'), true);
  const timetablePraise = learnerGrammarPraise(w2c3, 'is leaving');
  assert.match(timetablePraise, /^You used the present continuous: is leaving\. Tip: /);
  assert.match(timetablePraise, /future plan that is already arranged\.$/);
  assert.doesNotMatch(timetablePraise, /leaves/);
  assert.doesNotMatch(learnerGrammarPraise(w2c3, 'leaves'), /Tip:/);
  // W1-V3 (was W1-E2): never saw is accepted in content, with its explanation.
  const w1v3 = items.find((entry) => entry.id === 'W1-V3');
  assert.equal(markLearnerGrammarAnswer(w1v3, 'never saw'), true);
  assert.match(learnerGrammarPraise(w1v3, 'never saw'), /Tip: /);
  assert.match(learnerGrammarPraise(w1v3, 'never saw'), /had not happened before you moved\.$/);
  // W2-E2: the going-to alternative is Correct with a non-corrective tip.
  const w2e2 = details.weeks[1].grammar.practice.items.find((entry) => entry.id === 'W2-E2');
  assert.equal(markLearnerGrammarAnswer(w2e2, 'will be'), true);
  assert.match(learnerGrammarPraise(w2e2, 'will be'), /^You used will for an offer or opinion: will be\. Tip: /);
  assert.match(learnerGrammarPraise(w2e2, "'s going to be"), /^You used going to: 's going to be\. Tip: with I think/);
  assert.match(learnerGrammarPraise(w2e2, "'s going to be"), /I think it'll be sunny\.$/);
  assert.doesNotMatch(learnerGrammarPraise(w2e2, "'ll be"), /Tip:/);
});

test('only an introductory comma in an authored full-sentence grammar answer is optional', () => {
  // The former W1-F2, kept as a fixture: Task 49 replaced it with W1-F4.
  const fixed = { id: 'W1-F2', step: 'Fix', target: 'Main', prompt: 'When I got home, my flatmate already cooked dinner.', options: [], key: 'When I got home, my flatmate had already cooked dinner.', accepted: [] };
  assert.equal(markLearnerGrammarAnswer(fixed, 'when i got home my flatmate had already cooked dinner'), true);
  assert.equal(markLearnerGrammarAnswer(fixed, 'When I got home, my flatmate had already cooked dinner.'), true);
  assert.equal(markLearnerGrammarAnswer(fixed, 'when i got home my flatmate already cooked dinner'), false);
  assert.equal(markLearnerGrammarAnswer(fixed, 'when i got home my flatmate, had already cooked dinner'), false);
  // Other punctuation can carry meaning; do not silently strip every comma.
  assert.equal(matchesGrammarAnswer('Let us eat, Grandma.', 'Let us eat Grandma.', true), false);
  assert.equal(matchesGrammarAnswer('When I got home, John, left.', 'When I got home John left.', true), false);
  assert.equal(matchesGrammarAnswer('when I left, I smiled.', 'when I left I smiled.', false), false);
});

test('adaptive decisions are made only after all 14 verb forms, choose and complete answers', () => {
  const items = details.weeks[0].grammar.practice.items;
  const core = items.filter(i => ['Choose', 'Complete'].includes(i.step));
  assert.equal(core.length, 14);
  assert.equal(grammarBranch(items, {}), null);
  const results = Object.fromEntries(core.map((item, index) => [item.id, index < 8]));
  assert.deepEqual(grammarBranch(items, results), { correct: 8, total: 14, extra: true, skipRewrite: false });
  core.forEach((item, index) => { results[item.id] = index < 13; });
  assert.deepEqual(grammarBranch(items, results), { correct: 13, total: 14, extra: false, skipRewrite: true });
});

test('each week 1–4 vocabulary item has an authored meaning', () => {
  const meanings = JSON.parse(readFileSync(new URL('../../lib/curriculum/vocabulary-meanings.json', import.meta.url)));
  assert.equal(meanings.status, 'draft, pending teacher review');
  for (const group of meanings.weeks) for (const entry of group.definitions) {
    assert.ok(entry.definition.trim().split(/\s+/).length < 12, `${entry.target} meaning must have fewer than 12 words`);
  }
  for (const week of details.weeks) {
    for (const item of [...week.vocabulary.core, ...week.vocabulary.collocations, ...week.vocabulary.optional]) {
      assert.ok(meanings.weeks.find(group => group.week === week.number)?.definitions.some(definition => definition.target === item.target), `Week ${week.number}: ${item.target}`);
    }
  }
});

// --- The learner's five steps, and the rules that stay silent -------------

import { coreShare, visibleItems, EXTRA_BELOW, SKIP_REWRITE_AT } from '../../lib/curriculum/grammar-branch.mjs';

const LEARNER_TITLES = ['See it', 'Practise', 'Fix it', 'Use it', 'Remember'];

const stepsFor = (weekNumber) => {
  const week = details.weeks.find((entry) => entry.number === weekNumber);
  const practice = week.grammar.practice;
  const projection = projectLearnerGrammar(practice);
  const targets = new Map(practice.items.map((item) => [item.id, item.target ?? 'Main']));
  // Mirror learner-grammar.ts without importing server-only.
  const definition = [
    { number: 1, title: 'See it', matches: /^(Notice|Meaning)$/ },
    { number: 2, title: 'Practise', matches: /^(Choose|Complete)$/ },
    { number: 3, title: 'Fix it', matches: /^(Fix|Rewrite)$/ },
    { number: 4, title: 'Use it', matches: /^Use it$/ },
    { number: 5, title: 'Remember', matches: /^(Light|Extra|Review)\b/ },
  ];
  return definition
    .map((entry) => ({
      ...entry,
      items: projection.items
        .filter((item) => entry.matches.test(String(item.step)))
        .map((item) => ({ ...item, target: targets.get(item.id) ?? 'Main' })),
    }))
    .filter((entry) => entry.items.length > 0);
};

test('the learner sees five steps, in order, with one B1 instruction each', () => {
  for (const week of details.weeks) {
    const steps = stepsFor(week.number);
    assert.deepEqual(steps.map((entry) => entry.title), LEARNER_TITLES, `Week ${week.number}`);
    for (const step of steps) {
      assert.ok(step.instruction === undefined || step.instruction.length < 100);
    }
  }
});

test('every teacher item and its reason reaches the learner steps, none dropped', () => {
  for (const week of details.weeks) {
    const practice = week.grammar.practice;
    const steps = stepsFor(week.number);
    const mapped = steps.flatMap((step) => step.items.map((item) => item.id));
    assert.equal(mapped.length, practice.items.length, `Week ${week.number} lost an item`);
    assert.deepEqual(new Set(mapped), new Set(practice.items.map((item) => item.id)));
  }
});

test('review items for any earlier week land in Remember', () => {
  const week3 = stepsFor(3);
  const remember = week3.find((step) => step.title === 'Remember');
  const reviewIds = details.weeks[2].grammar.practice.items.filter((i) => i.step.startsWith('Review')).map((i) => i.id);
  assert.ok(reviewIds.length > 0);
  for (const id of reviewIds) assert.ok(remember.items.some((item) => item.id === id), id);
});

test('the branch rules stay silent until every core item is marked', () => {
  const steps = stepsFor(1);
  assert.equal(coreShare(steps, {}), null, 'an unmarked step is not a low score');
  assert.equal(coreShare(steps, { 'W1-M1': true }), null, 'partial answers are not a share');
});

test('below 60% reveals the extra items and keeps the rewrite', () => {
  const steps = stepsFor(1);
  const core = steps[1].items;
  const results = Object.fromEntries(core.map((item, index) => [item.id, index < Math.floor(core.length * EXTRA_BELOW)]));
  assert.ok(coreShare(steps, results) < EXTRA_BELOW);

  const remember = steps.find((step) => step.title === 'Remember');
  const shown = visibleItems(remember, steps, results);
  const extra = remember.items.filter((item) => item.target === 'Extra');
  assert.ok(extra.length > 0, 'Week 1 has extra items to reveal');
  for (const item of extra) assert.ok(shown.some((entry) => entry.id === item.id), item.id);

  const fix = steps.find((step) => step.title === 'Fix it');
  assert.equal(visibleItems(fix, steps, results).length, fix.items.length, 'rewrite stays');
});

test('90% or more skips the rewrite and hides the extra items', () => {
  const steps = stepsFor(1);
  const core = steps[1].items;
  const results = Object.fromEntries(core.map((item) => [item.id, true]));
  assert.equal(coreShare(steps, results), 1);
  assert.ok(1 >= SKIP_REWRITE_AT);

  const fix = steps.find((step) => step.title === 'Fix it');
  const shown = visibleItems(fix, steps, results);
  assert.ok(!shown.some((item) => item.step === 'Rewrite'), 'the rewrite is skipped');
  assert.ok(shown.some((item) => item.step === 'Fix'), 'fix items remain');

  const remember = steps.find((step) => step.title === 'Remember');
  const rememberShown = visibleItems(remember, steps, results);
  assert.ok(!rememberShown.some((item) => item.target === 'Extra'), 'no extra items at 90%');
  assert.ok(rememberShown.some((item) => item.step.startsWith('Review')), 'review stays');
});


test('Fix-it marking accepts repair-only and harmless reduced-clause equivalents', () => {
  const move = details.weeks[0].grammar.practice.items.find((item) => item.id === 'W1-F1');
  assert.equal(markLearnerGrammarAnswer(move, 'moved'), true);
  assert.equal(markLearnerGrammarAnswer(move, 'I moved to Leeds in 2023'), true);
  assert.equal(markLearnerGrammarAnswer(move, 'have moved'), false);
  assert.equal(markLearnerGrammarAnswer(details.weeks[0].grammar.practice.items.find((item) => item.id === 'W1-F3'), 'had'), false);
  const known = details.weeks[0].grammar.practice.items.find((item) => item.id === 'W1-F3');
  assert.equal(markLearnerGrammarAnswer(known, 'I had known her for years before working together.'), true);
  assert.equal(markLearnerGrammarAnswer(known, 'I had known her for years before we work together.'), false);
  assert.equal(markLearnerGrammarAnswer(move, 'In 2023, I moved to Leeds.'), true);
});


test('correct grammar praise names the form the learner used, shows the whole verb form, and stays clean B1 copy', () => {
  const item = details.weeks[0].grammar.practice.items.find((entry) => entry.id === 'W1-R1');
  const feedback = learnerGrammarPraise(item, "I've been learning English since 2020");
  assert.equal(feedback, "You used the present perfect continuous: I've been learning — the activity started in the past and continues up to now.");
  assert.doesNotMatch(feedback, /;/);
  assert.doesNotMatch(feedback, /\.\./);
  // The label names the learner's form, never only the participle, never the target when they used another.
  const fixed = details.weeks[0].grammar.practice.items.find((entry) => entry.id === 'W1-F3');
  assert.equal(learnerGrammarPraise(fixed, 'I had known her for years before we worked together.'), "You used the past perfect: had known — know is a state verb, so we don't say 'was knowing'. Use had + past participle (had known) for something that started before another past action.");
  const altPraise = learnerGrammarPraise(fixed, 'I knew her for years before we worked together.');
  // Correct + tip: the non-target accepted alternative explains why it works.
  assert.match(altPraise, /^You used the past simple: knew\. Tip: /);
  assert.match(altPraise, /completed period in the past\.$/);
  assert.equal(learnerGrammarPraise({ rule: 'present-perfect-continuous' }, 'answer'), null);
});
