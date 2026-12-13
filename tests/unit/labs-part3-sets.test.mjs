import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  discussAndDecidePool,
  labDiscussAndDecideForWeek,
  validDiscussAndDecide,
} from '../../lib/curriculum/discuss-decide.mjs';
import { LAB_DISCUSSION_RECENT_KEY, nextItemId } from '../../lib/curriculum/lab-topic-rotation.mjs';

const syllabus = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
const part3Bank = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/part3-sets.json', 'utf8'));

test('every syllabus week has a concrete Part 3 set with five options and a matching opening', () => {
  assert.equal(part3Bank.weeks.length, 32);
  assert.deepEqual(part3Bank.weeks.map(({ week }) => week), Array.from({ length: 32 }, (_, index) => index + 1));
  for (const week of syllabus.weeks) {
    const row = part3Bank.weeks.find((set) => set.week === week.number);
    const part = labDiscussAndDecideForWeek(week);
    assert.ok(part, `week ${week.number} has a set`);
    assert.equal(part.options.length, 5);
    assert.ok(part.topic.length >= 8);
    assert.ok(part.decisionTask.length >= 8);
    assert.ok(validDiscussAndDecide(part));
    assert.deepEqual(part, {
      topic: row.topic,
      options: row.options,
      decisionTask: row.decisionTask,
      openingLine: row.openingLine,
    });
    assert.equal(part.openingLine, row.openingLine, 'the opening line is stored with the same options');
  }
});

test('week 17 gives concrete, non-personal advice choices for a friend considering university', () => {
  const part = labDiscussAndDecideForWeek(17);
  assert.equal(part.topic, 'Advising a friend who regrets their university choice');
  assert.deepEqual(part.options, [
    'speak to an academic adviser about changing course',
    'ask the student office about transferring to another university',
    'try an optional module in a different subject',
    'finish the current term and review the choice',
    'take a term away from study and consider work',
  ]);
  assert.equal(part.decisionTask, 'Agree on the best first step for your friend and explain why.');
  assert.match(part.openingLine, /friend regrets choosing their university/);
  assert.equal(part.options.length, 5);
});

test('Weeks 1, 2 and 4 use distinct Labs scenarios while week-page scenarios stay authored', () => {
  const expectedLabTopics = {
    1: 'Planning a reunion for former classmates',
    2: 'Planning a career day for the class',
    4: 'Planning an international welcome evening',
  };
  for (const [weekText, topic] of Object.entries(expectedLabTopics)) {
    const week = Number(weekText);
    const authored = details.weeks.find((row) => row.number === week).speaking.parts.discussAndDecide;
    const lab = labDiscussAndDecideForWeek(week);
    assert.equal(lab.topic, topic);
    assert.notDeepEqual(lab, authored, `Labs week ${week} is distinct from its unchanged week-page set`);
    assert.equal(lab.options.length, 5);
    assert.ok(validDiscussAndDecide(lab));
  }
});

test('Part 3 rotation exposes one consistent set per unlocked week, current first', () => {
  const unlockedWeeks = [1, 2, 4];
  const pool = discussAndDecidePool(unlockedWeeks, 2);
  assert.deepEqual(pool.map(({ week }) => week), [2, 1, 4]);
  assert.equal(pool[0].id, 'week-2-part3');
  assert.ok(pool.every((set) => unlockedWeeks.includes(set.week)));
  for (const set of pool) {
    const source = part3Bank.weeks.find(({ week }) => week === set.week);
    assert.equal(set.topic, source.topic);
    assert.deepEqual(set.options, source.options);
    assert.equal(set.decisionTask, source.decisionTask);
    assert.equal(set.openingLine, source.openingLine);
  }
  const second = nextItemId(pool, pool[0].id, [pool[0].id]);
  assert.equal(second, 'week-1-part3');
  assert.notEqual(second, pool[0].id);
});

test('the Lab conversation greeting, five options and week number use the selected discussion row', () => {
  const lab = readFileSync('components/labs/ConversationalSpeakingLab.tsx', 'utf8');
  const selector = readFileSync('components/labs/LabPart3DiscussionSelector.tsx', 'utf8');
  const page = readFileSync('src/app/labs/page.tsx', 'utf8');
  assert.match(lab, /const initialGreeting = discussAndDecide\?\.openingLine/);
  assert.match(lab, /discussAndDecide\.options\.map/);
  assert.match(selector, /key=\{activeDiscussion\.id\}/);
  assert.match(selector, /weekNumber=\{activeDiscussion\.week\}/);
  assert.match(selector, /discussAndDecide=\{activeDiscussion\}/);
  assert.match(selector, /turnsUsed: Math\.max\(savedConversation\?\.turnsUsed/);
  assert.match(selector, /keyLanguage=\{keyLanguageByWeek\[activeDiscussion\.week\] \?\? \[\]\}/);
  assert.match(selector, /historyHidden=\{activeDiscussion\.week > 4/);
  assert.match(page, /keyLanguageByWeek=\{labDiscussionKeyLanguageByWeek\}/);
  assert.match(lab, /hiddenPriorTurns > 0/);
});

test('Part 3 localStorage history has its own per-learner key', () => {
  assert.equal(LAB_DISCUSSION_RECENT_KEY, 'fluency-labs-part3-recent-discussions');
});
