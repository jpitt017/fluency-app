import test from 'node:test';
import assert from 'node:assert/strict';
import { currentWeekFromSubmissions, placementStartWeek, recommendedPlacementWeek } from '../../lib/curriculum/placement-start.mjs';
import { highestReadyWeek } from '../../lib/curriculum/week-content-status.mjs';

const statuses = Array.from({ length: 32 }, (_, index) => ({
  week: index + 1,
  status: index < 4 ? 'ready' : 'draft',
}));

test('placement uses readiness status and keeps every band in Week 1 during the pilot', () => {
  assert.equal(highestReadyWeek(statuses), 4);
  assert.equal(recommendedPlacementWeek('stage2'), 17);
  for (const band of ['foundation', 'stage1', 'stage2']) {
    assert.equal(placementStartWeek(band, { readyWeeks: statuses }), 1, `${band} starts at Week 1`);
  }
});

test('Stage 2 placement opens only after its recommended week is ready and learner-visible', () => {
  const readyThrough17 = statuses.map((entry) => ({ ...entry, status: entry.week <= 17 ? 'ready' : 'draft' }));
  assert.equal(highestReadyWeek(readyThrough17), 17);
  const readyVisibility = (week) => readyThrough17.find((entry) => entry.week === week)?.status === 'ready';
  assert.equal(placementStartWeek('stage2', { readyWeeks: readyThrough17, isVisible: readyVisibility }), 17);

  const hiddenRecommendation = readyThrough17.map((entry) => entry.week === 17 ? { ...entry, status: 'draft' } : entry);
  const hiddenVisibility = (week) => hiddenRecommendation.find((entry) => entry.week === week)?.status === 'ready';
  assert.equal(placementStartWeek('stage2', { readyWeeks: hiddenRecommendation, isVisible: hiddenVisibility }), 1);
});

test('ready-week calculation counts ready status, not a hard-coded pilot limit', () => {
  assert.equal(highestReadyWeek([
    { week: 1, status: 'ready' },
    { week: 2, status: 'pilot' },
    { week: 3, status: 'draft' },
    { week: 4, status: 'ready' },
  ]), 4);
  assert.equal(highestReadyWeek([{ week: 1, status: 'pilot' }]), 0);
  assert.equal(highestReadyWeek([{ week: 8, status: 'ready' }]), 8);
});

test('Stage 2 pilot refresh follows sequential saved work without jumping to drafts', () => {
  const outputRows = [
    { week_number: 1, skill: 'speaking' },
    { week_number: 1, skill: 'writing' },
    { week_number: 2, skill: 'speaking' },
    { week_number: 2, skill: 'writing' },
  ];
  const inputRows = [
    { week_number: 1, skill: 'listening' },
    { week_number: 2, skill: 'reading' },
  ];
  assert.equal(currentWeekFromSubmissions(outputRows, inputRows, 4), 3);
  assert.equal(currentWeekFromSubmissions(outputRows.slice(0, 1), inputRows, 4), 1);
  assert.equal(currentWeekFromSubmissions(outputRows, inputRows.slice(0, 1), 4), 2);

  const week3And4 = [
    ...outputRows,
    { week_number: 3, skill: 'speaking' }, { week_number: 3, skill: 'writing' },
    { week_number: 4, skill: 'speaking' }, { week_number: 4, skill: 'writing' },
  ];
  const allPilotInputs = [...inputRows, { week_number: 3, skill: 'listening' }, { week_number: 4, skill: 'reading' }];
  assert.equal(currentWeekFromSubmissions(week3And4, allPilotInputs, 4), 4);
});
