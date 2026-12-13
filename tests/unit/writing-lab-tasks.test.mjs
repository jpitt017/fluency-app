import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writingBlock, writingLabTasksForWeek, writingLabModel, defaultWritingLabTaskId } from '../../lib/curriculum/writing-lab-tasks.mjs';
import { nextItemId, parseRecentIds, pushRecentId } from '../../lib/curriculum/lab-topic-rotation.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('writing tasks are scoped to the current four-week block and omit model answers', () => {
  assert.equal(writingBlock(0), null);
  assert.equal(writingBlock(32), 8);
  assert.equal(writingBlock(33), null);
  const tasks = writingLabTasksForWeek(1);
  assert.ok(tasks.length >= 5);
  assert.deepEqual(writingLabTasksForWeek(4), tasks);
  for (const task of tasks) {
    assert.equal('model' in task, false);
    assert.ok(task.prompt && task.reader && task.purpose);
    assert.ok(writingLabModel(task.id, 1));
    assert.equal(writingLabModel(task.id, 5), null);
  }
});

test('all weeks without an authored default use the first task in the matching block', () => {
  for (let week = 1; week <= 32; week++) {
    assert.equal(defaultWritingLabTaskId(week, true), null);
    assert.equal(defaultWritingLabTaskId(week, false), writingLabTasksForWeek(week)[0].id);
    assert.equal(writingLabTasksForWeek(week)[0].block, Math.ceil(week / 4));
  }
  assert.equal(defaultWritingLabTaskId(33, false), null);
});

test('rotation avoids the current item even after all tasks are recent', () => {
  const pool = [{ id: 'one' }, { id: 'two' }];
  const recent = pushRecentId(pushRecentId([], 'two'), 'one');
  assert.equal(nextItemId(pool, 'one', recent), 'two');
  assert.deepEqual(parseRecentIds('{broken'), []);
  assert.deepEqual(parseRecentIds('null'), []);
});

test('lab uses its week for grammar without counting or saving extra work as a weekly task', () => {
  const page = read('src/app/labs/page.tsx');
  const selector = read('components/labs/WritingLabTaskSelector.tsx');
  const lab = read('components/labs/WritingLab.tsx');
  const route = read('src/app/api/writing/correct/route.ts');
  assert.match(page, /prompt: pronunciationWeek\.writingPrompt/);
  assert.match(selector, /Task from Week \$\{week\}/);
  assert.match(selector, /Extra task/);
  assert.match(selector, /labGrammarWeek: week/);
  assert.match(selector, /labTaskId: active\.id/);
  assert.match(selector, /try \{ return parseRecentIds\(window\.localStorage/);
  assert.match(selector, /try \{ window\.localStorage\.setItem/);
  assert.match(lab, /prompt: `\$\{activePrompt\}/);
  assert.match(lab, /weekNumber: labGrammarWeek \?\? lessonContext\?\.weekNumber/);
  assert.match(route, /body\.source === 'labs' \? null : syllabusWeek/);
  assert.match(route, /body\.source !== 'labs' && guard\.userId/);
  assert.match(route, /body\.source === 'labs' && guard\.userId && submissionId && !savingFailed/);
  assert.match(route, /canViewWeek\(labViewer\.role, weekNumber\)/);
  assert.match(page, /defaultWritingLabTaskId\(weekNumber, Boolean\(pronunciationWeek\)\)/);
});
