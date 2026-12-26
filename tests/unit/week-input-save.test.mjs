import { weekAccessFor } from '../helpers/week-access.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { LEARNER_MESSAGES } from '../../lib/curriculum/learner-messages.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { markInputAnswer, projectInputQuestions } from '../../lib/curriculum/input-marking.mjs';
import * as inputAttempts from '../../lib/curriculum/input-attempts.mjs';
import * as inputFeedback from '../../lib/curriculum/input-feedback.mjs';
import * as reviewCards from '../../lib/curriculum/week-practice-review.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const reasons = JSON.parse(read('lib/curriculum/input-reasons.json'));
const questions = Object.fromEntries(['reading', 'listening'].map((skill) => [skill, details[skill].weeks[0].questions]));
const request = (body) => ({ json: async () => body });

/** Run the real route code with fake clients; never touch a real database. */
function route(path, dependencies, logs) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    '@/lib/curriculum/input-reasons.json': reasons,
    '@/lib/curriculum/input-marking.mjs': { markInputAnswer },
    '@/lib/curriculum/input-attempts.mjs': inputAttempts,
    '@/lib/curriculum/input-feedback.mjs': inputFeedback,
    '@/lib/curriculum/week-practice-review.mjs': reviewCards,
    ...dependencies,
  };
  runInNewContext(compiled, {
    exports,
    require: (name) => {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    console: { error: (...args) => logs.push(args.map((arg) => {
      if (arg && typeof arg === 'object' && 'message' in arg) return String(arg.message);
      return typeof arg === 'object' ? JSON.stringify(arg) : String(arg);
    }).join(' ')) },
  });
  return exports.POST;
}

function setup({ noAdmin = false, writeError = null, throwWrite = false, readError = null, previousReadError = null, throwPreviousRead = false, completionReadError = null, completionWriteError = null, throwCompletionWrite = false, trial = null } = {}) {
  const attempts = [];
  const completions = [];
  const logs = [];
  let refreshes = 0;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'learner-1' } } }) },
    rpc: async () => {
      throw new Error('task routes must not refresh progress');
    },
    from(table) {
      assert.equal(table, 'week_input_answers');
      const filters = {};
      const query = {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        then(resolve, reject) {
          const rows = attempts.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
          return Promise.resolve({ data: rows, error: readError }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const admin = noAdmin ? null : {
    from(table) {
      const filters = {};
      return {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        then(resolve, reject) {
          const rows = table === 'week_input_answers' ? attempts : [];
          const filtered = rows.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value));
          const previousLookup = Object.hasOwn(filters, 'item_id');
          if (table === 'week_input_answers' && previousLookup && throwPreviousRead) {
            return Promise.reject(new Error('private previous-answer read exception')).then(resolve, reject);
          }
          const error = table === 'week_input_answers' ? (previousLookup ? previousReadError : completionReadError) : null;
          return Promise.resolve({ data: filtered, error }).then(resolve, reject);
        },
        async upsert(row, options = {}) {
          if (table === 'week_input_submissions' && throwCompletionWrite) throw new Error('private completion database exception');
          if (table === 'week_input_submissions' && completionWriteError) return { error: { message: completionWriteError } };
          if (throwWrite) throw new Error('private database exception');
          if (writeError) return { error: { message: writeError } };
          if (table === 'week_input_answers') {
            const index = attempts.findIndex((existing) => existing.user_id === row.user_id && existing.week_number === row.week_number && existing.skill === row.skill && existing.item_id === row.item_id);
            if (index >= 0) attempts[index] = row;
            else attempts.push(row);
          } else if (table === 'week_input_submissions') {
            const exists = completions.some((existing) => existing.user_id === row.user_id && existing.week_number === row.week_number && existing.skill === row.skill);
            if (!exists || !options.ignoreDuplicates) completions.push(row);
          } else throw new Error(`Unexpected table: ${table}`);
          return { error: null };
        },
      };
    },
  };
  const dependencies = {
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/lib/curriculum/week-access': weekAccessFor(1),
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/curriculum/learner-week': { loadLearnerWeek: async () => ({
      reading: { questions: questions.reading },
      listening: { questions: questions.listening },
    }) },
    '@/lib/curriculum/load-listening-audio': { loadPlayableTrialAudio: async () => trial },
  };
  return {
    attempts, completions, logs,
    recoverCompletion: () => { completionReadError = null; completionWriteError = null; throwCompletionWrite = false; },
    refreshes: () => refreshes,
    mark: route('src/app/api/week/input/mark/route.ts', dependencies, logs),
    finish: route('src/app/api/week/input/route.ts', dependencies, logs),
  };
}

