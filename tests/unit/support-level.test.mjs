import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SUPPORT_LEVELS,
  defaultSupportLevel,
  supportLevelForWeek,
  supportLevelProblems,
  writingStartersPerParagraph,
  speakingStarterMode,
  showsPlanPoints,
} from '../../lib/curriculum/support-level.mjs';

const syllabus = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
const routes = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json', 'utf8'));

test('the support fades 1–4 full, 5–8 Need help?, 9–16 points, 17–32 prompt', () => {
  assert.deepEqual([1, 4, 5, 8, 9, 16, 17, 32].map(defaultSupportLevel), ['full', 'full', 'help', 'help', 'points', 'points', 'prompt', 'prompt']);
  assert.equal(defaultSupportLevel(0), 'prompt', 'an unknown week gets no starters');
  assert.equal(supportLevelForWeek(6, 'nonsense'), 'help');
  assert.equal(supportLevelForWeek(6, 'points'), 'points');
  assert.deepEqual(SUPPORT_LEVELS.map(writingStartersPerParagraph), [2, 1, 0, 0]);
  assert.deepEqual(SUPPORT_LEVELS.map(speakingStarterMode), ['shown', 'behind-help', 'hidden', 'hidden']);
  assert.deepEqual(SUPPORT_LEVELS.map(showsPlanPoints), [true, true, true, false]);
});

test('every syllabus week names the level the rule gives it', () => {
  assert.equal(syllabus.weeks.length, 32);
  for (const week of syllabus.weeks) assert.equal(week.supportLevel, defaultSupportLevel(week.number), `week ${week.number}`);
});

test('the content check accepts Weeks 1–4 as authored (pass fixture)', () => {
  for (const week of details.weeks) {
    const writingStarters = [1, 2, 3, 4].map((p) => week.writing.usefulLanguage.filter((e) => e.paragraph === p).length);
    const route = routes.weeks.find((row) => row.week === week.number);
    const speakingStarters = route.route.map((step) => step.language.split(' · ').length);
    assert.deepEqual(supportLevelProblems({ week: week.number, level: 'full', speakingStarters, writingStarters }), [], `week ${week.number}`);
  }
});

test('the content check warns when starters do not match the level (fail fixture)', () => {
  assert.equal(supportLevelProblems({ week: 2, level: 'full', writingStarters: [3, 2, 2, 2] }).length, 1);
  assert.equal(supportLevelProblems({ week: 6, writingStarters: [2, 1, 1, 1] }).length, 1, 'Weeks 5–8 allow one starter');
  assert.equal(supportLevelProblems({ week: 10, speakingStarters: [1, 0, 0] }).length, 1, 'Weeks 9–16 show no starters');
  assert.equal(supportLevelProblems({ week: 20, writingStarters: [1, 0, 0, 0] }).length, 1, 'Weeks 17–32 are prompt only');
});

test('the speaking and writing UI read the same level', () => {
  const plan = readFileSync('components/b1b2/SpeakingPlanCard.tsx', 'utf8');
  const lab = readFileSync('components/labs/WritingLab.tsx', 'utf8');
  const parts = readFileSync('components/b1b2/WeekSpeakingParts.tsx', 'utf8');
  assert.match(plan, /speakingStarterMode\(supportLevel\)/);
  assert.match(plan, /Need help\?/);
  assert.match(lab, /writingStartersPerParagraph\(level\)/);
  assert.match(lab, /Need help\?/);
  assert.match(parts, /supportLevelForWeek\(week\) === 'full'/);
});
