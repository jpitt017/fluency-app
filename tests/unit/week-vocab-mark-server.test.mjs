import { weekAccessFor } from '../helpers/week-access.mjs';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as marking from '../../lib/curriculum/vocabulary-marking.mjs';
import * as links from '../../lib/curriculum/vocabulary-review-link.mjs';
import * as hints from '../../lib/curriculum/vocabulary-hint.mjs';

const source = readFileSync(new URL('../../src/app/api/week/vocabulary/mark/route.ts', import.meta.url), 'utf8');
const bank = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url)));

/** Execute the real marking route with a deterministic in-memory database. */
function setup({ signedIn = true, progressError = false, currentWeek = 1, adminAvailable = true, insertError = false, history = false, historyError = false } = {}) {
  const attempts = [];
  const reviewUpdates = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'learner' } : null } }) },
    rpc: async () => progressError ? { data: null, error: { message: 'private progress failure' } } : { data: currentWeek, error: null },
  };
  const admin = {
    from(table) {
      assert.equal(table, 'week_vocabulary_attempts');
      return {
        insert: async (row) => {
          if (insertError) return { error: { message: 'private storage failure' } };
          attempts.push(row);
          return { error: null };
        },
        select() {
          const filters = {};
          const ordering = [];
          const chain = {
            eq(field, value) { filters[field] = value; return chain; },
            order(field) { ordering.push(field); return chain; },
            then(resolve, reject) {
              if (historyError) return Promise.resolve({ data: null, error: { message: 'private history failure' } }).then(resolve, reject);
              if (!history) return Promise.resolve({ data: [], error: null }).then(resolve, reject);
              const rows = attempts
                .filter((row) => Object.entries(filters).every(([field, value]) => row[field] === value))
                .sort((a, b) => {
                  for (const field of ordering) {
                    const comparison = String(a[field] ?? '').localeCompare(String(b[field] ?? ''));
                    if (comparison) return comparison;
                  }
                  return 0;
                })
                .map((row) => ({ answer: row.answer, correct: row.correct, created_at: row.created_at ?? '' }));
              return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
            },
          };
          return chain;
        },
      };
    },
  };
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json': bank,
    '@/lib/curriculum/vocabulary-marking.mjs': marking,
    '@/lib/curriculum/vocabulary-review-link.mjs': links,
    '@/lib/curriculum/vocabulary-hint.mjs': hints,
    '@/lib/curriculum/fixed-answer-feedback': {
      vocabularyReveal: (weekNumber, id) => {
        const week = bank.weeks.find((entry) => entry.week === weekNumber);
        const typed = week?.typeTheWord.items.find((entry) => entry.id === id);
        if (!typed) return null;
        return {
          correctAnswer: typed.key,
          correctSentence: null,
          answerSentence: null,
          reason: null,
          whyNot: null,
          meaning: typed.meaning,
          example: typed.example,
          pattern: typed.pattern,
          word: typed.key,
          collocation: null,
          hint: typed.hint,
        };
      },
    },
    '@/lib/b1b2/week-vocab-review': { updateReviewFromWeeklyPractice: async (_admin, user, term, correct) => {
      reviewUpdates.push({ user, term, correct });
      return { updated: true };
    } },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => adminAvailable ? admin : null },
    '@/lib/curriculum/week-access': weekAccessFor(progressError ? null : currentWeek),
  };
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (name === '@/lib/curriculum/learner-messages.mjs' || name === './learner-messages.mjs') return learnerMessages;
      if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
      return modules[name];
    },
    console: { error() {} },
  });
  return { attempts, reviewUpdates, post: (body) => exports.POST({ json: async () => body }) };
}

const answer = (value) => ({ week: 1, id: 'V1-F1', answer: value });

function firstSentence(text) {
  const clean = String(text ?? '').trim();
  const match = /^[\s\S]*?[.!?](?:\s|$)/.exec(clean);
  return match ? match[0].trim() : clean;
}

function repeatsFirstSentence(text) {
  const clean = String(text ?? '').trim();
  const first = firstSentence(clean);
  return Boolean(first) && clean.slice(first.length).includes(first);
}

test('V1-F1 is deterministic for every option and the saved mark matches the response', async () => {
  const fixture = setup();
  const forms = [['decision', false], ['decisive', false], ['decide', false], ['indecisive', true]];
  for (let repetition = 0; repetition < 100; repetition += 1) {
    for (const [value, expected] of forms) {
      const response = await fixture.post(answer(value));
      assert.equal(response.status, 200, value);
      assert.equal(response.body.correct, expected, value);
      assert.equal(fixture.attempts.at(-1).answer, value);
      assert.equal(fixture.attempts.at(-1).correct, expected, value);
    }
  }
  assert.equal(fixture.attempts.length, 400);
  assert.equal(fixture.reviewUpdates.length, 0, 'word forms have no linked word card');
});

