import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import * as learnerInstructions from '../../lib/curriculum/learner-instructions.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as rules from '../../lib/curriculum/week-practice.mjs';
import * as grammarMarking from '../../lib/curriculum/grammar-marking.mjs';
import * as learnerGrammarMarking from '../../lib/curriculum/learner-grammar-marking.mjs';
import * as learnerGrammarReasons from '../../lib/curriculum/learner-grammar-reasons.mjs';
import * as contractions from '../../lib/b1b2/contractions.mjs';
import * as fixFeedback from '../../lib/curriculum/fix-feedback.mjs';
import * as vocabularyProjection from '../../lib/curriculum/vocabulary-exercise-projection.mjs';
import * as vocabularyLinks from '../../lib/curriculum/vocabulary-review-link.mjs';
import * as review from '../../lib/curriculum/week-practice-review.mjs';
import * as answerFeedback from '../../lib/curriculum/answer-feedback.mjs';
import * as rewriteFeedback from '../../lib/curriculum/rewrite-feedback.mjs';
import * as vocabularyMarking from '../../lib/curriculum/vocabulary-marking.mjs';
import * as vocabularyHints from '../../lib/curriculum/vocabulary-hint.mjs';
import * as participlePractice from '../../lib/curriculum/participle-practice.mjs';
import * as feedbackLines from '../../lib/curriculum/feedback-lines.mjs';
import * as noticeForms from '../../lib/curriculum/notice-forms.mjs';
import * as sayIt from '../../lib/curriculum/say-it.ts';
import * as openAnswer from '../../lib/curriculum/open-answer.mjs';
import { AI_OTHER, AI_RIGHT, AI_WRONG, fakeOpenAnswerCheck } from '../helpers/fake-rewrite-check.mjs';
import * as participleReviewCard from '../../lib/curriculum/participle-review-card.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const vocabularyBank = JSON.parse(read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'));
const grammarSupport = JSON.parse(read('supabase-b1-b2/content/curriculum/grammar-use-it-support-weeks-01-04.json'));
const vocabularySupport = JSON.parse(read('supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json'));
const plain = (value) => JSON.parse(JSON.stringify(value));

/** Execute the actual server modules, with an in-memory Supabase, never live SQL. */
function load(path, modules, logs) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (name === '@/lib/curriculum/learner-instructions.mjs' || name === './learner-instructions.mjs') return learnerInstructions;
      if (name === './feedback-lines.mjs') return feedbackLines;
      if (name === './notice-forms.mjs') return noticeForms;
      if (name === './say-it') return sayIt;
      if (name === '@/lib/curriculum/open-answer.mjs' || name === './open-answer.mjs') return openAnswer;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    console: { error: (...args) => logs.push(args.map(String).join(' ')) },
  });
  return exports;
}

function setup({ failReview = false, failCard = false, failCompletion = false, failRead = false, currentWeek = 1, ai = {} } = {}) {
  const openAnswerCheck = fakeOpenAnswerCheck(ai);
  const tables = { week_grammar_attempts: [], week_vocabulary_attempts: [], week_skill_completions: [], error_review_cards: [] };
  const logs = [];
  const reviewUpdates = [];
  let sequence = 0;
  function addAttempt(table, item_id, answer, correct, user_id = 'learner', week_number = 1) {
    tables[table].push({
      id: String(sequence).padStart(5, '0'), user_id, week_number, item_id, answer, correct,
      created_at: new Date(1_700_000_000_000 + sequence++).toISOString(),
    });
  }

  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'learner' } } }) },
    rpc: async () => ({ data: currentWeek, error: null }),
    from(table) {
      if (!(table in tables)) throw new Error(`Unexpected table ${table}`);
      const filters = {};
      const oneOf = {};
      let orderBy = null;
      let rowLimit = Infinity;
      const selectRows = () => {
        let rows = tables[table].filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value)
          && Object.entries(oneOf).every(([key, values]) => values.includes(row[key])));
        if (orderBy) rows.sort((left, right) => {
          const comparison = String(left[orderBy.key] ?? '').localeCompare(String(right[orderBy.key] ?? ''));
          return orderBy.ascending ? comparison : -comparison;
        });
        return rows.slice(0, rowLimit);
      };
      const builder = {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        in(key, values) { oneOf[key] = values; return this; },
        order(key, options = {}) { orderBy = { key, ascending: options.ascending !== false }; return this; },
        limit(count) { rowLimit = count; return this; },
        range(start, end) {
          if (failRead) return Promise.resolve({ data: null, error: { message: 'private read failure' } });
          return Promise.resolve({ data: selectRows().slice(start, end + 1), error: null });
        },
        then(resolve, reject) {
          return Promise.resolve({ data: selectRows(), error: null }).then(resolve, reject);
        },
        maybeSingle() {
          const rows = tables[table].filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        },
        update(patch) {
          const updater = {
            eq(key, value) { filters[key] = value; return updater; },
            then(resolve, reject) {
              for (const row of tables[table]) {
                if (Object.entries(filters).every(([key, value]) => row[key] === value)) Object.assign(row, patch);
              }
              return Promise.resolve({ error: null }).then(resolve, reject);
            },
          };
          return updater;
        },
        async insert(row) {
          if (failCard) return { error: { code: 'XX999', message: 'private card failure' } };
          const duplicate = table === 'error_review_cards' && tables[table].some((existing) => existing.user_id === row.user_id
            && existing.category === row.category && existing.normalized_key === row.normalized_key);
          if (duplicate) return { error: { code: '23505', message: 'duplicate' } };
          // Real inserts get a generated id; the fake mirrors that so
          // follow-up updates by id match exactly one row.
          if (!row.id) row.id = `row-${tables[table].length}`;
          if (!row.created_at) row.created_at = new Date(1_700_000_000_000 + sequence++).toISOString();
          tables[table].push(row);
          return { error: null };
        },
        async upsert(row) {
          if (failCompletion) return { error: { message: 'private completion failure' } };
          const index = tables[table].findIndex((existing) => existing.user_id === row.user_id
            && existing.week_number === row.week_number && existing.skill === row.skill);
          if (index < 0) tables[table].push(row);
          else tables[table][index] = row;
          return { error: null };
        },
      };
      return builder;
    },
  };

  const grammar = load('lib/curriculum/learner-grammar.ts', {
    'server-only': {}, '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    './grammar-marking.mjs': grammarMarking,
    './week-sentence-support': { grammarUseItSupport: (week) => grammarSupport.weeks.find((entry) => entry.week === week) ?? null },
  }, logs);
  const vocabulary = load('lib/curriculum/learner-vocabulary-exercises.ts', {
    'server-only': {}, '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    '../../supabase-b1-b2/content/curriculum/vocab-sentence-support-weeks-01-04.json': vocabularySupport,
    './vocabulary-exercise-projection.mjs': vocabularyProjection,
  }, logs);
  const plan = load('lib/curriculum/week-practice-plan.ts', {
    'server-only': {}, '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    './learner-grammar': grammar, './learner-vocabulary-exercises': vocabulary,
    './vocabulary-review-link.mjs': vocabularyLinks, './week-practice.mjs': rules,
  }, logs);
  const attempts = load('lib/curriculum/week-practice-attempts.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    './vocabulary-marking.mjs': vocabularyMarking,
  }, logs);
  const savedMark = load('lib/curriculum/week-grammar-saved-mark.ts', {
    'server-only': {}, '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    './rewrite-feedback.mjs': rewriteFeedback, './learner-grammar-marking.mjs': learnerGrammarMarking,
  }, logs);
  const finish = load('lib/curriculum/week-practice-finish.ts', {
    'server-only': {}, './week-practice-plan': plan, './week-practice-attempts': attempts,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    './stored-current-week': { readStoredCurrentWeek: async () => currentWeek },
    './week-grammar-saved-mark': savedMark,
    './vocabulary-marking.mjs': vocabularyMarking,
    './rewrite-feedback.mjs': rewriteFeedback,
    './grammar-marking.mjs': grammarMarking,
    './week-practice-review.mjs': review, './week-practice.mjs': rules,
    './participle-practice.mjs': participlePractice,
    './participle-review-card.mjs': participleReviewCard,
    '@/lib/b1b2/week-vocab-review': { updateReviewFromWeeklyPractice: async (_db, userId, term, correct, _now, options) => {
      reviewUpdates.push({ userId, term, correct, ensureOnly: options?.ensureOnly });
      return { updated: !failReview };
    } },
  }, logs);
  const learnerReasons = learnerGrammarReasons;
  const fixedFeedback = load('lib/curriculum/fixed-answer-feedback.ts', {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    './vocabulary-meanings.json': JSON.parse(read('lib/curriculum/vocabulary-meanings.json')),
    './learner-grammar-reasons.mjs': learnerReasons,
    './grammar-marking.mjs': grammarMarking,
    './vocabulary-review-link.mjs': vocabularyLinks,
    './answer-feedback.mjs': answerFeedback,
    './vocabulary-hint.mjs': vocabularyHints,
  }, logs);
  const grammarMarkRoute = load('src/app/api/week/grammar/mark/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers }) } },
    '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '@/lib/curriculum/learner-grammar-marking.mjs': learnerGrammarMarking,
    '@/lib/b1b2/contractions.mjs': contractions,
    '@/lib/curriculum/grammar-marking.mjs': grammarMarking,
    '@/lib/curriculum/fixed-answer-feedback': fixedFeedback,
    '@/lib/curriculum/learner-grammar-reasons.mjs': learnerReasons,
    '@/lib/curriculum/answer-feedback.mjs': answerFeedback,
    '@/lib/curriculum/fix-feedback.mjs': fixFeedback,
    '@/utils/supabase/server': { createServerSupabase: async () => db },
    '@/lib/curriculum/stored-current-week': { readStoredCurrentWeek: async () => currentWeek },
    '@/utils/supabase/admin': { createAdminSupabase: () => db },
    '@/lib/curriculum/week-grammar-saved-mark': savedMark,
    '@/lib/curriculum/open-answer-check': openAnswerCheck.module,
  }, logs);
  const progress = load('lib/curriculum/week-practice-progress.ts', {
    'server-only': {}, '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': vocabularyBank,
    './vocabulary-marking.mjs': vocabularyMarking,
    '@/utils/supabase/server': { createServerSupabase: async () => db },
    './learner-grammar': grammar, './learner-vocabulary-exercises': vocabulary,
    './learner-grammar-reasons.mjs': learnerReasons,
    './fixed-answer-feedback': fixedFeedback,
    './week-practice-plan': plan, './week-practice-attempts': attempts, './week-grammar-saved-mark': savedMark,
    './rewrite-feedback.mjs': rewriteFeedback,
    './grammar-marking.mjs': grammarMarking,
    './week-practice.mjs': rules,
  }, logs);
  const route = load('src/app/api/week/practice/finish/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => db },
    '@/utils/supabase/admin': { createAdminSupabase: () => db },
    '@/lib/curriculum/week-practice-finish': finish,
  }, logs);
  return { ai: openAnswerCheck.calls, tables, addAttempt, reviewUpdates, logs, plan, progress, markGrammar: grammarMarkRoute.POST, finish: route.POST };
}
const request = (skill, extra = {}) => ({ json: async () => ({ week: 1, skill, ...extra }) });

