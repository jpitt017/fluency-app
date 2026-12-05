import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DAILY_CAP,
  NEW_CARDS_PER_DAY,
  SECONDS_PER_SENTENCE_CARD,
  SECONDS_PER_WORD_CARD,
  SESSION_END_MESSAGE,
  SESSION_SECONDS,
  canUpgradeToEasy,
  estimateSeconds,
  finishedLabel,
  gradeForTypedAnswer,
  isNewCard,
  minutesLabel,
  orderQueue,
  planQueue,
  requeueAfterAgain,
  secondsPerCard,
  summaryLabel,
  timeLeftLabel,
  waitingLabel,
} from '../../lib/b1b2/review-queue.mjs';

const card = (id, due, extra = {}) => ({ id, due_at: due, lapses: 0, occurrence_count: 0, ...extra });
const mistake = (id, due, extra = {}) => card(id, due, { type: 'error', reps: 2, ...extra });
const word = (id, due, extra = {}) => card(id, due, { type: 'vocab', reps: 2, ...extra });

test('a typed answer sets the rating: right is Good, wrong is Again', () => {
  assert.equal(gradeForTypedAnswer(true), 'good');
  assert.equal(gradeForTypedAnswer(false), 'again');
});

test('Hard is never the result of marking', () => {
  for (const correct of [true, false]) {
    assert.notEqual(gradeForTypedAnswer(correct), 'hard');
  }
});

test('Easy is offered after a correct answer, and never after a wrong one', () => {
  assert.equal(canUpgradeToEasy({ correct: true }), true);
  assert.equal(canUpgradeToEasy({ correct: false }), false);
});

test('a card with no typed answer keeps all four self-ratings', () => {
  assert.equal(canUpgradeToEasy({ correct: undefined, selfRated: true }), true);
});

// --- The limits -----------------------------------------------------------

test('a session is 20 cards and 15 minutes', () => {
  assert.equal(DAILY_CAP, 20);
  assert.equal(SESSION_SECONDS, 15 * 60);
});

test('a word card costs about 20 seconds and a sentence repair about 45', () => {
  assert.equal(SECONDS_PER_WORD_CARD, 20);
  assert.equal(SECONDS_PER_SENTENCE_CARD, 45);
  assert.equal(secondsPerCard({ type: 'vocab' }), SECONDS_PER_WORD_CARD);
  assert.equal(secondsPerCard({ type: 'error' }), SECONDS_PER_SENTENCE_CARD);
  assert.equal(estimateSeconds([{ type: 'error' }, { type: 'vocab' }]), 65);
});

test('the summary counts the estimated time of the cards it will show', () => {
  assert.equal(minutesLabel(240), 'about 4 minutes');
  assert.equal(minutesLabel(20), 'about 1 minute', 'never "0 minutes"');
  assert.equal(minutesLabel(1), 'about 1 minute', 'never "1 minutes"');
});

test('the waiting line promises the daily sitting, not the whole backlog', () => {
  assert.equal(
    waitingLabel(34),
    "You have 34 cards waiting. We'll show you about 15 minutes a day.",
  );
  assert.equal(
    waitingLabel(1),
    "You have 1 card waiting. We'll show you about 15 minutes a day.",
  );
  assert.equal(waitingLabel(0), "Today's review: nothing due");
  assert.equal(summaryLabel(0), "Today's review: nothing due");
});

test('finished cards are counted, not deduced', () => {
  assert.equal(finishedLabel(12), 'Cards finished: 12');
  assert.equal(finishedLabel(0), 'Cards finished: 0');
});

test('the time-left line counts down to the end of the sitting', () => {
  assert.equal(timeLeftLabel(540), 'About 9 minutes left');
  assert.equal(timeLeftLabel(30), 'About 1 minute left');
  assert.equal(timeLeftLabel(0), "That's the 15 minutes up.");
  assert.match(SESSION_END_MESSAGE, /The other cards will come back tomorrow\./);
});