test('an input mark succeeds only after the answer is saved', async () => {
  const first = questions.reading[0];
  const wrongChoice = first.options.find((option) => option !== first.key);
  for (const config of [
    { noAdmin: true },
    { writeError: 'private SQL failure' },
    { throwWrite: true },
  ]) {
    const fixture = setup(config);
    const result = await fixture.mark(request({ week: 1, skill: 'reading', id: first.id, answer: wrongChoice }));
    assert.equal(result.status, 503);
    assert.equal(result.body.error, LEARNER_MESSAGES.saveFailed);
    assert.equal(fixture.attempts.length, 0);
    assert.ok(fixture.logs.length > 0, 'the cause is logged');
    assert.doesNotMatch(JSON.stringify(result.body), /SQL|private|admin/i);
  }
  const fixture = setup();
  const result = await fixture.mark(request({ week: 1, skill: 'reading', id: first.id, answer: wrongChoice }));
  assert.equal(result.status, 200);
  assert.equal(result.body.correct, false);
  assert.equal(fixture.attempts.length, 1);
  assert.equal(fixture.attempts[0].item_id, first.id);
});

test('a wrong fixed-choice gist answer is final on the first check and immediately shows its reason', async () => {
  const question = questions.reading.find((item) => item.id === 'R1-G1');
  const expectedReason = reasons.items.find((item) => item.id === question.id).reason;
  const wrong = question.options.find((option) => option !== question.key);
  const fixture = setup();
  const first = await fixture.mark(request({ week: 1, skill: 'reading', id: question.id, answer: wrong }));
  assert.equal(first.status, 200);
  assert.equal(first.body.correct, false);
  assert.equal(first.body.answer, wrong);
  assert.equal(first.body.reason, expectedReason);
  assert.equal(first.body.maxTries, 1);
  assert.equal(fixture.attempts.length, 1);

  const second = await fixture.mark(request({ week: 1, skill: 'reading', id: question.id, answer: question.key }));
  assert.equal(second.status, 200);
  assert.equal(second.body.correct, false, 'the saved first choice remains final');
  assert.equal(second.body.answer, wrong);
  assert.equal(second.body.reason, expectedReason);
  assert.equal(fixture.attempts.length, 1, 'a later request cannot replace the saved choice');
});

test('a completed input answer reports completion read or write failures so the learner can retry', async () => {
  const questionsForWeek = questions.reading;
  for (const config of [
    { completionReadError: { message: 'private completion read failure' } },
    { completionWriteError: 'private completion write failure' },
    { throwCompletionWrite: true },
  ]) {
    const fixture = setup(config);
    for (const question of questionsForWeek.slice(0, -1)) {
      fixture.attempts.push({
        user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(question),
      });
    }
    const final = questionsForWeek.at(-1);
    const result = await fixture.mark(request({ week: 1, skill: 'reading', id: final.id, answer: final.options[0] ?? 'gradually' }));
    assert.equal(result.status, 503, JSON.stringify(result.body));
    assert.match(result.body.error, /answer was saved.*task completion could not be saved/i);
    assert.equal(fixture.attempts.length, questionsForWeek.length, 'the checked answer remains saved for a retry');
    assert.equal(fixture.completions.length, 0);
    assert.ok(fixture.logs.length > 0, 'the completion error is logged');
    assert.doesNotMatch(JSON.stringify(result.body), /SQL|private|database/i);
  }
});