test('typed Fix-it accepts a bare repair and full corrected sentence, but hides the key until the second miss', async () => {
  const rightBare = setup({ currentWeek: 1 });
  const bare = await rightBare.markGrammar({ json: async () => ({ week: 1, id: 'W1-F1', answer: 'moved' }) });
  assert.equal(bare.body.correct, true);
  assert.equal(bare.body.correctSentence, 'I moved to Leeds in 2023.');
  assert.match(bare.body.reason, /You used the past simple: moved/);
  assert.doesNotMatch(bare.body.reason, /;|\.\./);

  const rightFull = setup({ currentWeek: 1 });
  const full = await rightFull.markGrammar({ json: async () => ({ week: 1, id: 'W1-F1', answer: 'I moved to Leeds in 2023' }) });
  assert.equal(full.body.correct, true);

  const fixture = setup({ currentWeek: 1 });
  const post = (answer) => fixture.markGrammar({ json: async () => ({ week: 1, id: 'W1-F1', answer }) });
  const first = await post('have moved');
  assert.equal(first.body.retry, true);
  assert.equal(first.body.verdict, 'retry');
  assert.equal(first.body.correctSentence, null);
  assert.equal(first.body.correctAnswer, null);
  assert.equal(first.body.reason, null);
  assert.equal(first.body.feedback, undefined);
  assert.match(first.body.hint, /finished time/);
  const pending = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(pending.grammar.answers['W1-F1'].retry, true);
  assert.equal(pending.grammar.answers['W1-F1'].correctSentence, null);
  assert.equal(pending.grammar.answers['W1-F1'].reason, null);
  const second = await post('have moved');
  assert.equal(second.body.retry, false);
  assert.equal(second.body.correct, false);
  assert.equal(second.body.correctSentence, 'I moved to Leeds in 2023.');
  assert.ok(second.body.reason);
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
  const replay = await post('moved');
  assert.equal(replay.body.answer, 'have moved');
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
});

test('a wrong Fix answer gets its own first-try guidance without revealing the answer', async () => {
  // Task 49 (1.28): W1-F4 replaced the former W1-F2 (flatmate / cooked).
  const fixture = setup({ currentWeek: 1 });
  const first = await fixture.markGrammar({ json: async () => ({
    week: 1, id: 'W1-F4', answer: "I didn't recognise my old town because it was changed a lot.",
  }) });
  assert.equal(first.body.retry, true);
  assert.equal(first.body.correctSentence, null);
  assert.equal(first.body.hint, 'The town changed before I saw it again. Which tense shows the earlier action?');
});

test('typed grammar gap fills withhold the answer until the second wrong try and sentence feedback is not duplicated', async () => {
  const fixture = setup({ currentWeek: 4 });
  const post = (answer) => fixture.markGrammar({ json: async () => ({ week: 4, id: 'W4-G5', answer }) });

  const first = await post(['is', 'make']);
  assert.equal(first.status, 200, JSON.stringify(fixture.logs));
  assert.equal(first.body.retry, true);
  assert.equal(first.body.verdict, 'retry');
  assert.equal(first.body.correctAnswer, null);
  assert.equal(first.body.correctSentence, null);
  assert.equal(first.body.reason, null);
  assert.ok(first.body.hint);
  assert.equal(fixture.tables.week_grammar_attempts.length, 1);
  const reloaded = await fixture.progress.loadWeekPracticeProgress(4);
  assert.equal(reloaded.grammar.answers['W4-G5'].retry, true);
  assert.equal(reloaded.grammar.answers['W4-G5'].correctAnswer, null);
  assert.equal(reloaded.grammar.answers['W4-G5'].reason, null);
  const prematureFinish = await fixture.finish(request('grammar', { week: 4 }));
  assert.equal(prematureFinish.status, 400, 'a first wrong gap-fill is not final progress');

  const wrongSentence = 'Where is your car make?';
  const second = await post(['is', 'make']);
  assert.equal(second.status, 200, JSON.stringify(fixture.logs));
  assert.equal(second.body.retry, false);
  assert.equal(second.body.correct, false);
  assert.equal(second.body.correctSentence, 'Where was your car made?');
  assert.equal(second.body.answerSentence, wrongSentence);
  assert.equal(second.body.tries, 2);
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
  const reloadedFinal = await fixture.progress.loadWeekPracticeProgress(4);
  assert.equal(reloadedFinal.grammar.answers['W4-G5'].answerSentence, wrongSentence);

  const later = await post(['Where was your car made?', '']);
  assert.equal(later.body.correct, false, 'a third check replays the final result');
  assert.equal(later.body.answerSentence, wrongSentence);
  assert.equal(fixture.tables.week_grammar_attempts.length, 2, 'no third attempt is saved');
});

