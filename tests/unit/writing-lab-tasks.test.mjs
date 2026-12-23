import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writingBlock, writingLabTasksForWeek, writingLabTasksOfType, writingLabModel, defaultWritingLabTaskId } from '../../lib/curriculum/writing-lab-tasks.mjs';
import { nextItemId, parseRecentIds, pushRecentId } from '../../lib/curriculum/lab-topic-rotation.mjs';
import { buildWritingTaskIndex, nextWritingTaskId, writingTaskAvailable } from '../../lib/curriculum/writing-lab-rotation.mjs';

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

test('all weeks without an authored default resolve a deterministic in-block task (C1 rotation)', () => {
  const BLOCK_TYPE_ROTATION = ['informal email', 'formal email', 'review', 'article'];
  for (let week = 1; week <= 32; week++) {
    assert.equal(defaultWritingLabTaskId(week, true), null);
    const id = defaultWritingLabTaskId(week, false);
    const tasks = writingLabTasksForWeek(week);
    assert.ok(tasks.some((t) => t.id === id), `week ${week} default is in block`);
    const task = tasks.find((t) => t.id === id);
    const position = ((week - 1) % 4);
    const wanted = position === 3 ? (Math.ceil(week / 4) % 2 === 0 ? 'article' : 'essay') : BLOCK_TYPE_ROTATION[position];
    assert.equal(task.type, wanted, `week ${week} rotates to ${wanted}`);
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

test('the type index matches a plain filter and the O(1) pick matches the old scan', () => {
  for (let week = 1; week <= 32; week++) {
    const tasks = writingLabTasksForWeek(week);
    const index = buildWritingTaskIndex(tasks);
    for (const type of ['informal email', 'formal email', 'review', 'article', 'essay']) {
      const matching = tasks.filter((task) => task.type === type);
      assert.deepEqual(writingLabTasksOfType(week, type), matching, `week ${week} · ${type}`);
      // Include a current task from ANOTHER type: after the type picker moves
      // to article the active task may still be a review task, and the pick
      // must start at the new ring's first task (PR #189 regression).
      const otherType = ['informal email', 'formal email', 'review', 'article', 'essay'].find((item) => item !== type);
      const crossTypeCurrent = tasks.find((task) => task.type === otherType)?.id ?? '';
      for (const currentId of [...matching.map((task) => task.id), '', 'unknown-id', crossTypeCurrent]) {
        for (const recent of [[], matching.map((task) => task.id)]) {
          assert.equal(
            nextWritingTaskId(index, type, currentId, recent),
            nextItemId(matching, currentId, recent),
            `week ${week} · ${type} · ${currentId} · recent ${recent.length}`,
          );
        }
      }
    }
  }
});

test('selecting a type and Another task each finish in under 50 ms with the real bank', () => {
  // The click handlers do no content validation: word counts, target words and
  // plan starters are checked in writing-lab-bank-draft.test.mjs, never in the
  // browser. Here the whole handler core runs against the real 80-prompt bank.
  for (let week = 1; week <= 32; week++) {
    const tasks = writingLabTasksForWeek(week);
    const typeStart = performance.now();
    const index = buildWritingTaskIndex(tasks);
    const type = tasks[0].type;
    const activeId = defaultWritingLabTaskId(week, false);
    const available = writingTaskAvailable(index, type, activeId);
    const typeMs = performance.now() - typeStart;
    assert.equal(available, true);
    assert.ok(typeMs < 50, `type selection took ${typeMs.toFixed(2)} ms in week ${week}`);

    const recent = pushRecentId([], activeId);
    const clickStart = performance.now();
    const next = nextWritingTaskId(index, type, activeId, recent);
    const clickMs = performance.now() - clickStart;
    assert.ok(next && next !== activeId, `week ${week}`);
    assert.ok(clickMs < 50, `"Another task" took ${clickMs.toFixed(2)} ms in week ${week}`);
  }

  // Both interactions stay sub-millisecond even repeated a hundred times, so a
  // reintroduced per-click scan of the bank fails this test loudly.
  const tasks = writingLabTasksForWeek(1);
  const index = buildWritingTaskIndex(tasks);
  const loopStart = performance.now();
  for (let i = 0; i < 100; i += 1) {
    const available = writingTaskAvailable(index, 'review', tasks[0].id);
    const next = nextWritingTaskId(index, 'review', tasks[0].id, []);
    assert.equal(available, Boolean(next));
  }
  const loopMs = performance.now() - loopStart;
  assert.ok(loopMs < 50, `100 type picks + task switches took ${loopMs.toFixed(2)} ms`);
});

test('lab uses its week for grammar without counting or saving extra work as a weekly task', () => {
  const page = read('src/app/labs/[tool]/page.tsx');
  const selector = read('components/labs/WritingLabTaskSelector.tsx');
  const lab = read('components/labs/WritingLab.tsx');
  const route = read('src/app/api/writing/correct/route.ts');
  assert.match(page, /prompt: pronunciationWeek\.writingPrompt/);
  assert.match(selector, /Task from Week \$\{week\}/);
  assert.match(selector, /Extra task/);
  assert.match(selector, /labGrammarWeek: week/);
  assert.match(selector, /labTaskId: active\.id/);
  assert.match(selector, /try \{\s*return parseRecentIds\(window\.localStorage/);
  assert.match(selector, /try \{\s*window\.localStorage\.setItem/);
  // INP hotfix (#186): no modal confirm may block the click handler, and the
  // task switch runs inside a transition with the lab memoised.
  assert.doesNotMatch(selector, /window\.confirm/);
  assert.match(selector, /startTransition\(\(\) => setActiveId\(next\)\)/);
  assert.match(lab, /export default memo\(WritingLab\)/);
  assert.match(lab, /prompt: `\$\{activePrompt\}/);
  assert.match(lab, /weekNumber: labGrammarWeek \?\? lessonContext\?\.weekNumber/);
  assert.match(route, /body\.source === 'labs' \? null : syllabusWeek/);
  assert.match(route, /body\.source !== 'labs' && guard\.userId/);
  assert.match(route, /body\.source === 'labs' && guard\.userId && submissionId && !savingFailed/);
  assert.match(route, /canViewWeek\(labViewer\.role, weekNumber\)/);
  assert.match(page, /defaultWritingLabTaskId\(weekNumber, Boolean\(pronunciationWeek\)\)/);
});
