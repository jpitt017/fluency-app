import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countWords } from '../../lib/b1b2/text-utils.mjs';

const bank = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', import.meta.url), 'utf8'));
const types = ['informal email', 'formal email', 'review', 'article', 'essay'];
// Extend this list only when a whole block has been authored and reviewed.
const completedBlocks = [1, 2, 3, 4, 5, 6, 7, 8];

test('each completed block has at least two distinct tasks of each type', () => {
  for (const block of completedBlocks) for (const type of types) {
    assert.ok(bank.tasks.filter((task) => task.block === block && task.type === type).length >= 2, `block ${block}: ${type}`);
  }
});

test('draft writing examples have complete plans and models within their word range', () => {
  const ids = new Set();
  const prompts = new Set();
  for (const task of bank.tasks) {
    assert.ok(!ids.has(task.id), `duplicate id ${task.id}`);
    ids.add(task.id);
    assert.ok(!prompts.has(task.prompt), `duplicate prompt ${task.id}`);
    prompts.add(task.prompt);
    assert.ok(Number.isInteger(task.block) && task.block >= 1 && task.block <= 8, task.id);
    assert.ok(types.includes(task.type), task.id);
    assert.ok(task.reader && task.purpose && task.prompt, task.id);
    const expectedRange = task.block === 1 ? [100, 120] : [140, 190];
    assert.deepEqual(task.wordRange, expectedRange, task.id);
    assert.ok(task.prompt.includes(`${expectedRange[0]}–${expectedRange[1]} words`), task.id);
    assert.ok(task.plan.length >= 3 && task.plan.length <= 4, task.id);
    assert.ok(task.targetWords.length >= 3 && task.targetWords.length <= 4, task.id);
    const model = task.model.toLocaleLowerCase('en-GB');
    const paragraphs = model.split(/\n\s*\n/).map((p) => p.trim());
    let previous = -1;
    for (const step of task.plan) {
      const index = paragraphs.findIndex((p, i) => i > previous && p.startsWith(step.starter.toLocaleLowerCase('en-GB')));
      assert.ok(step.whatToSay && index > previous, `${task.id}: missing ordered paragraph starter ${step.starter}`);
      previous = index;
    }
    const matched = task.targetWords.filter((word) => {
      const escaped = word.toLocaleLowerCase('en-GB').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`\\b${escaped}\\b`, 'u').test(model);
    });
    assert.ok(matched.length >= 2, `${task.id}: uses only ${matched.join(', ')}`);
    const count = countWords(task.model);
    assert.ok(count >= task.wordRange[0] && count <= task.wordRange[1], `${task.id}: ${count} words`);
  }
});