test('every typed grammar item in every week gets two tries, and the first wrong one sends no answer', async () => {
  const plain = (text) => String(text).toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();
  const steps = new Set();
  for (const { number: week, grammar } of details.weeks) {
    const fixture = setup({ currentWeek: week });
    const post = (id, answer) => fixture.markGrammar({ json: async () => ({ week, id, answer }) });
    for (const item of grammar.practice.items) {
      if (item.step === 'Use it') continue;
      if (item.options.length) continue;
      steps.add(item.step);
      const gaps = item.prompt.match(/___/g)?.length ?? 0;
      const wrong = gaps > 1 ? Array(gaps).fill('zzz') : 'zzz';
      const first = await post(item.id, wrong);
      assert.equal(first.status, 200, item.id);
      assert.equal(first.body.retry, true, `${item.id} gives a second try`);
      assert.equal(first.body.verdict, 'retry', item.id);
      assert.ok(first.body.hint, `${item.id} has a hint`);
      for (const field of ['correctAnswer', 'correctSentence', 'reason']) assert.equal(first.body[field] ?? null, null, `${item.id} ${field}`);
      // Nothing in the whole response is the answer.
      const sent = ` ${plain(JSON.stringify({ ...first.body, answer: null, answerSentence: null }))} `;
      const key = plain(Array.isArray(item.key) ? item.key.join(' ') : item.key);
      if (key.includes(' ')) assert.ok(!sent.includes(` ${key} `), `${item.id} sent its answer: ${sent}`);
      const saved = (await fixture.progress.loadWeekPracticeProgress(week)).grammar.answers[item.id];
      assert.equal(saved.retry, true, `${item.id} is still open after a reload`);
      assert.equal(saved.correctAnswer ?? null, null, item.id);
      assert.equal(saved.reason ?? null, null, item.id);

      const second = await post(item.id, wrong);
      assert.equal(second.body.retry, false, item.id);
      assert.equal(second.body.correct, false, item.id);
      assert.ok(second.body.correctSentence || second.body.correctAnswer, `${item.id} shows the answer now`);
      const done = (await fixture.progress.loadWeekPracticeProgress(week)).grammar.answers[item.id];
      assert.equal(done.retry ?? false, false, `${item.id} is final after a reload`);
    }
  }
  assert.deepEqual([...steps].sort(), ['Complete', 'Extra', 'Fix', 'Light', 'Review (this week)', 'Rewrite']);
});

test('a choice in the same grammar steps is still final on its first check', async () => {
  for (const { number: week, grammar } of details.weeks) {
    const fixture = setup({ currentWeek: week });
    for (const item of grammar.practice.items.filter((entry) => entry.options.length && entry.step !== 'Use it')) {
      const wrong = item.options.find((option) => item.whyNot?.[option]);
      assert.ok(wrong, item.id);
      const { body } = await fixture.markGrammar({ json: async () => ({ week, id: item.id, answer: wrong }) });
      assert.equal(body.retry ?? false, false, item.id);
      assert.equal(body.correct, false, item.id);
      assert.ok(body.correctSentence || body.correctAnswer, item.id);
    }
  }
});

test('Finish waits for the second try on a typed Extra or Light item', async () => {
  const fixture = setup({ currentWeek: 1 });
  const post = () => fixture.markGrammar({ json: async () => ({ week: 1, id: 'W1-L5', answer: 'zzz' }) });
  await post();
  assert.equal((await fixture.finish(request('grammar'))).status, 400, 'one wrong try is not an answer yet');
  await post();
  const finished = await fixture.finish(request('grammar'));
  assert.equal(finished.status, 200, JSON.stringify(finished.body));
});

test('a whole correct sentence in one gap is accepted on the second try', async () => {
  const fixture = setup({ currentWeek: 4 });
  const post = (answer) => fixture.markGrammar({ json: async () => ({ week: 4, id: 'W4-G5', answer }) });
  const first = await post(['is', 'make']);
  assert.equal(first.body.retry, true);
  const second = await post(['Where was your car made?', '']);
  assert.equal(second.body.correct, true);
  assert.equal(second.body.withHelp, true);
  assert.equal(second.body.tries, 2);
  assert.equal(second.body.answerSentence, 'Where was your car made?');
  assert.equal(fixture.tables.week_grammar_attempts.length, 2);
});

test('a correct gap-word answer is final on its first check and is saved', async () => {
  const fixture = setup({ currentWeek: 4 });
  const response = await fixture.markGrammar({ json: async () => ({ week: 4, id: 'W4-G5', answer: ['was', 'made'] }) });
  assert.equal(response.body.correct, true);
  assert.equal(response.body.tries, 1);
  assert.equal(response.body.withHelp, false);
  assert.equal(response.body.answerSentence, 'Where was your car made?');
  assert.equal(fixture.tables.week_grammar_attempts.length, 1);
});

test('Finish fails closed when stored progress is unavailable or the week is locked', async () => {
  for (const skill of ['grammar', 'vocabulary']) {
    for (const { currentWeek, week, status, error } of [
      { currentWeek: null, week: 1, status: 503, error: 'Could not check your progress.' },
      { currentWeek: 1, week: 2, status: 403, error: 'This week is not open yet.' },
    ]) {
      const fixture = setup({ currentWeek });
      const response = await fixture.finish(request(skill, { week }));
      assert.equal(response.status, status, `${skill}, week ${week}`);
      assert.equal(response.body.error, error);
      assert.equal(fixture.tables.week_skill_completions.length, 0);
      assert.equal(fixture.tables.error_review_cards.length, 0);
      assert.equal(fixture.reviewUpdates.length, 0);
    }
  }
});

test('Week 2 sentence repair and Week 3 word order produce clear, answerable Review cards', async () => {
  const fixture = setup({ currentWeek: 3 });
  fixture.addAttempt('week_grammar_attempts', 'W2-F2', "I'm visit my parents on Saturday because we arranged it last week.", false, 'learner', 2);
  fixture.addAttempt('week_grammar_attempts', 'W2-F2', "I'm visit my parents on Saturday because we arranged it last week.", false, 'learner', 2);
  fixture.addAttempt('week_grammar_attempts', 'W3-L1', 'What time you usually do get home?', false, 'learner', 3);
  fixture.addAttempt('week_grammar_attempts', 'W3-L1', 'What time you usually do get home?', false, 'learner', 3);

  assert.equal((await fixture.finish(request('grammar', { week: 2 }))).status, 200);
  assert.equal((await fixture.finish(request('grammar', { week: 3 }))).status, 200);
  const [future, order] = fixture.tables.error_review_cards;
  assert.equal(future.prompt_sentence, "I'm visit my parents on Saturday because we arranged it last week.");
  assert.equal(future.corrected_sentence, "I'm visiting my parents on Saturday because we arranged it last week.");
  assert.equal(future.context_sentence, null);
  assert.equal(order.prompt_sentence, 'What time you usually do get home?');
  assert.equal(order.corrected_sentence, 'What time do you usually get home?');
  assert.equal(order.context_sentence, 'Put the words in order: What time / you / usually / do / get home?');

  assert.equal((await fixture.finish(request('grammar', { week: 2 }))).status, 200);
  assert.equal((await fixture.finish(request('grammar', { week: 3 }))).status, 200);
  assert.equal(fixture.tables.error_review_cards.length, 2, 're-Finish deduplicates by the original exercise');
});

function sevenGrammarAnswers(fixture) {
  const values = [
    ['W1-M1', 'No', true], ['W1-M2', 'waiting', true], ['W1-M3', 'Yes', true],
    ['W1-C1', 'have moved', false], ['W1-C2', 'have made', true], ['W1-C7', 'had ... left', true],
    // "Did ... live" is Nearly now, not an accepted answer: an old false mark stays false.
    ['W1-C5', 'Did ... live', false],
  ];
  for (const [id, answer, correct] of values) fixture.addAttempt('week_grammar_attempts', id, answer, correct);
  // A wrong item is final only after its second check.
  fixture.addAttempt('week_grammar_attempts', 'W1-C1', 'have moved', false);
}

