import { weekAccess } from '../helpers/week-access.mjs';
import * as feedbackLines from '../../lib/curriculum/feedback-lines.mjs';
import * as noticeForms from '../../lib/curriculum/notice-forms.mjs';
import * as sayIt from '../../lib/curriculum/say-it.ts';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import * as learnerInstructions from '../../lib/curriculum/learner-instructions.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
  findGapFillOrderViolations,
  findMissingTypeWordSentences,
  formatVocabularySupportReport,
} from '../../scripts/check-vocabulary-support.mjs';
import {
  extractSentenceMask,
  fillTypeWordSentence,
  matchingTargetForSentence,
  revealOneLetterHint,
} from '../../lib/curriculum/vocabulary-hint.mjs';
import {
  formatMissedQuestionsNote,
  missedInStep,
  missingItemsByStep,
  summarySentence,
} from '../../lib/curriculum/week-practice.mjs';
import { makeWeekProgress } from '../../lib/curriculum/week-progress-shape.mjs';
import * as grammarMarking from '../../lib/curriculum/grammar-marking.mjs';
import * as learnerGrammarMarking from '../../lib/curriculum/learner-grammar-marking.mjs';
import * as vocabularyMarking from '../../lib/curriculum/vocabulary-marking.mjs';
import * as vocabularyProjection from '../../lib/curriculum/vocabulary-exercise-projection.mjs';
import * as vocabularyLinks from '../../lib/curriculum/vocabulary-review-link.mjs';
import * as answerFeedback from '../../lib/curriculum/answer-feedback.mjs';
import * as openAnswer from '../../lib/curriculum/open-answer.mjs';
import { AI_RIGHT, fakeOpenAnswerCheck } from '../helpers/fake-rewrite-check.mjs';
import * as rules from '../../lib/curriculum/week-practice.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const bank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));
const grammarSupport = JSON.parse(read('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json'));
const vocabSupport = JSON.parse(read('supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json'));

function loadTs(path, modules) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (/learner-instructions\.mjs$/.test(name)) return learnerInstructions;
      if (name === './feedback-lines.mjs') return feedbackLines;
      if (name === './notice-forms.mjs') return noticeForms;
      if (name === './say-it') return sayIt;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    console: { error() {} },
  });
  return exports;
}

test('vocabulary support check passes on real weeks 1-4 content and catches missing words or sentences', () => {
  assert.deepEqual(findGapFillOrderViolations(bank, details), []);
  assert.deepEqual(findMissingTypeWordSentences(bank), []);

  const brokenBank = {
    weeks: [{
      week: 9,
      match: { items: [{ id: 'V9-M1', word: 'introduced' }] },
      text: { items: [{ id: 'V9-T1', key: 'missingword' }] },
      typeTheWord: { items: [{ id: 'V9-R1', key: 'introduced', sentence: '' }] },
    }],
  };
  const brokenDetails = { weeks: [{ number: 9, vocabulary: { core: [], collocations: [], optional: [] } }] };
  const orderViolations = findGapFillOrderViolations(brokenBank, brokenDetails);
  const missingSentences = findMissingTypeWordSentences(brokenBank);
  assert.equal(orderViolations.length, 1);
  assert.equal(orderViolations[0].id, 'V9-T1');
  assert.equal(missingSentences.length, 1);
  assert.equal(missingSentences[0].id, 'V9-R1');
  const report = formatVocabularySupportReport(orderViolations, missingSentences);
  assert.match(report, /V9-T1/);
  assert.match(report, /Week 9/);
});

test('vocabulary hints reveal one extra letter without leaking the whole answer and fill sentences accurately', () => {
  for (const week of bank.weeks) {
    for (const item of week.typeTheWord.items) {
      const mask = extractSentenceMask(item);
      assert.ok(mask.includes('_'), `${item.id} needs a sentence mask`);
      const target = matchingTargetForSentence(item);
      assert.ok(target.length > 0, `${item.id} needs a matching target`);
      const hint = revealOneLetterHint(item);
      assert.ok(hint && hint !== mask, `${item.id} hint should reveal one letter`);
      const filled = fillTypeWordSentence(item);
      assert.ok(filled && !filled.includes('___'), `${item.id} filled sentence should have no blanks`);
    }
  }
  assert.equal(
    revealOneLetterHint({ sentence: 'There is a c_____ o_ getting lost.', accept: ['chance of'] }),
    'ch____ o_',
  );
});