test('replaying a final answer retries a failed completion without replacing the saved answer', async () => {
  for (const config of [
    { completionReadError: { message: 'private completion read failure' } },
    { completionWriteError: 'private completion write failure' },
    { throwCompletionWrite: true },
  ]) {
    const fixture = setup(config);
    const final = questions.reading.at(-1);
    for (const question of questions.reading.slice(0, -1)) {
      fixture.attempts.push({ user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(question) });
    }
    const payload = { week: 1, skill: 'reading', id: final.id, answer: final.key };
    assert.equal((await fixture.mark(request(payload))).status, 503);
    assert.equal(fixture.attempts.at(-1).answer, final.key);
    assert.equal((await fixture.mark(request({ ...payload, answer: 'different answer' }))).status, 503);
    assert.equal(fixture.attempts.at(-1).answer, final.key, 'a failed replay must not overwrite a final answer');
    assert.equal(fixture.completions.length, 0);

    fixture.recoverCompletion();
    const retry = await fixture.mark(request({ ...payload, answer: 'different answer' }));
    assert.equal(retry.status, 200);
    assert.equal(retry.body.answer, final.key);
    assert.equal(retry.body.correct, true);
    assert.equal(fixture.completions.length, 1, 'the recovered completion is saved');
    assert.equal((await fixture.mark(request(payload))).status, 200);
    assert.equal(fixture.completions.length, 1, 'completion replays are idempotent');
  }
});

test('a first wrong typed check stays a retry even when completion reads are unavailable', async () => {
  const fixture = setup({ completionReadError: { message: 'private completion read failure' } });
  const question = questions.reading.at(-1);
  const first = await fixture.mark(request({ week: 1, skill: 'reading', id: question.id, answer: 'wrong answer' }));
  assert.equal(first.status, 200);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.reason, null);
  assert.equal(first.body.correctAnswer, null);
  assert.equal(fixture.attempts.length, 1);
  assert.equal(fixture.completions.length, 0);
});

test('a previous-answer read failure cannot overwrite a final choice or claim feedback', async () => {
  for (const config of [
    { previousReadError: { message: 'private previous-answer failure' } },
    { throwPreviousRead: true },
  ]) {
    const fixture = setup(config);
    const question = questions.reading[0];
    const original = { user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(question),
      answer: question.options[0], correct: true };
    fixture.attempts.push(original);
    const result = await fixture.mark(request({ week: 1, skill: 'reading', id: question.id, answer: question.options[1] }));
    assert.equal(result.status, 503);
    assert.equal(result.body.error, LEARNER_MESSAGES.saveFailed);
    assert.equal(fixture.attempts.length, 1);
    assert.deepEqual(fixture.attempts[0], original);
    assert.equal(fixture.completions.length, 0);
    assert.ok(fixture.logs.length > 0);
    assert.doesNotMatch(JSON.stringify(result.body), /private|database/i);
  }
});

test('bundled reading question IDs are accepted by Check and Finish, not legacy seeded IDs', async () => {
  // This is the exact safe projection rendered by the learner page. The mark
  // route and completion route both use the bundled details file, not the
  // potentially older syllabus_input_items rows.
  const displayed = projectInputQuestions(questions.reading);
  assert.deepEqual(displayed.map((question) => question.id), questions.reading.map((question) => question.id));

  const fixture = setup();
  const forged = await fixture.finish(request({ week: 1, skill: 'reading', answers: Object.fromEntries(questions.reading.map((q) => [q.id, 'answered'])) }));
  assert.equal(forged.status, 400);
  assert.equal(fixture.completions.length, 0);

  for (const question of questions.reading) {
    // A typed gap only finishes on a correct first check or a second check.
    const answer = question.options[0] ?? question.key;
    const result = await fixture.mark(request({ week: 1, skill: 'reading', id: question.id, answer }));
    assert.equal(result.status, 200, question.id);
  }
  assert.equal(fixture.attempts.length, questions.reading.length);
  assert.ok(fixture.attempts.some((row) => !row.correct), 'a checked wrong answer still counts as answered');
  assert.equal(fixture.completions.length, 1, 'the final checked answer also completes the task');
  const result = await fixture.finish(request({ week: 1, skill: 'reading' }));
  assert.equal(result.status, 200);
  assert.equal(result.body.saved, true);
  assert.equal(fixture.completions.length, 1);
  assert.equal(fixture.completions[0].week_number, 1);
  assert.equal(fixture.completions[0].skill, 'reading');
  assert.equal(fixture.refreshes(), 0, 'task requests read the stored value; a page visit owns the refresh');
});

test('a read failure cannot report a saved completion', async () => {
  const fixture = setup({ readError: { message: 'private read failure' } });
  const result = await fixture.finish(request({ week: 1, skill: 'reading' }));
  assert.equal(result.status, 503);
  assert.equal(result.body.error, LEARNER_MESSAGES.saveFailed);
  assert.ok(fixture.logs.some((line) => line.includes('private read failure')));
  assert.equal(fixture.completions.length, 0);
});

