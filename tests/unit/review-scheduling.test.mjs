import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gradeLabel, isFinished, nextReviewText, scheduleFsrsReview } from '../../lib/b1b2/fsrs.ts';

/**
 * Task 49 · 7.14b: FSRS decides when a card comes back, no grade finishes a
 * card, and the buttons show the real next date.
 */

const NOW = new Date('2026-03-02T09:00:00.000Z');
const DAY = 86_400_000;

const newCard = {};
const knownCard = {
  due_at: NOW.toISOString(),
  reps: 3,
  stability: 12,
  difficulty: 5,
  fsrs_state: 2,
  interval_days: 12,
  // A check date left by the old "one more check in a week" rule.
  check_due_at: NOW.toISOString(),
  last_review_at: new Date(NOW.getTime() - 12 * DAY).toISOString(),
};
const GRADES = ['again', 'hard', 'good', 'easy'];
const daysAway = (iso) => (new Date(iso).getTime() - NOW.getTime()) / DAY;

test('no grade finishes a card, whatever its state', () => {
  for (const card of [newCard, knownCard]) {
    for (const grade of GRADES) {
      const next = scheduleFsrsReview(card, grade, NOW);
      assert.equal(next.finished, false, `${grade} finished the card`);
      assert.equal(next.check_due_at, null, 'the old check date is cleared');
      assert.ok(daysAway(next.due_at) >= 1);
      assert.equal(Math.round(daysAway(next.due_at)), next.interval_days);
    }
  }
});

test('a better grade never brings a card back sooner', () => {
  for (const card of [newCard, knownCard]) {
    const [again, hard, good, easy] = GRADES.map((grade) => scheduleFsrsReview(card, grade, NOW).interval_days);
    assert.ok(again <= hard && hard < good && good < easy, `${again} ${hard} ${good} ${easy}`);
  }
});

test('a new card: Again repeats in this sitting, Hard is tomorrow, Good is a few days, Easy is longer', () => {
  const again = scheduleFsrsReview(newCard, 'again', NOW);
  assert.equal(again.repeat_in_session, true);
  assert.equal(again.interval_days, 1);
  const hard = scheduleFsrsReview(newCard, 'hard', NOW);
  assert.equal(hard.interval_days, 1);
  assert.equal(hard.repeat_in_session, false);
  const good = scheduleFsrsReview(newCard, 'good', NOW);
  assert.ok(good.interval_days >= 2 && good.interval_days <= 5, `${good.interval_days}`);
  assert.ok(scheduleFsrsReview(newCard, 'easy', NOW).interval_days >= 6);
});

test('every grade still advances the FSRS memory state', () => {
  for (const grade of GRADES) {
    const next = scheduleFsrsReview(newCard, grade, NOW);
    assert.equal(next.reps, 1, `${grade} did not count the review`);
    assert.ok(next.stability > 0, `${grade} left stability at zero`);
    assert.ok(next.difficulty >= 1 && next.difficulty <= 10);
  }
});

test('a card finished under the old rules stays finished', () => {
  const finished = { ...knownCard, finished_at: NOW.toISOString() };
  assert.equal(isFinished(finished), true);
  assert.equal(isFinished({}), false);
  for (const grade of GRADES) assert.equal(scheduleFsrsReview(finished, grade, NOW).finished, true);
});

test('the buttons use B1 words and the real next date', () => {
  const good = scheduleFsrsReview(newCard, 'good', NOW).interval_days;
  const easy = scheduleFsrsReview(newCard, 'easy', NOW).interval_days;
  assert.equal(gradeLabel('again', newCard, NOW), 'Again · I forgot (later today)');
  assert.equal(gradeLabel('hard', newCard, NOW), 'Hard · tomorrow');
  assert.equal(gradeLabel('good', newCard, NOW), `Good · in ${good} days`);
  assert.equal(gradeLabel('easy', newCard, NOW), `Easy · I knew it at once (in ${easy} days)`);
  assert.notEqual(gradeLabel('good', knownCard, NOW), gradeLabel('good', newCard, NOW));
  assert.deepEqual([1, 3, 21, 90].map(nextReviewText), ['tomorrow', 'in 3 days', 'in about 3 weeks', 'in about 3 months']);
});

// --- Where the grade is applied, and where it is not -----------------------

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('marking a card does not decide its fate: the grade does', () => {
  // A right answer used to master the card inside the check route, so it left
  // Review before the learner could choose a grade.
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
