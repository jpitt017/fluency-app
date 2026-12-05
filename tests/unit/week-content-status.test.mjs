import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  auditWeekContent,
  formatWeekContentReport,
  hasReadyWeekFailures,
} from '../../scripts/check-week-content.mjs';
import {
  canViewWeek,
  clampToLearnerVisibleWeek,
  getWeekContentStatus,
  isLearnerVisibleWeek,
  isReadyWeek,
  lastLearnerVisibleWeek,
} from '../../lib/curriculum/week-content-status.mjs';

const curriculum = '../../supabase-b1-b2/content/curriculum/';
const read = (name) => JSON.parse(readFileSync(new URL(`${curriculum}${name}`, import.meta.url), 'utf8'));
const data = {
  syllabus: read('two-stage-syllabus.json'),
  statuses: read('week-content-status.json'),
  details: read('weeks-01-04-details.json'),
  vocabulary: read('vocabulary-exercises-weeks-01-04-v2.json'),
  reading: read('reading-support-weeks-01-04.json'),
  listening: read('listening-support-weeks-01-04.json'),
  writingSupport: read('assessments.json'),
  speakingSupport: read('speaking-support-weeks-01-04.json'),
  vocabReview: read('vocab-review-practice-weeks-01-04.json'),
  vocabSentences: read('vocab-sentence-support-weeks-01-04.json'),
  inputReasons: JSON.parse(readFileSync(new URL('../../lib/curriculum/input-reasons.json', import.meta.url), 'utf8')),
};

test('the content-status manifest classifies all 32 weeks and fails closed for unknown weeks', () => {
  assert.equal(data.statuses.weeks.length, 32);
  assert.ok(data.statuses.weeks.slice(0, 4).every(({ status }) => status === 'pilot'));
  assert.ok(data.statuses.weeks.slice(4).every(({ status }) => status === 'draft'));
  assert.equal(getWeekContentStatus(1), 'pilot');
  assert.equal(getWeekContentStatus(5), 'draft');
  assert.equal(getWeekContentStatus(33), 'draft');
  assert.equal(isReadyWeek(4), false);
  assert.equal(isLearnerVisibleWeek(4), true);
  assert.equal(isLearnerVisibleWeek(5), false);
  assert.equal(lastLearnerVisibleWeek(), 4);
  assert.equal(clampToLearnerVisibleWeek(5), 4);
  assert.equal(clampToLearnerVisibleWeek(2), 2);
});

test('pilot and ready weeks are visible to learners; draft weeks are staff-only', () => {
  assert.equal(canViewWeek('learner', 1), true);
  assert.equal(canViewWeek('learner', 4), true);
  assert.equal(canViewWeek('learner', 5), false);
  assert.equal(canViewWeek(null, 5), false);
  assert.equal(canViewWeek('teacher', 5), true);
  assert.equal(canViewWeek('admin', 32), true);
});

test('the readiness audit reports gaps, pending dependencies, and stable IDs', () => {
  const audit = auditWeekContent(data);
  assert.deepEqual(audit.errors, []);
  assert.ok(audit.missing.length > 0);
  assert.ok(audit.missing.some((entry) => entry.week === 1 && entry.section.includes('reason') && entry.itemId === 'VR-W1-adapt-1'));
  assert.equal(audit.pending.length, 4);
  assert.ok(audit.pending.some((entry) => entry.week === 1 && entry.section === 'natural-speed audio' && entry.itemId === 'W1-natural-audio' && entry.dependency === 'B4'));
  assert.ok(audit.missing.some((entry) => entry.week === 2 && entry.section === 'Spanish collocation contrasts'));
  assert.ok(audit.missing.some((entry) => entry.week === 5 && entry.section === 'grammar sayIt' && entry.itemId === 'W5-grammar-sayit'));
  assert.equal(hasReadyWeekFailures(audit), false);
  const report = formatWeekContentReport(audit, [{ label: 'existing-validator', ok: true }]);
  assert.match(report, /Week 1 — pilot \(warning\)/);
  assert.match(report, /Week 5 — draft \(warning\)/);
  assert.match(report, /VR-W1-adapt-1/);
  assert.match(report, /existing-validator/);
  assert.match(report, /pending: B4/);
  assert.match(report, /Pilot weeks: 4; missing checklist items \(warnings\):/);
});

test('non-perfect-tense grammar items are not required to have a form box', () => {
  const fixture = structuredClone(data);
  const item = fixture.details.weeks.flatMap((week) => week.grammar.practice.items)
    .find((entry) => !/(?:present|past)-perfect/i.test(entry.rule ?? ''));
  assert.ok(item, 'fixture needs a non-perfect grammar item');
  delete item.formBox;
  const audit = auditWeekContent(fixture);
  assert.equal(audit.missing.some((entry) => entry.section === 'perfect-tense form boxes' && entry.itemId === item.id), false);
});

test('pilot and draft gaps warn; ready gaps fail', () => {
  const fixture = structuredClone(data);
  const audit = auditWeekContent(fixture);
  assert.ok(audit.missing.length > 0);
  assert.equal(hasReadyWeekFailures(audit), false);

  fixture.statuses.weeks[0].status = 'ready';
  const readyAudit = auditWeekContent(fixture);
  assert.equal(hasReadyWeekFailures(readyAudit), true);
});

test('the status manifest must explicitly classify each syllabus week exactly once', () => {
  const invalid = structuredClone(data);
  invalid.statuses.weeks.pop();
  assert.ok(auditWeekContent(invalid).errors.some((error) => error.includes('no ready/pilot/draft status')));
  assert.equal(hasReadyWeekFailures(auditWeekContent(invalid)), true);
});