test('missed-question notes, missing-items lists, and Review mistake tails format cleanly', () => {
  const missed = missedInStep([{ id: 'a' }, { id: 'b' }, { id: 'c', optional: true }, { id: 'd' }], { a: true });
  assert.deepEqual(missed, [{ id: 'b', number: 2 }, { id: 'd', number: 4 }]);
  assert.equal(formatMissedQuestionsNote(missed), 'You missed 2 questions: 2 and 4.');

  const missing = missingItemsByStep(
    [
      { title: 'See it', items: [{ id: 'g1', optional: false }] },
      { title: 'Practise', items: [{ id: 'g2', optional: false }, { id: 'g3', optional: false }] },
    ],
    { g1: true, g2: false },
  );
  assert.equal(missing.length, 1);
  assert.equal(missing[0].stepTitle, 'Practise');
  assert.deepEqual(missing[0].items.map((entry) => entry.label), ['Item 2']);

  assert.match(
    summarySentence({ answered: 10, correct: 5, total: 10, skill: 'grammar' }),
    /Your 5 mistakes are now in Review\. You can practise them from today\.$/,
  );
  assert.match(
    summarySentence({ answered: 10, correct: 9, total: 10, skill: 'vocabulary' }),
    /Your 1 mistake is now in Review\. You can practise it from today\.$/,
  );
});

test('week progress marks grammar/vocab done only when every mistake has been fixed', () => {
  const blocked = makeWeekProgress({
    grammarItemIds: ['g1', 'g2'],
    grammarQuestionIds: ['g1', 'g2'],
    grammarTotal: 2,
    grammarUnfixedMistakes: 1,
    vocabularyItemIds: ['v1'],
    vocabularyQuestionIds: ['v1'],
    vocabularyTotal: 1,
    vocabularyUnfixedMistakes: 0,
  });
  assert.equal(blocked.grammar.done, false);
  assert.equal(blocked.vocabulary.done, true);
});

