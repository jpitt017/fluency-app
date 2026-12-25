import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DAILY_LIMITS,
  PART3_CONVERSATION_UNITS,
  UNITS,
  exemptUserIds,
  isExemptUser,
  unitsFor,
  weekPracticeMargin,
  weekPracticeUnits,
  weekWorstCaseUnits,
} from '../../lib/b1b2/ai-usage-costs.mjs';
import { dailyLimitMessage } from '../../lib/b1b2/usage-messages.mjs';
import { MIN_USABLE_SPEECH_SECONDS, NOT_HEARD_MESSAGE, isTooShortRecording } from '../../lib/b1b2/speaking-feedback.mjs';

/**
 * Task 34c · E1 and E2.
 *
 * E2 — report the current limits and the price of each request, and set the
 * prices so one full week in one sitting fits inside the free allowance with
 * about 30% margin. Tester/owner ids are exempt through an env allowlist, with
 * no migration.
 * E1 — a recording under ~2 s or with no usable transcript is not a take.
 */

const read = (path) => readFileSync(path, 'utf8');

test('E2: the limits are the ones migration 0035 applies', () => {
  // Stated in the code so a future change cannot drift away from the database.
  assert.deepEqual(DAILY_LIMITS, { free: 30, pilot: 120, pro: 180, staff: 1000 });
  const sql = read('supabase-b1-b2/migrations/0035_ai_pilot_limits.sql');
  for (const limit of [30, 120, 180, 1000]) assert.match(sql, new RegExp(`\\b${limit}\\b`));
});

test('E2: every endpoint costs one unit and Part 3 costs four per conversation', () => {
  const endpoints = [
    '/api/speaking/evaluate',
    '/api/speaking/chat',
    '/api/speaking/transcribe',
    '/api/week/speaking/check',
    '/api/writing/correct',
    '/api/review/check-rewrite',
    '/api/mediation/feedback',
  ];
  for (const endpoint of endpoints) {
    assert.equal(UNITS[endpoint], 1, endpoint);
    assert.equal(unitsFor(endpoint), 1, endpoint);
  }
  assert.equal(PART3_CONVERSATION_UNITS, 4);
  assert.equal(unitsFor('/api/not-a-real-endpoint'), 1, 'an unknown endpoint is still one request');
});

test('E2: one full week in one sitting fits inside the free allowance with roughly 30% margin', () => {
  const units = weekPracticeUnits();
  assert.ok(units <= DAILY_LIMITS.free, `${units} units fit in ${DAILY_LIMITS.free}`);
  assert.ok(weekPracticeMargin() >= 0.3, `${Math.round(weekPracticeMargin() * 100)}% left for one full week`);
  // Even the worst case — every retry on every part — still fits.
  assert.ok(weekWorstCaseUnits() <= DAILY_LIMITS.free, `${weekWorstCaseUnits()} units in the worst case`);
});

test('E2: the routes charge the costs the budget assumes', () => {
  const cases = [
    ['src/app/api/speaking/evaluate/route.ts', /enforceAiUsage\([^)]*,\s*1\)/],
    ['src/app/api/speaking/transcribe/route.ts', /enforceAiUsage\([^)]*,\s*1\)/],
    ['src/app/api/writing/correct/route.ts', /enforceAiUsage\([^)]*,\s*1\)/],
    ['src/app/api/week/speaking/check/route.ts', /enforceAiUsage\([^)]*,\s*1\)/],
  ];
  for (const [path, pattern] of cases) assert.match(read(path), pattern, path);
  // Part 3 is charged once, on the first turn of the conversation.
  assert.match(read('src/app/api/speaking/part3/turn/route.ts'), /conversationStarted \? 0 : PART3_CONVERSATION_UNITS/);
});

test('E2: a tester or the owner is exempt through an env allowlist, with no migration', () => {
  const owner = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const env = { AI_LIMIT_EXEMPT_USER_IDS: `${owner}, ${other.toUpperCase()}` };
  assert.equal(isExemptUser(owner, env), true);
  assert.equal(isExemptUser(other, env), true, 'ids are compared case-insensitively');
  assert.equal(isExemptUser('33333333-3333-4333-8333-333333333333', env), false);
  assert.equal(isExemptUser(owner, {}), false);
  assert.deepEqual([...exemptUserIds({ AI_LIMIT_EXEMPT_USER_IDS: 'not-a-uuid, ,' })], []);
  assert.deepEqual(
    [...exemptUserIds({ NEXT_PUBLIC_AI_LIMIT_EXEMPT_USER_IDS: owner })],
    [],
    'a browser-exposed variable must never grant a server limit exemption',
  );
});

test('E2: the guard charges nothing for an exempt user and reports the exemption', () => {
  const guard = read('lib/b1b2/ai-guard.ts');
  assert.match(guard, /if \(isExemptUser\(user\.id, process\.env\)\)/);
  assert.match(guard, /'X-AI-Units-Charged': '0'/);
  assert.match(guard, /'X-AI-Usage-Exempt': 'true'/);
  // An authorised, uncharged turn still reports the real daily remainder.
  assert.match(guard, /const readOnly = Math\.round\(Number\(units\)\) === 0;/);
  assert.match(guard, /get_ai_usage_status/);
});

test('E2: the limit message says when the allowance resets', () => {
  assert.equal(dailyLimitMessage('pilot', false), "You've used today's AI feedback. You can practise again tomorrow.");
});

test('E1: a recording under two seconds is not a take', () => {
  assert.equal(MIN_USABLE_SPEECH_SECONDS, 2);
  assert.equal(isTooShortRecording({ seconds: 0.8 }), true);
  assert.equal(isTooShortRecording({ seconds: 1.9 }), true);
  assert.equal(isTooShortRecording({ seconds: 2 }), false);
  assert.equal(isTooShortRecording({ seconds: 12 }), false);
  // An unknown duration is not treated as too short: the transcript decides.
  assert.equal(isTooShortRecording({ seconds: null }), false);
  assert.equal(isTooShortRecording(null), false);
});

test('E1: both saved-recording routes refuse an unusable recording and say the same thing', () => {
  const week = read('src/app/api/week/speaking/check/route.ts');
  assert.match(week, /isTooShortRecording\(fluency\)/);
  assert.equal(NOT_HEARD_MESSAGE, "We didn't hear enough. Please record again.");
  assert.match(week, /NOT_HEARD_MESSAGE/);
  // The check is given back (behaviour: week-speaking-server.test.mjs).
  assert.match(week, /outcome = 'unheard';/);

  const part3 = read('src/app/api/speaking/part3/turn/route.ts');
  assert.match(part3, /isTooShortRecording\(fluencyFromWhisper\(transcript, transcription\)\)/);
  assert.match(part3, /NOT_HEARD_MESSAGE/);
  assert.match(read('src/app/api/speaking/evaluate/route.ts'), /NOT_HEARD_MESSAGE/);
  assert.match(read('src/app/api/speaking/transcribe/route.ts'), /NOT_HEARD_MESSAGE/);
});
