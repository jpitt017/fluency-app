import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LAB_TOPIC_MIN_PER_WEEK,
  buildLabTopics,
  labBankTopicsForWeek,
} from '../../lib/curriculum/lab-topics.mjs';
import {
  LAB_TOPIC_RECENT_KEY,
  nextItemId,
  parseRecentIds,
  pushRecentId,
} from '../../lib/curriculum/lab-topic-rotation.mjs';

const syllabus = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
const topicBank = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/lab-topics.json', 'utf8'));
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
const routes = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json', 'utf8'));

test('current week Part 2 task is first, and rotation contains only unlocked weeks', () => {
  const unlockedWeeks = [1, 3];
  const built = buildLabTopics({ unlockedWeeks, currentWeek: 3 });
  assert.equal(built.defaultTopicId, 'week-3-task');
  assert.equal(built.pool[0].id, 'week-3-task', 'the current week task leads the pool');
  assert.deepEqual(
    [...new Set(built.pool.map(({ week }) => week))].sort((a, b) => a - b),
    unlockedWeeks,
  );
  assert.ok(built.pool.some(({ id }) => id === 'week-1-task'));
  assert.ok(!built.pool.some(({ id }) => id === 'week-2-task'), 'locked/unavailable Week 2 is not offered');
  assert.ok(built.pool.every(({ week }) => unlockedWeeks.includes(week)));
});

test('another topic never repeats immediately and prefers an unused item in pool order', () => {
  const pool = [
    { id: 'current' },
    { id: 'week-1' },
    { id: 'week-2' },
    { id: 'extra-1' },
  ];
  assert.equal(nextItemId(pool, 'current', ['current']), 'week-1');
  assert.equal(nextItemId(pool, 'week-1', ['current', 'week-1']), 'week-2');
  assert.equal(nextItemId(pool, 'week-2', ['current', 'week-1', 'week-2']), 'extra-1');
  assert.notEqual(nextItemId(pool, 'extra-1', ['current', 'week-1', 'week-2', 'extra-1']), 'extra-1');
  assert.equal(nextItemId([{ id: 'only' }], 'only', ['only']), 'only', 'a one-item pool has no alternative');
  assert.equal(nextItemId([], 'missing', []), null);
});

test('recent topic ids are safely parsed, deduplicated on use and capped without migration', () => {
  assert.deepEqual(parseRecentIds(null), []);
  assert.deepEqual(parseRecentIds('not-json'), []);
  assert.deepEqual(parseRecentIds('{"old":true}'), []);
  assert.deepEqual(parseRecentIds('["a",2,"b",null,"c"]'), ['a', 'b', 'c']);
  assert.deepEqual(parseRecentIds(JSON.stringify(Array.from({ length: 12 }, (_, i) => `id-${i}`))), [
    'id-4', 'id-5', 'id-6', 'id-7', 'id-8', 'id-9', 'id-10', 'id-11',
  ]);
  assert.deepEqual(pushRecentId(['a', 'b', 'a'], 'a'), ['b', 'a']);
  assert.deepEqual(pushRecentId(['a', 'b'], 'c', 2), ['b', 'c']);
  assert.equal(LAB_TOPIC_RECENT_KEY, 'fluency-labs-speaking-recent-topics');
});

test('the extra-topic bank covers all 32 themes with at least three five-step B1–B2 topics each', () => {
  assert.equal(topicBank.weeks.length, 32);
  assert.equal(topicBank.weeks[0].week, 1);
  assert.equal(topicBank.weeks.at(-1).week, 32);
  assert.equal(LAB_TOPIC_MIN_PER_WEEK, 3);
  assert.deepEqual(topicBank.weeks.map(({ week }) => week), Array.from({ length: 32 }, (_, index) => index + 1));

  for (const week of syllabus.weeks) {
    const row = topicBank.weeks.find((entry) => entry.week === week.number);
    const topics = labBankTopicsForWeek(week.number);
    assert.ok(row, `week ${week.number} has a topic-bank row`);
    assert.ok(topics.length >= LAB_TOPIC_MIN_PER_WEEK, `week ${week.number} has at least three extras`);
    assert.equal(row.topics.length, topics.length);
    for (const topic of topics) {
      assert.equal(topic.week, week.number);
      assert.equal(topic.source, 'extra');
      assert.ok(topic.prompt.length >= 30, `week ${week.number} prompt is concrete`);
      assert.equal(topic.plan.length, 5, `week ${week.number} has a five-step plan`);
      assert.ok(topic.phrases.length >= 5, `week ${week.number} has key phrases`);
      assert.ok(topic.checklist.length >= 3, `week ${week.number} has a checklist`);
    }
  }
});

test('Week 18 nature topic names a concrete subject and keeps its plan, phrases and checklist aligned', () => {
  const topic = labBankTopicsForWeek(18)[2];
  assert.equal(topic.prompt, 'Describe something in nature that amazes you. What is it? Where can it be found? What is unusual about it? How does it change? Why do you find it interesting?');
  assert.deepEqual(topic.plan.map(({ step }) => step), [
    'What it is',
    'Where it can be found',
    'What is unusual',
    'How it changes',
    'Why I find it interesting',
  ]);
  assert.deepEqual(topic.phrases, topic.plan.map(({ language }) => language));
  assert.deepEqual(topic.checklist, [
    'what it is and where to find it',
    'what is unusual about it',
    'why you find it interesting',
    'about a minute',
  ]);
});

test('the current-week topic uses its authored Part 2 route, phrase bank and week focus', () => {
  const unlockedWeeks = [1, 2, 3, 4];
  for (const week of unlockedWeeks) {
    const route = routes.weeks.find((row) => row.week === week);
    const detail = details.weeks.find((row) => row.number === week);
    const { pool, defaultTopicId } = buildLabTopics({ unlockedWeeks, currentWeek: week });
    const current = pool.find(({ id }) => id === defaultTopicId);
    const syllabusWeek = syllabus.weeks.find((row) => row.number === week);
    const stage = syllabus.stages.find((row) => row.number === syllabusWeek.stage);
    const phase = stage.phases.find((row) => row.weeks === syllabusWeek.phase);
    assert.equal(current.id, `week-${week}-task`);
    assert.equal(current.sourceLabel, `Topic from Week ${week} · ${syllabusWeek.theme}`);
    assert.equal(current.prompt, route.prompt);
    assert.deepEqual(current.plan, route.route);
    assert.deepEqual(current.phrases, detail.speaking.phraseBank);
    assert.equal(current.grammarFocus, syllabusWeek.mainGrammar);
    assert.equal(current.pronunciationTip, phase.pronunciationFocus);
    assert.equal(current.checklist.join('|'), route.checklist.join('|'));
  }
});