test('fixPracticeAttempt marks deterministically without AI and records fix:<id> without touching original score', async () => {
  const attempts = { week_grammar_attempts: [], week_vocabulary_attempts: [] };
  const saved = { week_grammar_attempts: [], week_vocabulary_attempts: [], fails: false };
  const admin = {
    from(table) {
      return {
        insert: async (row) => {
          attempts[table].push(row);
          return { error: null };
        },
        select() { return this; },
        eq() { return this; },
        in(_field, ids) { this.ids = ids; return this; },
        order() { return this; },
        then(resolve) { resolve({ data: attempts[table].filter((row) => this.ids.includes(row.item_id)), error: null }); },
      };
    },
  };
  const grammar = loadTs('lib/curriculum/learner-grammar.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    './grammar-marking.mjs': grammarMarking,
    './week-sentence-support': { grammarUseItSupport: (w) => grammarSupport.weeks.find((e) => e.week === w) ?? null },
  });
  const vocabulary = loadTs('lib/curriculum/learner-vocabulary-exercises.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': bank,
    '../../supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json': vocabSupport,
    './vocabulary-exercise-projection.mjs': vocabularyProjection,
  });
  const plan = loadTs('lib/curriculum/week-practice-plan.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': bank,
    './learner-grammar': grammar,
    './learner-vocabulary-exercises': vocabulary,
    './vocabulary-review-link.mjs': vocabularyLinks,
    './week-practice.mjs': rules,
  });
  const learnerReasons = { learnerGrammarReason: (item) => item.reason ?? null };
  const fixedFeedback = loadTs('lib/curriculum/fixed-answer-feedback.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': bank,
    './vocabulary-meanings.json': JSON.parse(read('lib/curriculum/vocabulary-meanings.json')),
    './learner-grammar-reasons.mjs': learnerReasons,
    './grammar-marking.mjs': grammarMarking,
    './vocabulary-review-link.mjs': vocabularyLinks,
    './answer-feedback.mjs': answerFeedback,
    './vocabulary-hint.mjs': { extractSentenceMask, fillTypeWordSentence, matchingTargetForSentence, revealOneLetterHint },
  });
  const aiOptions = { verdict: () => aiOptions.next(), next: () => AI_RIGHT };
  const ai = fakeOpenAnswerCheck(aiOptions);
  let currentWeek = 1;
  const fixMod = loadTs('lib/curriculum/week-practice-fix.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': bank,
    './learner-grammar-marking.mjs': learnerGrammarMarking,
    './learner-grammar-reasons.mjs': learnerReasons,
    './vocabulary-marking.mjs': vocabularyMarking,
    './fixed-answer-feedback': fixedFeedback,
    './open-answer.mjs': openAnswer,
    './open-answer-check': ai.module,
    './week-practice-plan': plan,
    './week-access': weekAccess(() => ({ currentWeek, role: 'learner' })),
    './grammar-marking.mjs': grammarMarking,
    './week-grammar-saved-mark': { effectiveGrammarMark: (_week, _id, _answer, stored) => stored },
    './week-practice-attempts': { readPracticeAttempts: async (_admin, table) => { return saved.fails ? { rows: [], error: { message: 'offline' } } : { rows: saved[table], error: null }; } },
  });

  // A question that is still open must not be marked here: the fix answer
  // carries the correct sentence.
  const openTyped = await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'grammar', id: 'W1-F1', answer: 'nonsense',
  });
  assert.equal(openTyped.ok, false);
  assert.equal(openTyped.status, 409);
  assert.doesNotMatch(JSON.stringify(openTyped), /correctSentence|moved/);
  saved.week_grammar_attempts.push({ item_id: 'W1-F1', answer: 'nonsense', correct: false });
  assert.equal((await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'grammar', id: 'W1-F1', answer: 'nonsense',
  })).status, 409, 'one wrong try is not the end of a typed question');
  saved.fails = true;
  assert.equal((await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'grammar', id: 'W1-F1', answer: 'nonsense',
  })).status, 503, 'when the saved tries cannot be read, nothing is revealed');
  saved.fails = false;
  assert.equal(attempts.week_grammar_attempts.length, 0);
  // A choice is final on its first Check, so one saved try is enough.
  saved.week_grammar_attempts.push({ item_id: 'W1-C1', answer: 'was moving', correct: false });
  saved.week_vocabulary_attempts.push({ item_id: 'V1-R1', answer: 'x', correct: false }, { item_id: 'V1-R1', answer: 'y', correct: false });

  const rightGrammar = await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'grammar', id: 'W1-C1', answer: 'moved',
  });
  assert.equal(rightGrammar.ok, true);
  assert.equal(rightGrammar.result.correct, true);
  assert.equal(rightGrammar.result.message, 'Correct.');
  assert.equal(attempts.week_grammar_attempts[0].item_id, 'fix:W1-C1');

  const wrongVocab = await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'vocabulary', id: 'V1-R1', answer: 'wrong guess',
  });
  assert.equal(wrongVocab.ok, true);
  assert.equal(wrongVocab.result.correct, false);
  assert.match(wrongVocab.result.correctSentence, /take up/);
  assert.equal(attempts.week_vocabulary_attempts[0].item_id, 'fix:V1-R1');
  assert.equal(ai.calls.charged, 0, 'choices, gaps and words never use the AI');

  // A whole sentence has more than one right answer, here too.
  saved.week_grammar_attempts.push({ item_id: 'W1-F1', answer: 'nonsense', correct: false });
  const fixSentence = async (answer) => (await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 1, skill: 'grammar', id: 'W1-F1', answer,
  })).result;
  const own = 'I went to live in Leeds in 2023.';
  const accepted = await fixSentence(own);
  assert.deepEqual([accepted.correct, accepted.correctSentence, accepted.correctAnswer], [true, own, null]);
  assert.equal((await fixSentence('I have moved to Leeds in 2023.')).correct, false);
  assert.equal(ai.calls.charged, 1, 'a proven mistake needs no AI');

  aiOptions.next = () => { throw new Error('down'); };
  const before = attempts.week_grammar_attempts.length;
  const unchecked = await fixSentence('I changed my home to Leeds in 2023.');
  assert.equal('correct' in unchecked, false, 'never a mark');
  assert.equal(unchecked.notice.message, "We couldn't check your answer.");
  assert.equal(unchecked.notice.correctSentence, 'I moved to Leeds in 2023.');
  assert.deepEqual(attempts.week_grammar_attempts.slice(before).map((row) => [row.item_id, row.correct]), [['unchecked:fix:W1-F1', true]]);

  // The other modal in a two-gap question: correct English, not checked off, no AI.
  currentWeek = 3;
  saved.week_grammar_attempts.push(...[1, 2].map(() => ({ item_id: 'W3-G5', answer: ['Must', 'borrow'], correct: false })));
  const charged = ai.calls.charged;
  const fixGaps = async (answer) => (await fixMod.fixPracticeAttempt({
    admin, client: {}, userId: 'u1', week: 3, skill: 'grammar', id: 'W3-G5', answer,
  })).result;
  const other = await fixGaps(['Could', 'borrow']);
  assert.equal('correct' in other, false);
  assert.deepEqual([other.notice.message, other.notice.done], ['This is correct English, but use the words in brackets.', false]);
  assert.equal((await fixGaps(['Must', 'borrow'])).correct, false);
  assert.equal((await fixGaps(['Can', 'borrow'])).correct, true);
  assert.equal(ai.calls.charged, charged);
});

test('Type the word uses one instruction across all weeks and removes week unlocking copy', () => {
  const vocabComponent = read('components/b1b2/VocabularyPractice.tsx');
  assert.doesNotMatch(vocabComponent, /does not affect week unlocking/i);
  assert.match(vocabComponent, /VOCABULARY_STEP_INSTRUCTIONS/);
  assert.match(read('lib/curriculum/learner-instructions.mjs'), /Complete the sentence\. The first letters are given\./);
  assert.doesNotMatch(vocabComponent, /exercises\.typeTheWord\.instruction/);
  for (const week of bank.weeks) {
    assert.equal(week.typeTheWord.instruction, 'Complete the sentence. The first letters are given.');
  }
});