test('a completion-write failure never reports that the week was saved', async () => {
  for (const config of [{ noAdmin: true }, { writeError: 'private SQL failure' }, { throwWrite: true }]) {
    const fixture = setup(config);
    for (const question of questions.reading) {
      fixture.attempts.push({ user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(question) });
    }
    const result = await fixture.finish(request({ week: 1, skill: 'reading' }));
    assert.equal(result.status, 503);
    assert.equal(result.body.error, LEARNER_MESSAGES.saveFailed);
    assert.equal(fixture.completions.length, 0);
    assert.ok(fixture.logs.length > 0);
    assert.doesNotMatch(JSON.stringify(result.body), /SQL|private|admin/i);
  }
});

test('completion saves return the stored week without repeating the progress RPC', async () => {
  const fixture = setup();
  for (const question of questions.reading) {
    fixture.attempts.push({ user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(question) });
  }
  const result = await fixture.finish(request({ week: 1, skill: 'reading' }));
  assert.equal(result.status, 200);
  assert.equal(result.body.currentWeek, 1);
  assert.equal(fixture.refreshes(), 0);
});

test('listening completion uses the same approved-audio gate as the page', async () => {
  const unreleased = setup();
  assert.equal((await unreleased.finish(request({ week: 1, skill: 'listening' }))).status, 400);
  assert.equal(unreleased.completions.length, 0);

  const approved = setup({ trial: { audioUrl: 'https://example.test/approved.mp3' } });
  for (const question of questions.listening) {
    const result = await approved.mark(request({ week: 1, skill: 'listening', id: question.id, answer: question.options[0] ?? 'My answer' }));
    assert.equal(result.status, 200, question.id);
  }
  const result = await approved.finish(request({ week: 1, skill: 'listening' }));
  assert.equal(result.status, 200);
  assert.equal(approved.completions[0].skill, 'listening');
});

test('typed reading gaps show only a retry first, then You wrote and the highlighted source sentence', async () => {
  const fixture = setup();
  const body = { week: 1, skill: 'reading', id: 'R1-X2', answer: 'quickly' };
  const first = await fixture.mark(request(body));
  assert.equal(first.status, 200);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.correctAnswer, null);
  assert.equal(first.body.correctSentence, null);
  assert.equal(first.body.reason, null);
  assert.equal(first.body.sourceLine, null);

  const second = await fixture.mark(request(body));
  assert.equal(second.status, 200);
  assert.equal(second.body.retry, false);
  assert.equal(second.body.tries, 2);
  assert.equal(second.body.correct, false);
  assert.equal(second.body.answer, 'quickly');
  assert.equal(second.body.correctAnswer, 'gradually');
  assert.equal(second.body.correctSentence, 'Gradually, Manchester has started to feel like home.');
  assert.match(second.body.reason, /Gradually means slowly over time/);
  assert.equal(second.body.whyNot, null);
});

