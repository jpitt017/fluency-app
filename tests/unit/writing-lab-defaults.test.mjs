import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { defaultWritingLabTask, defaultWritingLabTaskId, writingLabTasksForWeek } from '../../lib/curriculum/writing-lab-tasks.mjs';

const bank = JSON.parse(fs.readFileSync('supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', 'utf8'));

/**
 * C1/C2 (34e live retest): writing lab defaults rotate and model answers
 * have B2 First-style titles.
 */

test('C1: weeks 5-32 have no two consecutive weeks sharing the same default prompt', () => {
  const defaults = [];
  for (let week = 5; week <= 32; week++) {
    const task = defaultWritingLabTask(week, false);
    assert.ok(task, `week ${week} has a default task`);
    defaults.push({ week, id: task.id, type: task.type });
  }
  for (let i = 1; i < defaults.length; i++) {
    assert.notEqual(
      defaults[i].id,
      defaults[i - 1].id,
      `weeks ${defaults[i - 1].week} and ${defaults[i].week} share the same default: ${defaults[i].id}`,
    );
  }
});

test('C1: default type rotates within each block (informal → formal → review → article/essay)', () => {
  const expected = ['informal email', 'formal email', 'review'];
  for (let week = 5; week <= 32; week++) {
    const task = defaultWritingLabTask(week, false);
    const position = ((week - 1) % 4);
    if (position < 3) {
      assert.equal(task.type, expected[position], `week ${week} (pos ${position})`);
    } else {
      assert.match(task.type, /^(article|essay)$/, `week ${week} (pos 3) is article or essay`);
    }
  }
});

test('C1: a week with an authored weekly task keeps no bank default', () => {
  assert.equal(defaultWritingLabTaskId(5, true), null);
  assert.equal(defaultWritingLabTask(5, true), null);
});

test('C2: every review and article model answer has a B2 First-style title', () => {
  const reviewArticles = bank.tasks.filter((t) => t.type === 'review' || t.type === 'article');
  assert.ok(reviewArticles.length >= 32, 'expected 32 review/article tasks');
  for (const task of reviewArticles) {
    const lines = String(task.model ?? '').split('\n');
    const title = lines[0].trim();
    assert.ok(title.length >= 10, `${task.id} title too short: "${title}"`);
    assert.ok(title.length <= 80, `${task.id} title too long: "${title}"`);
    assert.equal(lines[1], '', `${task.id} title must be followed by a blank line`);
    assert.match(lines[2] ?? '', /\S/, `${task.id} body missing after title`);
    // Title should look like a title (capitalised), not a sentence that runs on.
    assert.match(title, /^[A-Z"']/, `${task.id} title should start with a capital letter`);
  }
});
