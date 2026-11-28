import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHECK_INTERVAL_DAYS,
  GRADE_LABELS,
  gradeLabel,
  isFinished,
  isOneMoreCheck,
  scheduleFsrsReview,
} from '../../lib/b1b2/fsrs.ts';

/**
 * The four grades, on the two card states that matter:
 *
 *   - a card the learner has never reviewed ("a new card");
 *   - a card sitting on its one-more check, a week after a Good.
 *
 * The rules being pinned (requirement 1a-1d):
 *
 *   Easy  finished, never returns
 *   Good  one more check in about 7 days; right then, finished
 *   Again later today (same session), then tomorrow, normal FSRS spacing
 *   Hard  tomorrow, normal FSRS spacing
 *
 * Dates are compared with a tolerance, because FSRS's stability is a float and
 * the only promise made to the learner is "about a week".
 */

const NOW = new Date('2026-03-02T09:00:00.000Z');
const DAY = 86_400_000;

const newCard = {};
const atCheck = {
  due_at: NOW.toISOString(),
  reps: 3,
  stability: 4,
  difficulty: 5,
  fsrs_state: 2,
  interval_days: 1,
  check_due_at: NOW.toISOString(),
  last_review_at: new Date(NOW.getTime() - CHECK_INTERVAL_DAYS * DAY).toISOString(),
};

