import test from 'node:test';
import assert from 'node:assert/strict';

import { dashboardWeekFor, openedLearnerWeeks, parseRequestedWeek } from '../../lib/curriculum/dashboard-weeks.mjs';

// The shipped manifest marks Weeks 1–4 as learner-visible; every other week is
// a draft. These tests describe the dashboard rule against that content, not a
// fixture, so a week released later keeps the same rule.

test('every open week up to the current week stays reachable', () => {
  assert.deepEqual(openedLearnerWeeks(1), [1]);
  assert.deepEqual(openedLearnerWeeks(2), [1, 2]);
  assert.deepEqual(openedLearnerWeeks(4), [1, 2, 3, 4]);
});

test('a week past the current week is never listed', () => {
  assert.deepEqual(openedLearnerWeeks(0), []);
  assert.deepEqual(openedLearnerWeeks(-1), []);
  assert.deepEqual(openedLearnerWeeks(Number.NaN), []);
  // Week 5 and beyond are drafts today, so a later current week only lists the
  // weeks that are actually open — never a link to a 404.
  assert.deepEqual(openedLearnerWeeks(6), [1, 2, 3, 4]);
  assert.ok(!openedLearnerWeeks(6).includes(5));
});

test('?week= parses only a real week number', () => {
  assert.equal(parseRequestedWeek('1'), 1);
  assert.equal(parseRequestedWeek(['3', '4']), 3);
  assert.equal(parseRequestedWeek('32'), 32);
  assert.equal(parseRequestedWeek(undefined), null);
  assert.equal(parseRequestedWeek(''), null);
  assert.equal(parseRequestedWeek('0'), null);
  assert.equal(parseRequestedWeek('33'), null);
  assert.equal(parseRequestedWeek('1.5'), null);
  assert.equal(parseRequestedWeek('week-1'), null);
  assert.equal(parseRequestedWeek('-2'), null);
});

test('a signed-in learner can go back to an earlier opened week', () => {
  for (const [requested, current, expected] of [
    [1, 2, 1], [2, 2, 2], [1, 4, 1], [3, 4, 3],
  ]) {
    assert.equal(
      dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: requested, currentWeek: current }),
      expected,
      `${requested} of ${current}`,
    );
  }
  assert.equal(dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: null, currentWeek: 3 }), 3);
});

test('a signed-in learner can never open a week that has not opened yet', () => {
  assert.equal(dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: 3, currentWeek: 2 }), 2);
  assert.equal(dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: 9, currentWeek: 2 }), 2);
  // Week 5 is below this learner's current week but is still a draft, so it is
  // not an opened week either.
  assert.equal(dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: 5, currentWeek: 6 }), 6);
});

test('staff and signed-out visitors keep their existing week choice', () => {
  assert.equal(dashboardWeekFor({ role: 'admin', signedIn: true, requestedWeek: 6, currentWeek: 1 }), 6);
  assert.equal(dashboardWeekFor({ role: 'teacher', signedIn: true, requestedWeek: 4, currentWeek: 1 }), 4);
  // Signed out, a requested week is clamped to a week learners can open.
  assert.equal(dashboardWeekFor({ role: null, signedIn: false, requestedWeek: 2, currentWeek: 1 }), 2);
  assert.equal(dashboardWeekFor({ role: null, signedIn: false, requestedWeek: 20, currentWeek: 1 }), 4);
  assert.equal(dashboardWeekFor({ role: null, signedIn: false, requestedWeek: null, currentWeek: 3 }), 3);
  assert.equal(dashboardWeekFor({ role: 'learner', signedIn: true, requestedWeek: null, currentWeek: 1 }), 1);
});

test('the listed weeks are bounded, newest first, current week included', () => {
  // Only Weeks 1–4 are open today, so a long history is just four lines.
  assert.deepEqual(openedLearnerWeeks(9), [1, 2, 3, 4]);
  assert.deepEqual(openedLearnerWeeks(9, 2), [3, 4]);
  assert.deepEqual(openedLearnerWeeks(2, 1), [2]);
  // A limit never selects a week that has not opened.
  assert.ok(openedLearnerWeeks(4, 2).every((week) => week <= 4));
});
