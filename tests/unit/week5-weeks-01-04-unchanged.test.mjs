import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { WEEKS, promptsForWeek, proposalsForWeek, rulesForWeek } from '../fixtures/weeks-01-04-checker.mjs';

const saved = JSON.parse(readFileSync(new URL('../fixtures/weeks-01-04-checker.json', import.meta.url), 'utf8'));
const json = (value) => JSON.parse(JSON.stringify(value));

for (const week of WEEKS) {
  test(`Week ${week}: the prompts, the profiles and the week lists are the same, word for word`, () => {
    assert.deepEqual(json(promptsForWeek(week)), saved[week].prompts);
  });

  test(`Week ${week}: the fixed rules find the same mistakes`, () => {
    assert.deepEqual(json(rulesForWeek(week)), saved[week].rules);
  });

  test(`Week ${week}: possible AI suggestions are treated the same`, () => {
    assert.deepEqual(json(proposalsForWeek(week)), saved[week].proposals);
  });
}