const daysAway = (iso) => (new Date(iso).getTime() - NOW.getTime()) / DAY;
const closeTo = (actual, expected, tolerance, message) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: got ${actual}, expected ~${expected}`);

// --- A new card -----------------------------------------------------------

test('Easy on a new card finishes it and it does not come back', () => {
  const next = scheduleFsrsReview(newCard, 'easy', NOW);
  assert.equal(next.finished, true);
  assert.equal(next.check_due_at, null);
  assert.equal(next.repeat_in_session, false);
});

test('Good on a new card comes back once, in about a week', () => {
  const next = scheduleFsrsReview(newCard, 'good', NOW);
  assert.equal(next.finished, false);
  closeTo(daysAway(next.due_at), CHECK_INTERVAL_DAYS, 0.01, 'the check is a week away');
  assert.equal(next.check_due_at, next.due_at, 'the next appearance is the one-more check');
  assert.equal(next.interval_days, CHECK_INTERVAL_DAYS);
});

test('Good on a new card has no ten-minute return', () => {
  // FSRS's own Good on a learning card is minutes away (its first step). Good
  // here is one more check in a week instead, and that is the whole point.
  const next = scheduleFsrsReview(newCard, 'good', NOW);
  assert.ok(daysAway(next.due_at) > 6, `Good came back in ${daysAway(next.due_at)} days`);
});

test('Again on a new card repeats later in this session, then tomorrow', () => {
  const next = scheduleFsrsReview(newCard, 'again', NOW);
  assert.equal(next.repeat_in_session, true, 'it comes back in this sitting');
  assert.equal(next.finished, false);
  closeTo(daysAway(next.due_at), 1, 0.01, 'the stored return is tomorrow');
  assert.equal(next.check_due_at, null, 'Again cancels a pending check');
});

test('Hard on a new card is back tomorrow and does not repeat in the session', () => {
  const next = scheduleFsrsReview(newCard, 'hard', NOW);
  assert.equal(next.repeat_in_session, false);
  assert.equal(next.finished, false);
  closeTo(daysAway(next.due_at), 1, 0.01, 'Hard is tomorrow');
  assert.equal(next.interval_days, 1);
  assert.equal(next.check_due_at, null);
});

// --- A card at its one-more check ----------------------------------------

test('Good at the one-more check finishes the card', () => {
  const next = scheduleFsrsReview(atCheck, 'good', NOW);
  assert.equal(next.finished, true);
  assert.equal(next.check_due_at, null);
  assert.equal(next.repeat_in_session, false);
});

test('Easy at the one-more check also finishes the card', () => {
  const next = scheduleFsrsReview(atCheck, 'easy', NOW);
  assert.equal(next.finished, true);
  assert.equal(next.check_due_at, null);
});

test('Again at the check drops the card back to normal spacing', () => {
  const next = scheduleFsrsReview(atCheck, 'again', NOW);
  assert.equal(next.finished, false);
  assert.equal(next.check_due_at, null, 'a failed check is no longer a pending check');
  assert.equal(next.repeat_in_session, true);
  closeTo(daysAway(next.due_at), 1, 0.01, 'back tomorrow');
});

test('Hard at the check drops the card back to normal spacing', () => {
  const next = scheduleFsrsReview(atCheck, 'hard', NOW);
  assert.equal(next.finished, false);
  assert.equal(next.check_due_at, null);
  assert.equal(next.repeat_in_session, false);
  closeTo(daysAway(next.due_at), 1, 0.01, 'back tomorrow');
});

// --- The memory state keeps moving ---------------------------------------

test('every grade still advances the FSRS memory state', () => {
  for (const grade of ['again', 'hard', 'good', 'easy']) {
    const next = scheduleFsrsReview(newCard, grade, NOW);
    assert.equal(next.reps, 1, `${grade} did not count the review`);
    assert.ok(next.stability > 0, `${grade} left stability at zero`);
    assert.ok(next.difficulty >= 1 && next.difficulty <= 10);
  }
});

test('a finished card is finished whatever arrives afterwards', () => {
  const finished = { ...atCheck, finished_at: NOW.toISOString() };
  for (const grade of ['again', 'hard', 'good', 'easy']) {
    const next = scheduleFsrsReview(finished, grade, NOW);
    assert.equal(next.finished, true, `${grade} resurrected a finished card`);
    assert.equal(next.check_due_at, null);
  }
});

// --- Reading the state ----------------------------------------------------

test('a card is at its one-more check only while it has a check date and no finish date', () => {
  assert.equal(isOneMoreCheck({ check_due_at: NOW.toISOString() }), true);
  assert.equal(isOneMoreCheck({ check_due_at: NOW.toISOString(), finished_at: NOW.toISOString() }), false);
  assert.equal(isOneMoreCheck({}), false);
  assert.equal(isFinished({ finished_at: NOW.toISOString() }), true);
  assert.equal(isFinished({}), false);
});

// --- The words on the buttons (requirement 1e) ----------------------------

test('the grade buttons say what happens, in plain words', () => {
  assert.equal(GRADE_LABELS.again, 'Again · later today');
  assert.equal(GRADE_LABELS.hard, 'Hard · tomorrow');
  assert.equal(GRADE_LABELS.good, 'Good · one more check in a week');
  assert.equal(GRADE_LABELS.easy, 'Easy · finished');
});

test('at the one-more check, Good says it finishes the card', () => {
  assert.equal(gradeLabel('good', { atCheck: true }), 'Good · finished');
  assert.equal(gradeLabel('good'), 'Good · one more check in a week');
  // The other buttons do not change, because their outcome does not.
  for (const grade of ['again', 'hard', 'easy']) {
    assert.equal(gradeLabel(grade, { atCheck: true }), GRADE_LABELS[grade]);
  }
});

test('no button promises a technical term', () => {
  for (const label of Object.values(GRADE_LABELS)) {
    assert.doesNotMatch(label, /fsrs|interval|stability|retention/i);
  }
});

// --- Where the grade is applied, and where it is not -----------------------

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('marking a card does not decide its fate: the grade does', () => {
  // A right answer used to master the card inside the check route, so it left
  // Review before the learner could press "Good · one more check in a week".
  const route = read('src/app/api/review/check-rewrite/route.ts');
  // (The comment above the code names the old function; the call must be gone.)
  assert.doesNotMatch(route, /rpc\('mark_error_card_mastered'/, 'the check route still masters cards');
  assert.match(route, /last_attempt_text: rawRewrite/, 'the attempt text is no longer recorded');
  // Nothing else in the app removes an error card behind the learner's back.
  for (const path of [
    'src/app/api/srs/review/route.ts',
    'components/b1b2/ErrorReviewStudio.tsx',
  ]) {
    assert.doesNotMatch(read(path), /rpc\('mark_error_card_mastered'/, `${path} still masters cards`);
  }
});

test('every grade is written through apply_review_grade, which reuses apply_fsrs_review', () => {
  const route = read('src/app/api/srs/review/route.ts');
  assert.match(route, /rpc\('apply_review_grade'/);
  assert.match(route, /p_check_due_at: nextFsrs\.check_due_at/);
  assert.match(route, /p_finished: nextFsrs\.finished/);
  assert.match(route, /p_seconds: seconds \?\? null/);
  const migration = read('supabase-b1-b2/migrations/0070_review_schedule_and_time.sql');
  assert.match(migration, /public\.apply_fsrs_review\(/, 'the wrapper stopped reusing the one implementation');
  // The mastery bonus moves with the decision: paid when a card is finished,
  // and only the first time.
  assert.match(migration, /if p_card_type = 'error' and p_finished and v_prev_finished is null then/);
});

test('migration 0070 extends the schema guard instead of rewriting it', () => {
  const migration = read('supabase-b1-b2/migrations/0070_review_schedule_and_time.sql');
  // Replacing verify_app_schema() wholesale is how one branch silently drops
  // another branch's inventory, so this migration patches the live definition.
  assert.doesNotMatch(migration, /create or replace function public\.verify_app_schema/);
  assert.match(migration, /select pg_get_functiondef\('public\.verify_app_schema\(\)'::regprocedure\) into v_definition/);
  assert.match(migration, /execute v_definition/);
  // apply_fsrs_review stays at eleven arguments: verify_app_schema() pins it.
  assert.doesNotMatch(migration, /create or replace function public\.apply_fsrs_review/);
  // The new columns and the wrapper are declared to the guard.
  for (const column of ['check_due_at', 'finished_at', 'first_reviewed_on', 'review_seconds']) {
    assert.match(migration, new RegExp(`'${column}'`), `${column} is missing from the guard patch`);
  }
  assert.match(migration, /apply_review_grade\|14/);
});

test('migration 0070 does not rewrite learner data', () => {
  const migration = read('supabase-b1-b2/migrations/0070_review_schedule_and_time.sql');
  // Only the function body updates cards (and only the card being graded), so
  // no top-level statement touches a row.
  assert.doesNotMatch(migration, /^update public\.(error_review_cards|vocab_cards)/mi, 'a backfill would change cards mid-schedule');
  assert.doesNotMatch(migration, /^delete from/mi);
  // The new columns are nullable, which reads as "on normal spacing, not
  // finished, never counted as new".
  assert.match(migration, /add column if not exists check_due_at\s+timestamptz/);
});

test('the live-state capture for 0070 records the function it must not break', () => {
  const notes = read('docs/rollouts/review-schedule-0070-live-before.md');
  assert.match(notes, /apply_fsrs_review\(p_card_type text/);
  assert.match(notes, /last_reviewed_on = current_date/);
  // Applying must follow the numeric-version rule, in one statement.
  assert.match(notes, /CONTENT_PIPELINE\.md` §3\.1/);
});