test('failed authentication, progress or saving cannot return or save a false mark', async () => {
  for (const [options, status] of [
    [{ signedIn: false }, 401],
    [{ currentWeek: 0 }, 403],
    [{ progressError: true }, 503],
    [{ adminAvailable: false }, 503],
    [{ insertError: true }, 503],
    [{ historyError: true }, 503],
  ]) {
    const fixture = setup(options);
    const response = await fixture.post(answer('indecisive'));
    assert.equal(response.status, status);
    assert.equal('correct' in response.body, false);
    assert.doesNotMatch(JSON.stringify(response.body), /private/);
    assert.equal(fixture.attempts.length, 0);
  }
  const fixture = setup();
  const invalid = await fixture.post(answer('not an option'));
  assert.equal(invalid.status, 400);
  assert.equal('correct' in invalid.body, false);
  assert.equal(fixture.attempts.length, 0);
});

test('a linked word is reviewed only after its actual mark is saved', async () => {
  const fixture = setup();
  const word = bank.weeks[0].match.items[0];
  const response = await fixture.post({ week: 1, id: word.id, answer: word.meaning });
  assert.equal(response.status, 200);
  assert.equal(response.body.correct, true);
  assert.equal(fixture.attempts[0].correct, true);
  assert.deepEqual(fixture.reviewUpdates, [{ user: 'learner', term: word.word, correct: true }]);
});


test('typed recall has two tries: retry first, then the answer, never a repeated prefix', async () => {
  const fixture = setup({ history: true, currentWeek: 3 });
  const body = { week: 3, id: 'V3-R1', answer: 'have nothing in common' };
  const first = await fixture.post(body);
  assert.equal(first.status, 200);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.tries, 1);
  assert.equal(first.body.feedback, 'Not quite. Try again.');
  assert.equal(first.body.correctAnswer, null);
  assert.equal(first.body.correctSentence, null);
  assert.equal(first.body.example, null);
  assert.equal(first.body.reason, null);
  assert.equal(first.body.hint, 'h___ a l__ i_ c_____');

  const second = await fixture.post(body);
  assert.equal(second.status, 200);
  assert.equal(second.body.retry, false);
  assert.equal(second.body.tries, 2);
  assert.equal(second.body.correct, false);
  assert.equal(second.body.answer, 'have nothing in common');
  assert.equal(second.body.correctAnswer, 'have a lot in common');
  assert.equal(second.body.reason, null);
  assert.equal(second.body.example, 'My sister and I have a lot in common — we both love hiking.');
  assert.equal(second.body.pattern, 'have a lot / nothing / something in common with someone');
  assert.equal(fixture.attempts.length, 2);

  // The exact bug: the component supplied "Not quite." and the old server
  // feedback supplied it again. This is the text the learner now sees.
  const visible = [
    'Not quite.',
    `Your answer: ${second.body.answer}`,
    `Correct: ${second.body.correctAnswer}`,
    second.body.reason,
    second.body.meaning && `Meaning: ${second.body.meaning}`,
    second.body.example && `Example: ${second.body.example}`,
    second.body.pattern && `Pattern: (${second.body.pattern})`,
  ].filter(Boolean).join(' ');
  assert.equal(repeatsFirstSentence(visible), false, visible);
  assert.doesNotMatch(visible, /Not quite\. Not quite\./);
  assert.match(visible, /My sister and I have a lot in common — we both love hiking\./);
  assert.match(visible, /\(have a lot \/ nothing \/ something in common with someone\)/);
});

test('a one- or two-letter slip is correct with help on the first check', async () => {
  for (const answer of ['have a lot in comon', 'have a lot in comman', 'have a lot in commomn']) {
    const fixture = setup({ currentWeek: 3 });
    const response = await fixture.post({ week: 3, id: 'V3-R1', answer });
    assert.equal(response.status, 200, answer);
    assert.equal(response.body.correct, true, answer);
    assert.equal(response.body.spelling, true, answer);
    assert.equal(response.body.withHelp, true, answer);
    assert.equal(response.body.verdict, 'correct', answer);
    assert.equal(response.body.reason, 'Check the spelling: common.', answer);
    assert.equal(response.body.nearly, false, answer);
    assert.equal(fixture.attempts[0].correct, true, answer);
  }
});

test('an unfinished last word gets Nearly and a second try without revealing food', async () => {
  const fixture = setup({ history: true, currentWeek: 4 });
  const request = (answer) => ({ week: 4, id: 'V4-R1', answer });
  const first = await fixture.post(request('try the local fo'));
  assert.equal(first.status, 200);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.nearly, true);
  assert.equal(first.body.verdict, 'nearly');
  assert.equal(first.body.feedback, 'Nearly. Finish the last word. Try again.');
  assert.equal(first.body.correctAnswer, null);
  assert.equal(first.body.reason, null);
  assert.equal(first.body.example, null);
  const second = await fixture.post(request('try the local food'));
  assert.equal(second.body.correct, true);
  assert.equal(second.body.withHelp, true);
  assert.equal(second.body.tries, 2);
  assert.equal(second.body.verdict, 'correct');
  const replay = await fixture.post(request('try the local fo'));
  assert.equal(replay.body.answer, 'try the local food');
  assert.equal(replay.body.withHelp, true);
  assert.equal(fixture.attempts.length, 2);
});

