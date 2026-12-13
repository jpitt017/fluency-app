import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bank = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', import.meta.url), 'utf8'));

test('draft writing examples have complete plans and models within their word range', () => {
  const ids = new Set();
  for (const task of bank.tasks) {
    assert.ok(!ids.has(task.id), `duplicate id ${task.id}`);
    ids.add(task.id);
    assert.ok(task.reader && task.purpose && task.prompt, task.id);
    assert.ok(task.plan.length >= 3 && task.plan.length <= 4, task.id);
    assert.ok(task.targetWords.length >= 3 && task.targetWords.length <= 4, task.id);
    const model = task.model.toLocaleLowerCase('en-GB');
    for (const step of task.plan) {
      assert.ok(step.whatToSay && model.includes(step.starter.toLocaleLowerCase('en-GB')), `${task.id}: missing starter ${step.starter}`);
    }
    assert.ok(task.targetWords.filter((word) => model.includes(word.toLocaleLowerCase('en-GB'))).length >= 2, task.id);
    const count = task.model.trim().split(/\s+/).length;
    assert.ok(count >= task.wordRange[0] && count <= task.wordRange[1], `${task.id}: ${count} words`);
  }
});