test('the cap shows 20 cards, most overdue first', () => {
  const cards = Array.from({ length: 35 }, (_, i) =>
    mistake(`c${String(i).padStart(2, '0')}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  const plan = planQueue(cards, { reviewedToday: 0 });
  assert.equal(plan.shown, 20);
  assert.equal(plan.cards.length, 20);
  assert.equal(plan.remaining, 15);
  assert.deepEqual(plan.cards.map((entry) => entry.id).slice(0, 3), ['c00', 'c01', 'c02']);
});

test('the time estimate can stop a session before the card cap does', () => {
  // 25 sentence repairs: 3 minutes are already gone, so only 4 fit in 12 min.
  const cards = Array.from({ length: 25 }, (_, i) =>
    mistake(`c${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  const plan = planQueue(cards, { reviewedToday: 0, elapsedSeconds: 180 });
  // 12 minutes = 720 s / 45 s = 16 cards, fewer than the 20-card cap.
  assert.equal(plan.shown, 16);
  assert.equal(plan.canReviewMore, false, 'the 15 minutes are what stopped us, not the cap');
  assert.ok(plan.estimatedSeconds <= 720);
});

test('a word card costs 20 seconds and a sentence repair 45', () => {
  const due = '2026-01-01T00:00:00.000Z';
  assert.equal(SECONDS_PER_WORD_CARD, 20);
  assert.equal(SECONDS_PER_SENTENCE_CARD, 45);
  assert.equal(secondsPerCard(word('w', due)), 20);
  assert.equal(secondsPerCard(mistake('e', due)), 45);
  // Ten of each: 200 + 450 seconds is a little over ten minutes.
  assert.equal(estimateSeconds([...Array.from({ length: 10 }, (_, i) => word(`w${i}`, due)),
    ...Array.from({ length: 10 }, (_, i) => mistake(`e${i}`, due))]), 650);
  assert.equal(minutesLabel(650), 'about 11 minutes');
});

test('the same time left fits more word cards than sentence repairs', () => {
  const due = '2026-01-01T00:00:00.000Z';
  // Five minutes already spent, so ten minutes are left in the sitting.
  const words = planQueue(Array.from({ length: 40 }, (_, i) => word(`w${i}`, due)), { elapsedSeconds: 300 });
  const sentences = planQueue(Array.from({ length: 40 }, (_, i) => mistake(`e${i}`, due)), { elapsedSeconds: 300 });
  // 600 s / 45 s = 13 sentence repairs; word cards run out of the daily cap
  // (20) before they run out of time (600 / 20 = 30).
  assert.equal(sentences.shown, Math.floor(600 / SECONDS_PER_SENTENCE_CARD));
  assert.equal(words.shown, DAILY_CAP);
  assert.ok(words.shown > sentences.shown);
});

test('one card is always shown, even when the estimate alone exceeds the sitting', () => {
  const plan = planQueue([mistake('only', '2026-01-01T00:00:00.000Z')], { elapsedSeconds: SESSION_SECONDS - 5 });
  assert.equal(plan.shown, 1, 'a session that shows nothing would be a dead end');
});

test('after the 15 minutes the session is done', () => {
  const cards = [mistake('a', '2026-01-01T00:00:00.000Z')];
  const plan = planQueue(cards, { elapsedSeconds: SESSION_SECONDS });
  assert.equal(plan.timeUp, true);
  assert.equal(plan.done, true);
  assert.equal(plan.canReviewMore, false);
});

test('after the card cap is reached the rest wait for tomorrow', () => {
  const cards = Array.from({ length: 35 }, (_, i) =>
    mistake(`c${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  const plan = planQueue(cards, { reviewedToday: 20 });
  assert.equal(plan.shown, 0);
  assert.equal(plan.done, true);
  assert.equal(plan.capReached, true);
  assert.equal(plan.canReviewMore, true, 'there is more to offer');
  assert.equal(plan.remaining, 35);
});

test('a part-used allowance only shows what is left of it', () => {
  const cards = Array.from({ length: 35 }, (_, i) =>
    mistake(`c${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  const plan = planQueue(cards, { reviewedToday: 12 });
  assert.equal(plan.shown, 8, '20 − 12');
  assert.equal(plan.canReviewMore, false, 'the cap is not reached yet');
});

test('"Review more" lifts the card cap and hands over everything still due', () => {
  const cards = Array.from({ length: 35 }, (_, i) =>
    mistake(`c${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  const more = planQueue(cards, { reviewedToday: 20, wantMore: true });
  // The learner asked for the rest, so the estimate is not a reason to hold
  // cards back: the real 15 minutes in the browser still bound the sitting.
  assert.equal(more.shown, 35);
  assert.equal(more.cards.length, more.shown);
  assert.equal(more.canReviewMore, false, 'the button is not offered twice');
  assert.equal(more.capReached, false);
});

test('"Review more" is not offered when nothing is left', () => {
  const plan = planQueue([], { reviewedToday: 20, wantMore: false });
  assert.equal(plan.done, true);
  assert.equal(plan.canReviewMore, false);
});

test('a card still due after the cap is exactly what "Review more" exists for', () => {
  const cards = [mistake('only', '2026-01-01T00:00:00.000Z')];
  const plan = planQueue(cards, { reviewedToday: 20, wantMore: false });
  assert.equal(plan.done, true);
  assert.equal(plan.remaining, 1);
  assert.equal(plan.canReviewMore, true);
});

test('with nothing due, the session is finished and nothing is offered', () => {
  const plan = planQueue([]);
  assert.equal(plan.done, true);
  assert.equal(plan.shown, 0);
  assert.equal(plan.canReviewMore, false);
  assert.equal(plan.summary, "Today's review: nothing due");
});

// --- What enters Review, and in what order (requirement 3) -----------------

test('a card the learner has never reviewed is new', () => {
  assert.equal(isNewCard({ reps: 0 }), true);
  assert.equal(isNewCard({ reps: null }), true);
  assert.equal(isNewCard({}), true);
  assert.equal(isNewCard({ reps: 3 }), false);
  // A card graded once has a first_reviewed_on date, so it is never new again,
  // even if a projection happens to have lost the reps count.
  assert.equal(isNewCard({ reps: null, first_reviewed_on: '2026-01-01' }), false);
});

test('due mistake cards come first, then due word cards, then new cards', () => {
  const due = '2026-01-01T00:00:00.000Z';
  const cards = [
    word('word-new', due, { reps: 0 }),
    mistake('mistake-new', due, { reps: 0 }),
    word('word-due', due),
    mistake('mistake-due', due),
  ];
  assert.deepEqual(
    orderQueue(cards).map((entry) => entry.id),
    ['mistake-due', 'word-due', 'mistake-new', 'word-new'],
  );
});

test('cards due at the same moment are ordered by how often they were missed', () => {
  const due = '2026-01-01T00:00:00.000Z';
  const cards = [
    mistake('rarely', due, { lapses: 0, occurrence_count: 1 }),
    mistake('often', due, { lapses: 2, occurrence_count: 3 }),
    mistake('never', due, { lapses: 0, occurrence_count: 0 }),
  ];
  assert.deepEqual(orderQueue(cards).map((entry) => entry.id), ['often', 'rarely', 'never']);
});

test('overdue beats frequently-missed: the order is due date first', () => {
  const cards = [
    mistake('missed-a-lot-but-recent', '2026-01-05T00:00:00.000Z', { lapses: 9 }),
    mistake('overdue', '2026-01-01T00:00:00.000Z', { lapses: 0 }),
  ];
  assert.equal(orderQueue(cards)[0].id, 'overdue');
});

test('at most 10 new cards a day enter Review, and extra ones wait', () => {
  assert.equal(NEW_CARDS_PER_DAY, 10);
  const due = '2026-01-01T00:00:00.000Z';
  const cards = Array.from({ length: 15 }, (_, i) => mistake(`new${i}`, due, { reps: 0 }));
  const plan = planQueue(cards, {});
  assert.equal(plan.newShown, 10);
  assert.equal(plan.shown, 10);
  assert.equal(plan.newWaiting, 5, 'five new cards wait for tomorrow');
});

test('new cards already reviewed today count against the 10', () => {
  const due = '2026-01-01T00:00:00.000Z';
  const cards = Array.from({ length: 15 }, (_, i) => mistake(`new${i}`, due, { reps: 0 }));
  const plan = planQueue(cards, { newToday: 8 });
  assert.equal(plan.newShown, 2);
  assert.equal(plan.newWaiting, 13);
});

test('a new-card limit never blocks a due card', () => {
  const due = '2026-01-01T00:00:00.000Z';
  const cards = [
    ...Array.from({ length: 3 }, (_, i) => mistake(`due${i}`, due)),
    ...Array.from({ length: 12 }, (_, i) => mistake(`new${i}`, due, { reps: 0 })),
  ];
  const plan = planQueue(cards, { newToday: NEW_CARDS_PER_DAY });
  assert.deepEqual(plan.cards.map((entry) => entry.id), ['due0', 'due1', 'due2']);
});

test('a nonsense reviewed count degrades to zero rather than a negative room', () => {
  const cards = [mistake('a', '2026-01-01T00:00:00.000Z')];
  assert.equal(planQueue(cards, { reviewedToday: -5 }).shown, 1);
  assert.equal(planQueue(cards, { reviewedToday: Number.NaN }).shown, 1);
});

test('the cap never shows more than the cap in one sitting, whatever the count', () => {
  const cards = Array.from({ length: 50 }, (_, i) =>
    mistake(`c${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()),
  );
  for (const reviewedToday of [0, 1, 7, 19, 20, 40]) {
    const plan = planQueue(cards, { reviewedToday });
    assert.ok(plan.shown <= DAILY_CAP, `reviewedToday=${reviewedToday} showed ${plan.shown}`);
  }
});

test('the two card types are interleaved by due date within their group', () => {
  const error = mistake('e1', '2026-01-01T10:00:00Z');
  const vocab = word('v1', '2026-01-01T08:00:00Z');
  assert.deepEqual(orderQueue([error, vocab]).map((c) => c.id), ['e1', 'v1'], 'a due mistake card is first');
  const earlierError = mistake('e0', '2026-01-01T07:00:00Z');
  assert.deepEqual(
    orderQueue([earlierError, vocab, error]).map((c) => c.id),
    ['e0', 'e1', 'v1'],
    'mistake cards are ordered by due date among themselves',
  );
});

test('a vocabulary card with no occurrence_count does not sort as NaN', () => {
  const a = word('a', '2026-01-01T09:00:00Z', { lapses: 3, occurrence_count: undefined });
  const b = word('b', '2026-01-01T09:00:00Z', { lapses: 1, occurrence_count: undefined });
  assert.deepEqual(orderQueue([b, a]).map((c) => c.id), ['a', 'b']);
});

// --- Again comes back in the same sitting ---------------------------------

test('Again puts the card back a few places later, not immediately', () => {
  const cards = ['a', 'b', 'c', 'd', 'e'].map((id) => mistake(id, '2026-01-01T00:00:00Z'));
  const next = requeueAfterAgain(cards, 0, 3);
  assert.deepEqual(next.map((entry) => entry.id), ['b', 'c', 'd', 'a', 'e']);
});

test('Again at the end of the queue leaves the card last', () => {
  const cards = ['a', 'b'].map((id) => mistake(id, '2026-01-01T00:00:00Z'));
  assert.deepEqual(requeueAfterAgain(cards, 1, 3).map((entry) => entry.id), ['a', 'b']);
});

// --- The two surfaces that promise a length of time (3c, 3d, 3e) ----------

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the review page passes the daily slice and plan from the same source', () => {
  const page = read('src/app/review/page.tsx');
  assert.match(page, /initialCards=\{queue\.cards\}/, 'the plan slice is what the studio shows');
  assert.match(page, /plan=\{queue\}/);
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /Today: \{sessionTotal\}/);
  assert.match(studio, /waiting for tomorrow/);
});

test('the dashboard says how many minutes review is, from the plan', () => {
  const dashboard = read('src/app/dashboard/page.tsx');
  assert.match(dashboard, /Review · about \$\{minutes\}/);
  assert.match(dashboard, /data-testid="dashboard-review-time"/);
  assert.match(dashboard, /review\.queue\.minutes/, 'the minutes must come from the planned sitting');
});

test('staff see both what is due and what the daily limit is holding back', () => {
  const teacher = read('components/b1b2/TeacherConsoleClient.tsx');
  assert.match(teacher, /review\?\.due/, 'due count is missing');
  assert.match(teacher, /review\?\.waiting/, 'waiting count is missing');
  assert.match(teacher, /review\?\.finished_today/);
  const data = read('lib/b1b2/data.ts');
  assert.match(data, /finished_today/);
});
