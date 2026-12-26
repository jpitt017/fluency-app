import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countWords } from '../../lib/b1b2/text-utils.mjs';
import { rangesInText, syllabusWritingRange } from '../../lib/curriculum/content-rules.mjs';
import { writingLabTasksForWeek, writingLabWordRange } from '../../lib/curriculum/writing-lab-tasks.mjs';

const bank = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', import.meta.url), 'utf8'));
const types = ['informal email', 'formal email', 'review', 'article', 'essay'];
// Extend this list only when a whole block has been authored and reviewed.
const completedBlocks = [1, 2, 3, 4, 5, 6, 7, 8];

test('each completed block has at least two distinct tasks of each type', () => {
  for (const block of completedBlocks) for (const type of types) {
    assert.ok(bank.tasks.filter((task) => task.block === block && task.type === type).length >= 2, `block ${block}: ${type}`);
  }
});

// Weeks 1–4 and 5–8 follow the syllabus. Weeks 9–32 wait for the owner's decision.
const expectedRanges = [[120, 150], [150, 180], ...Array(6).fill([140, 190])];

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
    const expectedRange = expectedRanges[task.block - 1];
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

// H2: the lab's "Grammar to try" must fit the prompt's type, not the current
// week's narrative grammar — unless the prompt itself narrates.
const TYPE_GRAMMAR = {
  essay: ['comparative', 'opinion'],
  review: ['describ', 'recommend'],
  'formal email': ['polite', 'request'],
  'informal email': ['invitation', 'question'],
  article: ['advice', 'present simple'],
};
const NARRATIVE_PROMPT = /(what happened|what you did|got used to|recently enjoyed|what you could have done)/i;

test('every task carries grammar that fits its prompt type (H2)', () => {
  for (const task of bank.tasks) {
    assert.ok(Array.isArray(task.grammar) && task.grammar.length >= 3, `${task.id}: grammar list`);
    const joined = task.grammar.join(' ').toLocaleLowerCase('en-GB');
    for (const keyword of TYPE_GRAMMAR[task.type]) {
      assert.ok(joined.includes(keyword), `${task.id}: grammar "${joined}" does not fit ${task.type} (${keyword})`);
    }
    if (NARRATIVE_PROMPT.test(task.prompt)) {
      assert.ok(joined.includes('past simple'), `${task.id}: narrating prompt keeps the past simple`);
    }
  }
  // The exercise essay from the 13 Dec live test must not borrow Week 1's
  // narrative grammar ("future with going to"): it is an opinion essay.
  const essay = bank.tasks.find((task) => task.id === 'w01-04-essay-01');
  assert.ok(essay, 'live-test essay exists');
  assert.equal(essay.grammar.includes('future with going to'), false, 'essay keeps its own grammar');
  assert.ok(essay.grammar.join(' ').includes('comparative'), 'essay asks for comparatives');
});

// H3: like the week tasks, each paragraph shows 1–2 sentence starters, and
// every starter card carries a Use example taken from the model answer.
test('every plan step offers 1–2 sentence starters with a Use example (H3)', () => {
  for (const task of bank.tasks) {
    for (const step of task.plan) {
      assert.ok(step.starters?.length >= 1 && step.starters.length <= 2, `${task.id}: ${step.starter} starters`);
      for (const starter of step.starters) {
        assert.match(starter.phrase, /…|\.{3}/u, `${task.id}: frame needs an ellipsis: ${starter.phrase}`);
        assert.ok(starter.example.trim().length > 10, `${task.id}: example for ${starter.phrase}`);
        const firstWord = starter.phrase.split(/\s+/)[0].replace(/…/g, '').toLocaleLowerCase('en-GB');
        assert.ok(
          starter.example.toLocaleLowerCase('en-GB').startsWith(firstWord),
          `${task.id}: example "${starter.example}" does not demonstrate ${starter.phrase}`,
        );
      }
    }
  }
});

test('Weeks 1–8: the counter, the task text and the feedback use the syllabus word range', () => {
  for (let week = 1; week <= 8; week++) {
    const range = syllabusWritingRange(week);
    assert.deepEqual(range, week <= 4 ? [120, 150] : [150, 180], `week ${week}`);
    const tasks = writingLabTasksForWeek(week);
    assert.equal(tasks.length, 10, `week ${week}`);
    for (const task of tasks) {
      assert.deepEqual(task.wordRange, range, `${task.id}: the counter`);
      assert.deepEqual(rangesInText(task.prompt), [range], `${task.id}: the task text`);
      assert.deepEqual(writingLabWordRange(task.id), range, `${task.id}: the feedback`);
    }
  }
});