test('the typed reading feedback renders You wrote and the correct sentence', () => {
  const source = read('components/b1b2/WeekInputTask.tsx');
  assert.match(source, /marked\.answer && <p>You wrote: \{marked\.answer\}<\/p>/);
  assert.match(source, /<CorrectSentence sentence=\{marked\.correctSentence/);
  assert.match(source, /marked\.whyNot/);
});

test('saved input feedback restores choice finality and typed retries across every authored week', () => {
  const firstClock = '2026-01-01T00:00:00.000Z';
  const secondClock = '2026-01-01T00:00:01.000Z';
  for (const skill of ['reading', 'listening']) {
    for (const week of details[skill].weeks) {
      const choice = week.questions.find((item) => item.options.length > 0);
      const correct = choice.options.includes(choice.key) ? choice.key : /^(True|False)/i.exec(choice.key)?.[1];
      const wrong = choice.options.find((option) => option !== correct);
      const reviewed = reasons.items.find((item) => item.week === week.week && item.skill === skill && item.id === choice.id);
      const savedChoice = inputFeedback.restoreInputAnswer(choice, { answer: wrong, correct: false, created_at: firstClock, updated_at: firstClock }, reviewed);
      assert.equal(savedChoice.retry, false, `${choice.id}: a wrong choice is final`);
      assert.equal(savedChoice.answer, wrong);
      assert.equal(savedChoice.correctAnswer, correct);
      assert.equal(savedChoice.reason, markInputAnswer(choice, wrong).reason ?? reviewed.reason);
      assert.equal(savedChoice.sourceLine, reviewed.sourceLine);
      assert.equal(savedChoice.tries, 1);

      const typed = week.questions.find((item) => item.options.length === 0);
      const typedReason = reasons.items.find((item) => item.week === week.week && item.skill === skill && item.id === typed.id);
      const row = { answer: 'completely wrong', correct: false, created_at: firstClock, updated_at: firstClock };
      const retry = inputFeedback.restoreInputAnswer(typed, row, typedReason);
      assert.equal(retry.retry, true, `${typed.id}: a first wrong typed attempt is not final`);
      assert.equal(retry.tries, 1);
      assert.equal(retry.correctAnswer, null);
      assert.equal(retry.correctSentence, null);
      assert.equal(retry.reason, null);
      assert.equal(retry.sourceLine, null);
      assert.equal(retry.answer, row.answer);
      const final = inputFeedback.restoreInputAnswer(typed, { ...row, updated_at: secondClock }, typedReason);
      assert.equal(final.retry, false);
      assert.equal(final.tries, 2);
      assert.equal(final.correctAnswer, typed.key);
      assert.equal(final.reason, typedReason.reason);
      assert.equal(final.sourceLine, typedReason.sourceLine);
      const helped = inputFeedback.restoreInputAnswer(typed, { ...row, answer: typed.key, correct: true, updated_at: secondClock }, typedReason);
      assert.equal(helped.correct, true);
      assert.equal(helped.withHelp, true);
      assert.equal(helped.tries, 2);
    }
  }
});

test('saved input loader filters owner, week and known questions without projecting other keys', async () => {
  const week1 = details.reading.weeks.find((entry) => entry.week === 1);
  const choice = week1.questions[0];
  const typed = week1.questions.at(-1);
  const saved = [
    { user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: choice.id, answer: choice.options[1], correct: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
    // R1-X2 was rewritten in Task 49, so its answer is saved under its answer key.
    { user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: inputAttempts.inputAnswerKey(typed), answer: 'wrong', correct: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
    // An answer to the old R1-X2 ("Does she still go?") is not restored.
    { user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: 'R1-X2', answer: 'Yes', correct: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
    { user_id: 'someone-else', week_number: 1, skill: 'reading', item_id: week1.questions[1].id, answer: 'foreign', correct: true },
    { user_id: 'learner-1', week_number: 2, skill: 'reading', item_id: week1.questions[2].id, answer: 'other-week', correct: true },
    { user_id: 'learner-1', week_number: 1, skill: 'reading', item_id: 'gloss-1-1', answer: 'not a task question', correct: true },
  ];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'learner-1' } } }) },
    from(table) {
      assert.equal(table, 'week_input_answers');
      const filters = {};
      const query = {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        then(resolve, reject) {
          return Promise.resolve({ data: saved.filter((row) => Object.entries(filters).every(([key, value]) => row[key] === value)), error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const compiled = ts.transpileModule(read('lib/curriculum/week-input-answers.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const modules = {
    'server-only': {},
    '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json': details,
    './input-reasons.json': reasons,
    './input-feedback.mjs': inputFeedback,
    './input-attempts.mjs': inputAttempts,
    '@/utils/supabase/server': { createServerSupabase: async () => client },
  };
  const exports = {};
  runInNewContext(compiled, { exports, require: (name) => modules[name] ?? (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs' ? learnerMessages : (() => { throw new Error(`Unexpected dependency ${name}`); })()), console });
  const restored = await exports.loadSavedInputAnswers(1);
  assert.deepEqual(Object.keys(restored.reading).sort(), [choice.id, typed.id].sort());
  assert.equal(restored.reading[choice.id].retry, false);
  assert.equal(restored.reading[typed.id].retry, true);
  assert.equal(restored.reading[typed.id].correctAnswer, null);
  assert.equal(JSON.stringify(restored.reading[typed.id]).includes(typed.key), false, 'a first typed retry cannot leak its key');
  assert.equal(JSON.stringify(restored).includes('foreign'), false);
  assert.deepEqual(Object.keys(restored.listening), []);
  const page = read('src/app/week/[n]/[task]/page.tsx');
  assert.match(page, /initiallyAnswered=\{inputAnswers\.reading\}/);
  assert.match(page, /initiallyAnswered=\{inputAnswers\.listening\}/);
});
