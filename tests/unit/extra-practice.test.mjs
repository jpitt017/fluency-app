import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { EXTRA_INPUT_A_DAY, extraInputEntry, extraInputGoalReached, extraInputText, loadExtraInput, madridWeekStart, saveExtraInput } from '../../lib/curriculum/extra-input.mjs';
import { VOCABULARY_SIZE_TEST_AVAILABLE, saveExternalTestResult, testPointAfterWeek } from '../../lib/curriculum/external-tests.mjs';

const read = (path) => readFileSync(path, 'utf8');
const id = '11111111-1111-4111-8111-111111111111';

test('the week starts on Monday in Spain, as it does in the database', () => {
  assert.equal(madridWeekStart(new Date('2026-12-27T22:59:59Z')), '2026-12-21');
  assert.equal(madridWeekStart(new Date('2026-12-27T23:00:00Z')), '2026-12-28');
  assert.equal(madridWeekStart(new Date('2026-07-05T21:59:59Z')), '2026-06-29');
  assert.equal(madridWeekStart(new Date('2026-07-05T22:00:00Z')), '2026-07-06');
});

test('one entry is 1 to 180 minutes with a note of up to 200 characters', () => {
  const entry = { id, skill: 'listening', minutes: 20, note: ' A  podcast\nabout food ' };
  assert.deepEqual(extraInputEntry(entry), { ...entry, note: 'A podcast about food' });
  assert.ok(extraInputEntry({ ...entry, minutes: 180, note: '🎧'.repeat(200) }));
  assert.equal(extraInputEntry({ id, skill: 'reading', minutes: 1 }).note, '');
  for (const bad of [{ minutes: 0 }, { minutes: 181 }, { minutes: 1.5 }, { minutes: '20' }, { note: 'x'.repeat(201) }, { note: 5 }, { skill: 'writing' }, { id: 'x' }]) {
    assert.equal(extraInputEntry({ ...entry, ...bad }), null, JSON.stringify(bad));
  }
  assert.equal(extraInputText(0), '0 minutes this week · Goal: 40–60');
  assert.equal(extraInputText(1), '1 minute this week · Goal: 40–60');
  assert.equal(extraInputText(75), '75 minutes this week · Goal: 40–60');
  assert.deepEqual([0, 39, 40, 75].map(extraInputGoalReached), [false, false, true, true]);
});

test('a repeated tap is one entry; an 11th entry says so; before 0109 the form is not shown', async () => {
  const insert = (error) => ({ from: () => ({ insert: async () => ({ error }) }) });
  assert.deepEqual(await saveExtraInput(insert(null), {}), { ok: true, supported: true });
  assert.deepEqual(await saveExtraInput(insert({ code: '23505' }), {}), { ok: true, supported: true });
  assert.deepEqual(await saveExtraInput(insert({ code: 'PGRST205' }), {}), { ok: false, supported: false });
  assert.deepEqual(await saveExtraInput(insert({ code: 'P0001', message: 'Daily extra practice limit reached' }), {}), { ok: false, supported: true, dayFull: true });
  assert.match(read('supabase-b1-b2/migrations/0109_extra_words.sql'), new RegExp(`>= ${EXTRA_INPUT_A_DAY} then\\s+raise exception 'Daily extra practice limit reached'`));
  const query = { select: () => query, eq: () => query, gte: () => query, order: async () => ({ data: null, error: { code: 'PGRST205' } }) };
  assert.equal((await loadExtraInput({ from: () => query }, 'u')).supported, false);
});

test('extra minutes never decide when the next week opens', () => {
  for (const file of ['lib/curriculum/week-progress.ts', 'lib/curriculum/current-week.ts', 'lib/curriculum/stored-current-week.ts', 'lib/curriculum/week-tasks.mjs']) {
    assert.doesNotMatch(read(file), /extra_input|extra-input/, file);
  }
  const migration = read('supabase-b1-b2/migrations/0109_extra_words.sql');
  assert.doesNotMatch(migration.replace(/--[^\n]*/g, ''), /refresh_current_week|week_input_submissions/);
});

test('teachers get numbers only: no word, sentence or note reaches the console', () => {
  const migration = read('supabase-b1-b2/migrations/0109_extra_words.sql');
  const start = migration.indexOf('function public.teacher_get_extra_practice()');
  assert.doesNotMatch(migration.slice(start, migration.indexOf('end $$;', start)), /\be\.(?:term|sentence|meaning|word_key)|\bl\.note|\*\s*from/);
  const roster = read('lib/b1b2/data.ts');
  const loader = roster.slice(roster.indexOf('export async function loadTeacherRoster'), roster.indexOf('/* Teacher feedback'));
  assert.doesNotMatch(loader, /learner_extra_words|extra_input_log|review_time_daily/);
});

test('the vocabulary-size test is only a hook: nothing for a learner to see', async () => {
  assert.equal(VOCABULARY_SIZE_TEST_AVAILABLE, false);
  assert.deepEqual([0, 16, 32, 5].map(testPointAfterWeek), ['sign_up', 'stage_1_end', 'stage_2_end', null]);
  const calls = [];
  const admin = { from: (table) => ({ upsert: async (row) => { calls.push([table, row]); return { error: null }; } }) };
  const result = { userId: 'u', kind: 'vocabulary_size', point: 'sign_up', score: 4000, takenOn: '2026-12-23' };
  assert.equal((await saveExternalTestResult(admin, result)).ok, true);
  assert.equal(calls[0][0], 'external_test_results');
  for (const bad of [{ kind: 'other' }, { point: 'week_5' }, { score: null }, { takenOn: 'today' }]) {
    assert.equal((await saveExternalTestResult(admin, { ...result, ...bad })).ok, false);
  }
  assert.equal(calls.length, 1);
});
