import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { completedStepTransition, firstUnfinishedStep } from '../../lib/curriculum/learner-steps.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** The source of each `steps.push({ … content` block, by step key. */
function stepBlocks(source, list) {
  const blocks = new Map();
  for (const part of source.split(`${list}.push({`).slice(1)) {
    const head = part.slice(0, part.indexOf('content:'));
    blocks.set(head.match(/key: '(\w+)'/)[1], head);
  }
  return blocks;
}
const opensNext = (blocks) => [...blocks].filter(([, head]) => /opensNext: true/.test(head)).map(([key]) => key);

test('a finished step stays open unless its result is in the next step', () => {
  const steps = (key, extra = {}) => [{ key, done: true, ...extra }, { key: 'after', done: false }];
  assert.deepEqual(completedStepTransition(steps('part3'), 'part3', false, ['plan']), { seen: ['plan', 'part3'], nextKey: 'part3' });
  assert.deepEqual(completedStepTransition(steps('try1', { opensNext: true }), 'try1', false), { seen: ['try1'], nextKey: 'after' });
  // A step that opens the next one, with nothing after it yet, stays too.
  assert.equal(completedStepTransition([{ key: 'try1', done: true, opensNext: true }], 'try1', false).nextKey, 'try1');
});

test('only try 1 and Draft 1 open the next step, which holds their feedback', () => {
  const speaking = stepBlocks(read('components/b1b2/WeekSpeakingSupport.tsx'), 'steps');
  assert.deepEqual([...speaking.keys()], ['part1', 'plan', 'try1', 'feedback', 'try2', 'part3', 'model', 'finish']);
  assert.deepEqual(opensNext(speaking), ['try1']);
  const writing = stepBlocks(read('components/labs/WritingLab.tsx'), 'writingSteps');
  assert.deepEqual([...writing.keys()], ['plan', 'draft1', 'feedback', 'compare', 'selfCheck', 'draft2', 'finish']);
  assert.deepEqual(opensNext(writing), ['draft1']);
});

test('once a step is done, Next is the main button and the step’s own button is not', () => {
  assert.match(read('components/b1b2/TaskStepFlow.tsx'), /const primary = Boolean\(open\.nextPrimary\) \|\| isDone\(open\);/);
  assert.match(read('components/b1b2/WeekSpeakingSupport.tsx'), /primary=\{!retryChecked\}/);
  assert.match(read('components/labs/ConversationalSpeakingLab.tsx'), /finished \? SECONDARY_ACTION_BUTTON_CLASS : ACTION_BUTTON_CLASS/);
});

test('staying on the feedback does not change where a reload lands', () => {
  const after = (seen, steps) => firstUnfinishedStep(steps.map((step) => ({ ...step, done: step.done || seen.includes(step.key) })));
  const speaking = [
    { key: 'plan', done: true }, { key: 'try1', done: true }, { key: 'feedback', done: true },
    { key: 'try2', done: true, optional: true }, { key: 'part3', done: false }, { key: 'model', done: false }, { key: 'finish', done: false },
  ];
  assert.equal(after(completedStepTransition(speaking, 'try2', false).seen, speaking), 'part3');
  const finished = speaking.map((step) => step.key === 'part3' ? { ...step, done: true } : step);
  assert.equal(after(completedStepTransition(finished, 'part3', false).seen, finished), 'model');
});