test('complete-word food slips and tak up have one correct-with-help verdict', async () => {
  for (const [week, id, answer, expected] of [
    [4, 'V4-R1', 'try the local fod', 'food'],
    [4, 'V4-R1', 'try the local foood', 'food'],
    [1, 'V1-R1', 'tak up', 'take'],
  ]) {
    const fixture = setup({ history: true, currentWeek: 4 });
    const response = await fixture.post({ week, id, answer });
    assert.equal(response.body.correct, true, answer);
    assert.equal(response.body.verdict, 'correct', answer);
    assert.equal(response.body.withHelp, true, answer);
    assert.equal(response.body.nearly, false, answer);
    assert.equal(response.body.reason, `Check the spelling: ${expected}.`, answer);
    assert.doesNotMatch(response.body.feedback, /nearly/i, answer);
    const replay = await fixture.post({ week, id, answer: 'not the answer' });
    assert.equal(replay.body.answer, answer);
    assert.equal(replay.body.reason, response.body.reason);
    assert.equal(replay.body.withHelp, true);
    assert.equal(replay.body.nearly, false);
  }
});

test('a second-try exact answer is correct with help after a first wrong try', async () => {
  const fixture = setup({ history: true, currentWeek: 3 });
  await fixture.post({ week: 3, id: 'V3-R1', answer: 'have nothing in common' });
  const response = await fixture.post({ week: 3, id: 'V3-R1', answer: 'have a lot in common' });
  assert.equal(response.body.correct, true);
  assert.equal(response.body.withHelp, true);
  assert.equal(response.body.spelling, false);
  assert.equal(response.body.reason, null);
});

test('take on is wrong on try one, then the correct answer succeeds with help', async () => {
  const fixture = setup({ history: true });
  const first = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take on' });
  assert.equal(first.body.correct, false);
  assert.equal(first.body.retry, true);
  assert.equal(first.body.correctAnswer, null);
  assert.equal(fixture.attempts[0].correct, false);
  const second = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take up' });
  assert.equal(second.body.correct, true);
  assert.equal(second.body.withHelp, true);
  assert.equal(second.body.tries, 2);
  const stale = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take on' });
  assert.equal(stale.body.correct, true);
  assert.equal(stale.body.answer, 'take up');
  assert.equal(fixture.attempts.length, 2);
});

test('a correct first typed check is final; a previously mis-marked real word can be retried', async () => {
  const final = setup({ history: true });
  await final.post({ week: 1, id: 'V1-R1', answer: 'take up' });
  const stale = await final.post({ week: 1, id: 'V1-R1', answer: 'take on' });
  assert.equal(stale.body.correct, true);
  assert.equal(stale.body.answer, 'take up');
  assert.equal(stale.body.tries, 1);
  assert.equal(final.attempts.length, 1);

  const legacy = setup({ history: true });
  legacy.attempts.push({ user_id: 'learner', week_number: 1, item_id: 'V1-R1', answer: 'take on', correct: true });
  const repair = await legacy.post({ week: 1, id: 'V1-R1', answer: 'take up' });
  assert.equal(repair.body.correct, true);
  assert.equal(repair.body.withHelp, true);
  assert.equal(repair.body.tries, 2);
  assert.equal(legacy.attempts[0].correct, true, 'historic data is not rewritten');
});

test('typed vocabulary replay breaks tied timestamps the same way as reload and Finish', async () => {
  const fixture = setup({ history: true });
  const time = '2026-01-01T00:00:00.000Z';
  fixture.attempts.push(
    { id: 'b', created_at: time, user_id: 'learner', week_number: 1, item_id: 'V1-R1', answer: 'take on', correct: false },
    { id: 'a', created_at: time, user_id: 'learner', week_number: 1, item_id: 'V1-R1', answer: 'take up', correct: true },
  );
  const replay = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take on' });
  assert.equal(replay.body.answer, 'take up');
  assert.equal(replay.body.correct, true);
  assert.equal(replay.body.tries, 1);
  assert.equal(replay.body.withHelp, false);
});

test('a replayed final typed answer keeps its saved Word list help', async () => {
  const fixture = setup({ history: true });
  const first = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take up', usedWordList: true });
  assert.equal(first.body.correct, true);
  assert.equal(first.body.withHelp, true);
  assert.equal(fixture.attempts.length, 2, 'the answer and help marker were saved');
  const replay = await fixture.post({ week: 1, id: 'V1-R1', answer: 'take on' });
  assert.equal(replay.body.answer, 'take up');
  assert.equal(replay.body.correct, true);
  assert.equal(replay.body.withHelp, true);
  assert.equal(fixture.attempts.length, 2, 'a stale tab cannot write an extra attempt');
});