test('real finish route counts seven checked questions, adds only the wrong one, and reloads the same snapshot', async () => {
  const fixture = setup();
  sevenGrammarAnswers(fixture);
  fixture.addAttempt('week_grammar_attempts', 'W1-R1', 'optional rewrite', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-E4', 'optional extra', false);
  fixture.addAttempt('week_grammar_attempts', 'unknown', 'not a question', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-C4', 'other learner', false, 'someone-else');

  const response = await fixture.finish(request('grammar', { answered: 25, correct: 25, wrong: 0 }));
  assert.equal(response.status, 200);
  const summary = plain(response.body.summary);
  assert.deepEqual({ total: summary.total, answered: summary.answered, correct: summary.correct, wrong: summary.wrong },
    { total: 25, answered: 7, correct: 5, wrong: 2 });
  assert.equal(
    summary.sentence,
    "You answered 7 of 25. 5 were right. Good effort! You can come back and finish the other questions. Your 2 mistakes are now in Review. You can practise them from today.",
  );
  assert.equal(fixture.tables.error_review_cards.length, 2);
  assert.deepEqual(
    [...fixture.tables.error_review_cards.map((row) => row.prompt_sentence)].sort(),
    ['"___ you ever ___ in another country?" "No, not yet."', 'I ___ to Bristol three years ago.'].sort(),
    'both mistakes make a Review card',
  );
  assert.deepEqual(plain(fixture.tables.week_skill_completions[0]).answered, 7);
  const c1Card = fixture.tables.error_review_cards.find((row) => row.prompt_sentence === 'I ___ to Bristol three years ago.');
  assert.equal(c1Card?.corrected_sentence, 'I moved to Bristol three years ago.');

  const reloaded = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(reloaded.grammar.summary.sentence, summary.sentence);
  assert.equal(reloaded.grammar.summary.wrong, 2);
  assert.equal(reloaded.grammar.answers['W1-C5'].answer, 'Did ... live');
  assert.equal(reloaded.grammar.answers['W1-C5'].correct, false);
  assert.equal(reloaded.grammar.summary.scoreNeedsRefresh, false);
  assert.equal(fixture.tables.week_grammar_attempts.find((row) => row.item_id === 'W1-C5').correct, false,
    'reading a mark never rewrites the historical attempt');

  const repeat = await fixture.finish(request('grammar'));
  assert.equal(repeat.status, 200);
  assert.equal(repeat.body.summary.wrong, 2);
  assert.equal(fixture.tables.error_review_cards.length, 2, 'duplicate cards are not new mistakes');
  assert.equal(fixture.tables.week_skill_completions.length, 1);

  // A score is a snapshot until Finish is pressed again; returning to answer
  // another question does not silently change what was saved last time.
  fixture.addAttempt('week_grammar_attempts', 'W1-C4', 'was cooking', true);
  const changed = (await fixture.progress.loadWeekPracticeProgress(1)).grammar.summary;
  assert.equal(changed.sentence, summary.sentence);
  assert.equal(changed.scoreNeedsRefresh, true);
  const nextFinish = await fixture.finish(request('grammar'));
  assert.equal(nextFinish.body.summary.answered, 8);
  assert.equal(nextFinish.body.summary.correct, 6);
  assert.equal(nextFinish.body.summary.wrong, 2);
  assert.equal((await fixture.progress.loadWeekPracticeProgress(1)).grammar.summary.sentence, nextFinish.body.summary.sentence);
  assert.equal(fixture.tables.error_review_cards.length, 2);
});

test('vocabulary wrong answers use real word cards or a repair card, never an invented alias', async () => {
  const fixture = setup();
  fixture.addAttempt('week_vocabulary_attempts', 'V1-M1', 'a meaning', true);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-T1', 'challenge', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-T1', 'challenge', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-C1', 'made', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-C1', 'made', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-F1', 'decisive', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-F1', 'decisive', false);
  fixture.addAttempt('week_vocabulary_attempts', 'V1-S1', 'optional sentence', false);
  const response = await fixture.finish(request('vocabulary'));
  assert.equal(response.status, 200);
  assert.deepEqual(plain({ total: response.body.summary.total, answered: response.body.summary.answered,
    correct: response.body.summary.correct, wrong: response.body.summary.wrong }),
  { total: 16, answered: 4, correct: 1, wrong: 3 });
  assert.match(response.body.summary.sentence, /These words are new for you\. That's OK! Look at the words again/);
  assert.deepEqual(fixture.reviewUpdates, [{ userId: 'learner', term: 'make a big decision', correct: false, ensureOnly: true }]);
  assert.equal(fixture.tables.error_review_cards.length, 2);
  assert.equal(fixture.tables.error_review_cards[0].corrected_sentence, 'I joined a running club to make friends.');
  const reloaded = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(reloaded.vocabulary.summary.sentence, response.body.summary.sentence);
  assert.equal(reloaded.vocabulary.summary.wrong, 3);
});

test('older incomplete Review snapshots do not claim all mistakes were saved', async () => {
  for (const skill of ['grammar', 'vocabulary']) {
    const fixture = setup();
    fixture.tables.week_skill_completions.push({
      user_id: 'learner', week_number: 1, skill,
      answered: 2, correct: 1, total: skill === 'grammar' ? 25 : 16,
      review_count: 0, completed_at: '2025-01-01T00:00:00Z',
    });
    const summary = (await fixture.progress.loadWeekPracticeProgress(1))[skill].summary;
    assert.equal(summary.wrong, 1);
    assert.equal(summary.reviewMistakes, 0);
    assert.match(summary.sentence, /Good effort! Press Finish again to add your mistakes to Review\./);
    assert.doesNotMatch(summary.sentence, /mistakes are in Review/);
  }
});

test('zero checked fixed questions cannot be finished even if an optional answer exists', async () => {
  const fixture = setup();
  fixture.addAttempt('week_grammar_attempts', 'W1-R1', 'optional rewrite', true);
  const response = await fixture.finish(request('grammar', { correct: 25, total: 25 }));
  assert.equal(response.status, 400);
  assert.equal(response.body.remaining, 25);
  assert.equal(fixture.tables.week_skill_completions.length, 0);
  assert.equal(fixture.tables.error_review_cards.length, 0);
});

test('restored correct grammar without target-specific copy gets no generic reason', async () => {
  const fixture = setup({ currentWeek: 1 });
  const practicePlan = fixture.plan.practicePlan;
  fixture.plan.practicePlan = (skill, week) => {
    const result = practicePlan(skill, week);
    if (skill === 'grammar' && week === 1) {
      const item = result.items.find((entry) => entry.id === 'W1-C1');
      delete item.rule;
      delete item.reason;
    }
    return result;
  };
  fixture.addAttempt('week_grammar_attempts', 'W1-C1', 'moved', true);
  const restored = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(restored.grammar.answers['W1-C1'].correct, true);
  assert.equal(restored.grammar.answers['W1-C1'].reason, null);
});

test('the latest mark wins across pages and wrong multi-blank arrays restore and reach Review', async () => {
  const fixture = setup({ currentWeek: 4 });
  for (let index = 0; index < 500; index += 1) fixture.addAttempt('week_grammar_attempts', 'W4-G5', ['was', 'made'], true, 'learner', 4);
  fixture.addAttempt('week_grammar_attempts', 'W4-G5', ['is', 'make'], false, 'learner', 4);
  const response = await fixture.finish(request('grammar', { week: 4 }));
  assert.equal(response.status, 200);
  assert.deepEqual(plain({ answered: response.body.summary.answered, correct: response.body.summary.correct, wrong: response.body.summary.wrong }),
    { answered: 1, correct: 0, wrong: 1 });
  const reloaded = await fixture.progress.loadWeekPracticeProgress(4);
  assert.equal(reloaded.grammar.answers['W4-G5'].answer, 'is ... make');
  assert.equal(reloaded.grammar.answers['W4-G5'].correct, false);
  assert.equal(fixture.tables.error_review_cards[0].corrected_sentence, 'Where was your car made?');
});

test('old false grammar marks are corrected on read except the Nearly past-simple question', async () => {
  const fixture = setup();
  fixture.addAttempt('week_grammar_attempts', 'W1-F4', "i didn't recognise my old town because it had changed a lot", false);
  fixture.addAttempt('week_grammar_attempts', 'W1-C5', 'Did ... live', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-R2', 'when we arrived the film had already started', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-U1', 'my own sentence', false);
  fixture.tables.week_skill_completions.push({ user_id: 'learner', week_number: 1, skill: 'grammar',
    answered: 2, correct: 0, total: 25, review_count: 2, completed_at: '2025-01-01T00:00:00Z' });

  const loaded = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(loaded.grammar.answers['W1-F4'].correct, true);
  assert.equal(loaded.grammar.answers['W1-C5'].correct, false, '"Did ... live" is Nearly now, not an accepted answer');
  assert.equal(loaded.grammar.answers['W1-R2'].correct, true);
  assert.equal(loaded.grammar.answers['W1-U1'].correct, false, 'open answers are not guessed on read');
  assert.equal(loaded.grammar.summary.correct, 0, 'a completion is still a snapshot');
  assert.equal(loaded.grammar.summary.scoreNeedsRefresh, true);
  assert.ok(fixture.tables.week_grammar_attempts.every((row) => row.correct === false), 'the audit does not rewrite old rows');

  const finished = await fixture.finish(request('grammar'));
  assert.deepEqual(plain({ answered: finished.body.summary.answered, correct: finished.body.summary.correct, wrong: finished.body.summary.wrong }),
    { answered: 2, correct: 1, wrong: 1 });
  assert.equal(fixture.tables.error_review_cards.length, 1);
  assert.equal(fixture.tables.error_review_cards[0].prompt_sentence, '"___ you ever ___ in another country?" "No, not yet."');
  assert.equal((await fixture.progress.loadWeekPracticeProgress(1)).grammar.summary.scoreNeedsRefresh, false);
});

test('Rewrite reload and Finish ignore checks after the first final answer', async () => {
  for (const scenario of [
    { attempts: [['When we arrived, the film had already started.', true], ['The film started.', false]], answer: 'When we arrived, the film had already started.', correct: true, tries: 1, helped: false },
    { attempts: [['The film started.', false], ['When we arrived, the film had already started.', true], ['The film started again.', false]], answer: 'When we arrived, the film had already started.', correct: true, tries: 2, helped: true },
    { attempts: [['The film had already started when we arrived.', false], ['The film started.', false]], answer: 'The film had already started when we arrived.', correct: true, tries: 1, helped: false },
    { attempts: [['The film started.', false], ['The film was starting.', false], ['When we arrived, the film had already started.', true]], answer: 'The film was starting.', correct: false, tries: 2, helped: false },
  ]) {
    const fixture = setup();
    fixture.addAttempt('week_grammar_attempts', 'W1-M1', 'No', true);
    for (const [answer, correct] of scenario.attempts) fixture.addAttempt('week_grammar_attempts', 'W1-R2', answer, correct);
    const saved = (await fixture.progress.loadWeekPracticeProgress(1)).grammar.answers['W1-R2'];
    assert.equal(saved.answer, scenario.answer);
    assert.equal(saved.correct, scenario.correct);
    assert.equal(saved.tries, scenario.tries);
    assert.equal(saved.withHelp, scenario.helped);
    assert.equal(saved.retry, false);
    const finish = await fixture.finish(request('grammar'));
    assert.equal(finish.status, 200);
    assert.equal(finish.body.summary.answered, 1, 'optional Rewrites do not change the fixed-question score');
    assert.equal(fixture.tables.error_review_cards.length, 0);
  }
});

test('a later check marks a saved snapshot as stale even if its counts have not changed', async () => {
  const fixture = setup();
  fixture.addAttempt('week_grammar_attempts', 'W1-M1', 'No', true);
  await fixture.finish(request('grammar'));
  fixture.addAttempt('week_grammar_attempts', 'W1-M1', 'No', true);
  fixture.tables.week_grammar_attempts.at(-1).created_at = new Date(Date.now() + 5000).toISOString();
  const progress = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(progress.grammar.summary.correct, 1);
  assert.equal(progress.grammar.summary.scoreNeedsRefresh, true);
});

test('Review, completion and attempt-read failures do not claim a successful finish', async () => {
  for (const [config, skill, item] of [
    [{ failCard: true }, 'grammar', ['W1-C1', 'have moved', false]],
    [{ failReview: true }, 'vocabulary', ['V1-T1', 'challenge', false]],
    [{ failCompletion: true }, 'grammar', ['W1-M1', 'No', true]],
    [{ failRead: true }, 'grammar', ['W1-M1', 'No', true]],
  ]) {
    const fixture = setup(config);
    const table = skill === 'grammar' ? 'week_grammar_attempts' : 'week_vocabulary_attempts';
    fixture.addAttempt(table, ...item);
    // Wrong answers only become final, and trigger the Review write, on try two.
    if (item[2] === false) fixture.addAttempt(table, ...item);
    const response = await fixture.finish(request(skill));
    assert.equal(response.status, 503);
    assert.equal(fixture.tables.week_skill_completions.length, 0);
    assert.doesNotMatch(JSON.stringify(response.body), /private|XX999/);
  }
});

test('old completion records do not count optional answers as mistakes on reload', async () => {
  const fixture = setup();
  fixture.tables.week_skill_completions.push({ user_id: 'learner', week_number: 1, skill: 'grammar',
    answered: 25, correct: 6, total: 22, review_count: 15 });
  const loaded = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(loaded.grammar.summary.answered, 22);
  assert.equal(loaded.grammar.summary.correct, 6);
  assert.equal(loaded.grammar.summary.wrong, 16);
  assert.match(loaded.grammar.summary.sentence, /6 were right\./);
});

test('a participle slip in grammar practice creates that verb\'s one Review card, not a one-off sentence card', async () => {
  const fixture = setup();
  // "have know" (base after have) and "had went" (past simple after had) are
  // participle slips for shared-list verbs; both are final wrong answers.
  fixture.addAttempt('week_grammar_attempts', 'W1-G3', 'have know', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-G3', 'have know', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-G2', 'had went', false);
  fixture.addAttempt('week_grammar_attempts', 'W1-G2', 'had went', false);

  const response = await fixture.finish(request('grammar'));
  assert.equal(response.status, 200);
  assert.equal(fixture.tables.error_review_cards.length, 2);
  const keys = fixture.tables.error_review_cards.map((card) => card.normalized_key).sort();
  assert.deepEqual(keys, ['participle:go', 'participle:know']);
  const know = fixture.tables.error_review_cards.find((card) => card.normalized_key === 'participle:know');
  assert.equal(know.corrected_sentence, "I'd known her for years before we worked together.");
  assert.equal(know.prompt_sentence, "I'd ___ (know) her for years before we worked together.");
  assert.equal(know.card_format, 'cloze');
  assert.match(know.explanation, /past participle: known/);

  // Finishing again finds the same per-verb cards: no duplicates, and the
  // repeat mistake raises occurrence_count on the existing card.
  const repeat = await fixture.finish(request('grammar'));
  assert.equal(repeat.status, 200);
  assert.equal(fixture.tables.error_review_cards.length, 2, 're-Finish dedupes by verb');
  assert.equal(know.occurrence_count, 2);
});

test('an old take-on spelling mark is reinterpreted consistently on reload and finish, without rewriting it', async () => {
  const fixture = setup();
  fixture.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take on', true);
  const restored = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(restored.vocabulary.answers['V1-R1'].answer, 'take on');
  assert.equal(restored.vocabulary.answers['V1-R1'].correct, false);
  assert.equal(restored.vocabulary.answers['V1-R1'].retry, true);
  assert.equal(restored.vocabulary.answers['V1-R1'].correctAnswer, null);
  const premature = await fixture.finish(request('vocabulary'));
  assert.equal(premature.status, 400, 'a wrongly accepted first check is not a final item');
  assert.equal(fixture.tables.week_vocabulary_attempts[0].correct, true, 'no historic row is changed');
  fixture.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take up', true);
  const repaired = await fixture.progress.loadWeekPracticeProgress(1);
  assert.equal(repaired.vocabulary.answers['V1-R1'].correct, true);
  assert.equal(repaired.vocabulary.answers['V1-R1'].withHelp, true);
  const finished = await fixture.finish(request('vocabulary'));
  assert.equal(finished.status, 200);
  assert.equal(finished.body.summary.answered, 1);
  assert.equal(finished.body.summary.correct, 1);
});

test('hand-written Fix repairs wait for the second check on Finish, like gap fills', async () => {
  const pending = setup({ currentWeek: 1 });
  pending.addAttempt('week_grammar_attempts', 'W1-F1', 'I move to Leeds in 2023.', false);
  const restored = await pending.progress.loadWeekPracticeProgress(1);
  assert.equal(restored.grammar.answers['W1-F1'].retry, true);
  const premature = await pending.finish(request('grammar'));
  assert.equal(premature.status, 400, 'a pending Fix repair is not final progress');
  assert.equal(pending.tables.error_review_cards.length, 0);

  pending.addAttempt('week_grammar_attempts', 'W1-F1', 'I moved to Leeds in 2023.', true);
  const finished = await pending.finish(request('grammar'));
  assert.equal(finished.status, 200, JSON.stringify(pending.logs));
  assert.equal(finished.body.summary.answered, 1);
  assert.equal(finished.body.summary.correct, 1);
  assert.equal(pending.tables.error_review_cards.length, 0);

  const missed = setup({ currentWeek: 1 });
  missed.addAttempt('week_grammar_attempts', 'W1-F1', 'I move to Leeds in 2023.', false);
  missed.addAttempt('week_grammar_attempts', 'W1-F1', 'I am moving to Leeds in 2023.', false);
  const done = await missed.finish(request('grammar'));
  assert.equal(done.status, 200);
  assert.equal(done.body.summary.answered, 1);
  assert.equal(done.body.summary.correct, 0);
  assert.equal(done.body.summary.wrong, 1);
  assert.equal(missed.tables.error_review_cards.length, 1);
});

test('the gap text follows the two-try rule; choice items keep the first check', async () => {
  // Two wrong checks are final; the second is what reload and Finish show.
  const gapWrongFinal = setup();
  gapWrongFinal.addAttempt('week_vocabulary_attempts', 'V1-T1', 'memorable', false);
  gapWrongFinal.addAttempt('week_vocabulary_attempts', 'V1-T1', 'gradually', false);
  const restoredGap = await gapWrongFinal.progress.loadWeekPracticeProgress(1);
  assert.equal(restoredGap.vocabulary.answers['V1-T1'].answer, 'gradually');
  assert.equal(restoredGap.vocabulary.answers['V1-T1'].correct, false);
  assert.equal(restoredGap.vocabulary.answers['V1-T1'].retry, false);
  const finishedGap = await gapWrongFinal.finish(request('vocabulary'));
  assert.equal(finishedGap.status, 200);
  assert.equal(finishedGap.body.summary.answered, 1);
  assert.equal(finishedGap.body.summary.wrong, 1);

  // Wrong then right: final, marked correct, counted as correct with help.
  const gapSecondTry = setup();
  gapSecondTry.addAttempt('week_vocabulary_attempts', 'V1-T1', 'memorable', false);
  gapSecondTry.addAttempt('week_vocabulary_attempts', 'V1-T1', 'made a big decision', true);
  const restoredSecond = await gapSecondTry.progress.loadWeekPracticeProgress(1);
  assert.equal(restoredSecond.vocabulary.answers['V1-T1'].answer, 'made a big decision');
  assert.equal(restoredSecond.vocabulary.answers['V1-T1'].correct, true);
  assert.equal(restoredSecond.vocabulary.answers['V1-T1'].tries, 2);
  assert.equal(restoredSecond.vocabulary.answers['V1-T1'].withHelp, true);
  const finishedSecond = await gapSecondTry.finish(request('vocabulary'));
  assert.equal(finishedSecond.body.summary.answered, 1);
  assert.equal(finishedSecond.body.summary.correct, 1);
  assert.equal(finishedSecond.body.summary.wrong, 0);

  // A correct first check is final immediately; a stray later check is ignored.
  const gapFirstRight = setup();
  gapFirstRight.addAttempt('week_vocabulary_attempts', 'V1-T1', 'made a big decision', true);
  gapFirstRight.addAttempt('week_vocabulary_attempts', 'V1-T1', 'memorable', false);
  const restoredFirst = await gapFirstRight.progress.loadWeekPracticeProgress(1);
  assert.equal(restoredFirst.vocabulary.answers['V1-T1'].answer, 'made a big decision');
  assert.equal(restoredFirst.vocabulary.answers['V1-T1'].correct, true);
  assert.equal(restoredFirst.vocabulary.answers['V1-T1'].tries, 1);
  const finishedFirst = await gapFirstRight.finish(request('vocabulary'));
  assert.equal(finishedFirst.body.summary.correct, 1);

  // One wrong check restored as a pending retry is not scored yet.
  const gapPending = setup();
  gapPending.addAttempt('week_vocabulary_attempts', 'V1-T1', 'memorable', false);
  const restoredPending = await gapPending.progress.loadWeekPracticeProgress(1);
  assert.equal(restoredPending.vocabulary.answers['V1-T1'].retry, true);
  const finishedPending = await gapPending.finish(request('vocabulary'));
  assert.equal(finishedPending.status, 400);

  const choice = setup();
  choice.addAttempt('week_vocabulary_attempts', 'V1-C1', 'took', true);
  choice.addAttempt('week_vocabulary_attempts', 'V1-C1', 'made', false);
  const restoredChoice = await choice.progress.loadWeekPracticeProgress(1);
  assert.equal(restoredChoice.vocabulary.answers['V1-C1'].answer, 'took');
  assert.equal(restoredChoice.vocabulary.answers['V1-C1'].correct, true);
  const finishedChoice = await choice.finish(request('vocabulary'));
  assert.equal(finishedChoice.body.summary.answered, 1);
  assert.equal(finishedChoice.body.summary.correct, 1);
  assert.equal(finishedChoice.body.summary.wrong, 0);
});

test('unfinished and spelling-slip vocabulary feedback restores the same two-try state', async () => {
  const unfinished = setup({ currentWeek: 4 });
  unfinished.addAttempt('week_vocabulary_attempts', 'V4-R1', 'try the local fo', false, 'learner', 4);
  const first = (await unfinished.progress.loadWeekPracticeProgress(4)).vocabulary.answers['V4-R1'];
  assert.equal(first.retry, true);
  assert.equal(first.unfinished, true);
  assert.equal(first.correctAnswer, null);
  assert.equal(first.reason, null);
  unfinished.addAttempt('week_vocabulary_attempts', 'V4-R1', 'try the local food', true, 'learner', 4);
  const finished = (await unfinished.progress.loadWeekPracticeProgress(4)).vocabulary.answers['V4-R1'];
  assert.equal(finished.correct, true);
  assert.equal(finished.withHelp, true);
  assert.equal(finished.tries, 2);

  for (const [week, id, answer, word] of [[4, 'V4-R1', 'try the local fod', 'food'], [4, 'V4-R1', 'try the local foood', 'food'], [1, 'V1-R1', 'tak up', 'take']]) {
    const fixture = setup({ currentWeek: 4 });
    fixture.addAttempt('week_vocabulary_attempts', id, answer, true, 'learner', week);
    const saved = (await fixture.progress.loadWeekPracticeProgress(week)).vocabulary.answers[id];
    assert.equal(saved.correct, true, answer);
    assert.equal(saved.spelling, true, answer);
    assert.equal(saved.withHelp, true, answer);
    assert.equal(saved.reason, `Check the spelling: ${word}.`, answer);
    assert.doesNotMatch(saved.reason, /nearly/i);
  }
});

test('legacy extra typed vocabulary attempts cannot contradict the first final mark on reload and Finish', async () => {
  const firstCorrect = setup();
  firstCorrect.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take up', true);
  firstCorrect.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take on', false);
  const saved = await firstCorrect.progress.loadWeekPracticeProgress(1);
  assert.equal(saved.vocabulary.answers['V1-R1'].answer, 'take up');
  assert.equal(saved.vocabulary.answers['V1-R1'].correct, true);
  assert.equal(saved.vocabulary.answers['V1-R1'].tries, 1);
  const finished = await firstCorrect.finish(request('vocabulary'));
  assert.equal(finished.status, 200);
  assert.equal(finished.body.summary.answered, 1);
  assert.equal(finished.body.summary.correct, 1);
  assert.equal(finished.body.summary.wrong, 0);

  const twoWrong = setup();
  twoWrong.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take on', false);
  twoWrong.addAttempt('week_vocabulary_attempts', 'V1-R1', 'give up', false);
  twoWrong.addAttempt('week_vocabulary_attempts', 'V1-R1', 'take up', true);
  const wrong = await twoWrong.progress.loadWeekPracticeProgress(1);
  assert.equal(wrong.vocabulary.answers['V1-R1'].answer, 'give up');
  assert.equal(wrong.vocabulary.answers['V1-R1'].correct, false);
  assert.equal(wrong.vocabulary.answers['V1-R1'].tries, 2);
  assert.equal(wrong.vocabulary.answers['V1-R1'].retry, false);
  const finishedWrong = await twoWrong.finish(request('vocabulary'));
  assert.equal(finishedWrong.status, 200);
  assert.equal(finishedWrong.body.summary.correct, 0);
  assert.equal(finishedWrong.body.summary.wrong, 1);
  assert.equal(twoWrong.tables.week_vocabulary_attempts.length, 3, 'historic rows are not deleted or rewritten');
});

test('the Week 2 offer accepts a repeated subject as Correct with an explanatory note', async () => {
  for (const [answer, sentence] of [
    ["I'll help", "Wait, I'll help you carry that."],
    ['I will help', 'Wait, I will help you carry that.'],
  ]) {
    const fixture = setup({ currentWeek: 2 });
    const response = await fixture.markGrammar({ json: async () => ({ week: 2, id: 'W2-G5', answer }) });
    assert.equal(response.status, 200, JSON.stringify(fixture.logs));
    assert.equal(response.body.correct, true, answer);
    assert.equal(response.body.verdict, 'correct', answer);
    assert.equal(response.body.correctSentence, sentence, answer);
    assert.equal(response.body.reason, "You don't need to type 'I' — it's already in the sentence.", answer);
  }
});

test('correct typed grammar feedback shows the learner’s own full sentence and non-corrective accepted-answer notes', async () => {
  const opinionCases = [
    ['is going to be', 'I think it is going to be sunny at the weekend.', "You used going to: is going to be. Tip: with I think, we usually use will for an opinion: I think it'll be sunny."],
    ["'ll be", "I think it'll be sunny at the weekend.", "You used will for an offer or opinion: 'll be — with I think, we usually use will for an opinion."],
    ['will be', 'I think it will be sunny at the weekend.', "You used will for an offer or opinion: will be. Tip: Will be is the full form of 'll be and gives an opinion about the future."],
  ];
  for (const [answer, sentence, reason] of opinionCases) {
    const fixture = setup({ currentWeek: 2 });
    const response = await fixture.markGrammar({ json: async () => ({ week: 2, id: 'W2-E2', answer }) });
    assert.equal(response.status, 200, JSON.stringify(fixture.logs));
    assert.equal(response.body.correct, true, answer);
    assert.equal(response.body.verdict, 'correct');
    assert.equal(response.body.correctAnswer, null);
    assert.equal(response.body.correctSentence, sentence, answer);
    assert.equal(response.body.answerSentence, sentence, answer);
    assert.equal(response.body.reason, reason, answer);
    const restored = await fixture.progress.loadWeekPracticeProgress(2);
    assert.equal(restored.grammar.answers['W2-E2'].correctSentence, sentence, `restored ${answer}`);
    assert.equal(restored.grammar.answers['W2-E2'].reason, reason, `restored ${answer}`);
  }

  const timeClause = setup({ currentWeek: 2 });
  const response = await timeClause.markGrammar({ json: async () => ({ week: 2, id: 'W2-E3', answer: 'have landed' }) });
  assert.equal(response.status, 200, JSON.stringify(timeClause.logs));
  assert.equal(response.body.correct, true);
  assert.equal(response.body.correctSentence, 'Call me after you have landed.');
  assert.equal(response.body.reason, 'You used the present perfect: have landed. It shows the landing is finished first. Tip: we often use the present simple after after, when and as soon as: Call me after you land.');
  const restored = await timeClause.progress.loadWeekPracticeProgress(2);
  assert.equal(restored.grammar.answers['W2-E3'].correctSentence, 'Call me after you have landed.');
});

// ---- Fix and word-order questions: more than one correct answer ----

const OWN = 'I went to live in Leeds in 2023.';
const ask = (fixture, id, answer, week = 1) => fixture.markGrammar({ json: async () => ({ week, id, answer }) });
const DOWN = () => { throw new Error('private provider failure'); };

/** Give every counted question except `skip` its authored answer. */
function answerAllBut(fixture, week, skip) {
  const bank = details.weeks.find((entry) => entry.number === week).grammar.practice.items;
  for (const item of fixture.plan.practicePlan('grammar', week).items) {
    if (item.counted && !skip.includes(item.id)) {
      fixture.addAttempt('week_grammar_attempts', item.id, bank.find((entry) => entry.id === item.id).key, true, 'learner', week);
    }
  }
}

test('a correct Fix that is not our model answer is right, here and after a reload', async () => {
  const fixture = setup({ ai: { verdict: AI_RIGHT } });
  const { body } = await ask(fixture, 'W1-F1', OWN);
  assert.deepEqual([body.correct, body.verdict, body.correctSentence, body.withHelp], [true, 'correct', OWN, false]);
  assert.doesNotMatch(String(body.reason), /You used/, 'no praise for a form they may not have used');
  assert.equal(fixture.ai.charged, 1);
  assert.deepEqual(plain(fixture.ai.asked[0].exercise), { task: 'fix', practises: 'the past simple' });
  const saved = (await fixture.progress.loadWeekPracticeProgress(1)).grammar.answers['W1-F1'];
  assert.deepEqual([saved.correct, saved.correctSentence, saved.reason], [true, OWN, null]);
  // Sending it again replays the saved mark and asks no AI.
  const replay = await ask(fixture, 'W1-F1', 'zzz');
  assert.deepEqual([replay.body.correct, replay.body.answer, fixture.ai.charged], [true, OWN, 1]);
});

test('an authored answer or a proven mistake costs no AI check', async () => {
  const fixture = setup({ ai: { verdict: AI_RIGHT } });
  assert.equal((await ask(fixture, 'W1-F1', 'In 2023, I moved to Leeds.')).body.correct, true);
  const first = await ask(fixture, 'W1-F3', 'I was knowing her for years before we worked together.');
  assert.equal(first.body.retry, true);
  const second = await ask(fixture, 'W1-F3', 'I had knew her for years before we worked together.');
  assert.deepEqual([second.body.correct, second.body.retry, second.body.verdict], [false, false, 'nearly']);
  assert.equal(fixture.ai.charged, 0);
});

test('a wrong Fix from the AI hides the answer on the first try and says what is wrong on the second', async () => {
  const fixture = setup();
  const first = await ask(fixture, 'W1-F1', 'I moved at Leeds in 2023.');
  assert.deepEqual([first.body.retry, first.body.correctSentence, first.body.whyNot], [true, null, null]);
  assert.doesNotMatch(JSON.stringify(first.body), /One word is not right/);
  const second = await ask(fixture, 'W1-F1', 'I moved at Leeds in 2023.');
  assert.deepEqual([second.body.correct, second.body.correctSentence, second.body.whyNot], [false, 'I moved to Leeds in 2023.', AI_WRONG.reason]);
});

test('the word-order question accepts another natural order, and good English with other words is not wrong', async () => {
  const right = setup({ currentWeek: 3, ai: { verdict: AI_RIGHT } });
  assert.equal((await ask(right, 'W3-L1', 'What time do you get home usually?', 3)).body.correct, true);
  assert.equal(right.ai.asked[0].exercise.task, 'order');
  const { body } = await ask(setup({ currentWeek: 3, ai: { verdict: AI_RIGHT } }), 'W3-L1', 'When do you usually get home?', 3);
  assert.equal(body.notice.message, 'This is correct English, but use the words in the question.');
  assert.equal('correct' in body, false);
});

test('good English with another meaning is not a mistake; the second time shows one correct answer', async () => {
  const fixture = setup({ ai: { verdict: AI_OTHER } });
  const first = await ask(fixture, 'W1-F1', 'I visited Leeds in 2023.');
  assert.deepEqual([first.body.notice.message, first.body.notice.done, first.body.notice.correctSentence],
    ['This is correct English, but keep the meaning of the sentence above.', false, null]);
  assert.ok(first.body.notice.hint);
  let grammar = (await fixture.progress.loadWeekPracticeProgress(1)).grammar;
  assert.equal(grammar.answers['W1-F1'].notice.verdict, 'other');
  assert.equal(grammar.canFinish, false, 'the question is still open');
  const second = await ask(fixture, 'W1-F1', 'I visited Leeds in 2023.');
  assert.deepEqual([second.body.notice.done, second.body.notice.correctSentence], [true, 'I moved to Leeds in 2023.']);
  grammar = (await fixture.progress.loadWeekPracticeProgress(1)).grammar;
  assert.equal(grammar.canFinish, true);
});

for (const [name, ai] of Object.entries({
  'the AI is down': { verdict: DOWN },
  'the AI gives no verdict': { verdict: () => null },
  'there is no AI key': { hasKey: false },
  'the daily limit is reached': { limit: 'day' },
})) {
  test(`when ${name}, a Fix is unchecked and the learner still finishes the week`, async () => {
    const fixture = setup({ ai });
    answerAllBut(fixture, 1, ['W1-F1']);
    const { status, body } = await ask(fixture, 'W1-F1', OWN);
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(body), ['notice'], 'no mark of any kind');
    assert.deepEqual(plain(body.notice), {
      verdict: 'unchecked', done: true, message: "We couldn't check your answer.", answer: OWN, correctSentence: 'I moved to Leeds in 2023.', hint: null,
    });
    // No row that a report could read as a mistake.
    assert.ok(fixture.tables.week_grammar_attempts.every((row) => row.correct === true));

    // Reload: the same panel, nothing left to answer.
    const { grammar } = await fixture.progress.loadWeekPracticeProgress(1);
    assert.deepEqual(plain(grammar.answers['W1-F1'].notice), plain(body.notice));
    assert.deepEqual([grammar.remaining, grammar.canFinish], [0, true]);

    // Finish: the question is not in the score and not in Review.
    const finished = await fixture.finish(request('grammar'));
    assert.equal(finished.status, 200, JSON.stringify(finished.body));
    const total = fixture.plan.practicePlan('grammar', 1).items.filter((item) => item.counted).length;
    assert.deepEqual([finished.body.summary.total, finished.body.summary.correct, finished.body.summary.wrong], [total - 1, total - 1, 0]);
    assert.doesNotMatch(finished.body.summary.sentence, /mistake|finish the other/);
    assert.equal(fixture.tables.error_review_cards.length, 0);
  });
}

test('an unchecked answer uses no try: two real tries are still there, and a right one counts with help', async () => {
  let down = true;
  const fixture = setup({ ai: { verdict: () => (down ? DOWN() : AI_WRONG) } });
  await ask(fixture, 'W1-F1', OWN);
  down = false;
  const first = await ask(fixture, 'W1-F1', 'I moved at Leeds in 2023.');
  assert.deepEqual([first.body.retry, first.body.tries], [true, 1]);
  let grammar = (await fixture.progress.loadWeekPracticeProgress(1)).grammar;
  assert.equal(grammar.canFinish, true, 'a question that is done stays done');
  const right = await ask(fixture, 'W1-F1', 'I moved to Leeds in 2023.');
  assert.deepEqual([right.body.correct, right.body.withHelp], [true, true]);
  grammar = (await fixture.progress.loadWeekPracticeProgress(1)).grammar;
  assert.deepEqual([grammar.answers['W1-F1'].correct, grammar.answers['W1-F1'].notice ?? null], [true, null]);
});

test('too many checks in one minute saves nothing and asks the learner to wait', async () => {
  const fixture = setup({ ai: { limit: 'minute' } });
  const { status, body } = await ask(fixture, 'W1-F1', OWN);
  assert.equal(status, 429);
  assert.match(body.error, /wait a few seconds/);
  assert.equal(fixture.tables.week_grammar_attempts.length, 0);
});

test('gaps keep their fixed answers and never reach the AI', async () => {
  for (const { number: week, grammar } of details.weeks) {
    const fixture = setup({ currentWeek: week, ai: { verdict: AI_RIGHT } });
    for (const item of grammar.practice.items) {
      if (item.options.length || item.step === 'Use it' || !item.prompt.includes('___')) continue;
      const gaps = item.prompt.match(/___/g).length;
      const { body } = await ask(fixture, item.id, gaps > 1 ? Array(gaps).fill('zzz') : 'zzz', week);
      assert.equal(body.retry, true, item.id);
    }
    assert.equal(fixture.ai.charged, 0);
  }
});

test('the other modal in a permission gap is correct English: no mark, no try, no AI', async () => {
  for (const [id, other, right, sentence] of [
    ['W3-G5', ['Could', 'borrow'], ['Can', 'borrow'], 'Can I borrow your charger?'],
    ['W3-E3', ['can', 'ask'], ['Could', 'ask'], 'Could I ask you a question?'],
  ]) {
    const fixture = setup({ currentWeek: 3, ai: { verdict: AI_RIGHT } });
    const first = await ask(fixture, id, other, 3);
    assert.deepEqual(Object.keys(first.body), ['notice'], id);
    assert.deepEqual([first.body.notice.message, first.body.notice.done, first.body.notice.correctSentence],
      ['This is correct English, but use the words in brackets.', false, null]);
    // A real mistake after it still has both tries.
    const wrong = await ask(fixture, id, ['Must', other[1]], 3);
    assert.deepEqual([wrong.body.retry, wrong.body.tries], [true, 1], id);
    assert.equal((await ask(fixture, id, right, 3)).body.correct, true, id);

    // Twice: one correct answer, the learner can go on, and a reload keeps it.
    const twice = setup({ currentWeek: 3 });
    await ask(twice, id, other, 3);
    const second = await ask(twice, id, other, 3);
    assert.deepEqual([second.body.notice.done, second.body.notice.correctSentence], [true, sentence], id);
    const saved = (await twice.progress.loadWeekPracticeProgress(3)).grammar.answers[id];
    assert.deepEqual(plain(saved.notice), plain(second.body.notice), id);
    assert.ok(twice.tables.week_grammar_attempts.every((row) => row.correct === true));
    assert.equal(fixture.ai.charged + twice.ai.charged, 0);
  }
  // The whole sentence in one box, and a real mistake with the same modal.
  const fixture = setup({ currentWeek: 3 });
  assert.ok((await ask(fixture, 'W3-G5', ['Could I borrow your charger?', 'Could I borrow your charger?'], 3)).body.notice);
  assert.equal((await ask(fixture, 'W3-G5', ['Could', 'to borrow'], 3)).body.retry, true);
});

test('pilot: another correct form in a gap gets its message and hint: no mark, no try, no AI', async () => {
  for (const [id, week, other, right, sentence] of [
    ['W1-G2', 1, 'were going', 'had gone', 'By the time I got to the party, most people had gone home.'],
    ['W2-G2', 2, 'would enjoy', "'ll enjoy", "I'm sure you'll enjoy the course."],
    ['W3-VF1', 3, 'used to have to', 'had to', 'Last year I had to work every Saturday.'],
    ['W3-VF2', 3, 'has got to', 'has to', 'These days, my brother has to start work at six every morning.'],
    ['W3-G1', 3, "'ve got to work", 'have to work', "I have to work late tomorrow, so I can't come."],
    ['W3-G2', 3, "needn't bring", "don't have to bring", "You don't have to bring anything. We've got plenty of food."],
    ['W3-G2', 3, "don't need to bring", "don't have to bring", "You don't have to bring anything. We've got plenty of food."],
    ['W3-G4', 3, 'ought to talk', 'should talk', 'I think you should talk to your manager about it.'],
    ['W4-VF2', 4, 'got stolen', 'were stolen', 'Two paintings were stolen from the museum in 1990.'],
    ['W4-G2', 4, 'got delivered', 'were delivered', 'The letters were delivered yesterday afternoon.'],
  ]) {
    const item = details.weeks[week - 1].grammar.practice.items.find((entry) => entry.id === id);
    const fixture = setup({ currentWeek: week, ai: { verdict: AI_RIGHT } });
    const { notice } = (await ask(fixture, id, other, week)).body;
    assert.deepEqual([notice.message, notice.hint, notice.done, notice.correctSentence],
      ['This is correct English, but we practise another form here.', item.hint, false, null], id);
    // A real mistake after it still has both tries, and the practised form is right.
    const wrong = await ask(fixture, id, 'zzz', week);
    assert.deepEqual([wrong.body.retry, wrong.body.tries], [true, 1], id);
    assert.equal((await ask(fixture, id, right, week)).body.correct, true, id);
    // The second time the learner can go on, with one full correct sentence.
    const twice = setup({ currentWeek: week, ai: { verdict: AI_RIGHT } });
    await ask(twice, id, other, week);
    const second = (await ask(twice, id, other, week)).body.notice;
    assert.deepEqual([second.done, second.correctSentence], [true, sentence], id);
    assert.equal(fixture.ai.charged + twice.ai.charged, 0, id);
  }
});

test('the other correct gap answers the teacher chose are right', async () => {
  const chosen = {
    'W1-G2': ['had already gone', "'d already gone"], 'W1-E5': ['had already eaten', "'d already eaten"],
    'W1-V3': ["hadn't seen", 'had not seen'], 'W2-VF1': ['will never tell', "'ll never tell", "I'll never tell"],
    'W4-VF1': ['are still spoken'], 'W4-VF3': ['are still made'], 'W4-G1': ['is always held', "'s always held"],
  };
  for (const [id, answers] of Object.entries(chosen)) {
    const week = Number(id[1]);
    for (const answer of answers) {
      const { body } = await ask(setup({ currentWeek: week }), id, answer, week);
      assert.equal(body.correct, true, `${id}: ${answer}`);
      assert.ok(body.reason, `${id}: ${answer}`);
    }
  }
  assert.equal((await ask(setup({ currentWeek: 4 }), 'W4-VF3', 'still made', 4)).body.retry, true);
});
