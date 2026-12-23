import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { currentInputRows, inputAnswerKey, isFinalInputAttempt } from '../../lib/curriculum/input-attempts.mjs';

const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));
const reasons = JSON.parse(readFileSync('lib/curriculum/input-reasons.json', 'utf8'));
const questions = (skill, week) => details[skill].weeks.find((entry) => entry.week === week).questions;

test('Task 49 1.27: every week has 1 gist, 6 detail, 1 attitude and 2 language questions', () => {
  for (const skill of ['reading', 'listening']) {
    for (let week = 1; week <= 4; week += 1) {
      const steps = questions(skill, week).map((question) => question.step);
      assert.deepEqual(steps, ['Gist', 'Detail', 'Detail', 'Detail', 'Detail', 'Detail', 'Detail', 'Attitude', 'Language', 'Language'], `${skill} ${week}`);
    }
  }
  // Changed items from the 20 Dec content.
  assert.equal(questions('reading', 2).find((q) => q.id === 'R2-D1').key, 'that he is too old to change career');
  assert.equal(questions('reading', 2).find((q) => q.id === 'R2-D2').key, 'a primary school teacher');
  assert.equal(questions('listening', 3).find((q) => q.id === 'L3-X2').key, 'arrange');
  assert.equal(questions('listening', 4).find((q) => q.id === 'L4-X1').key, 'set off');
  // Removed items stay removed.
  for (const id of ['R1-X3', 'R2-X3', 'R3-X3', 'R4-X3', 'L1-X3', 'L2-X3', 'L3-X3', 'L4-X3']) {
    assert.equal(reasons.items.some((entry) => entry.id === id), false, id);
  }
});

test('Task 49 7.71: reading and listening never test the same word or question in one week', () => {
  for (let week = 1; week <= 4; week += 1) {
    const read = questions('reading', week);
    const heard = questions('listening', week);
    const readQuestions = new Set(read.map((q) => q.question.toLowerCase()));
    assert.equal(heard.some((q) => readQuestions.has(q.question.toLowerCase())), false, `week ${week}`);
    const readKeys = new Set(read.filter((q) => q.step === 'Language').map((q) => q.key.toLowerCase()));
    assert.equal(heard.filter((q) => q.step === 'Language').some((q) => readKeys.has(q.key.toLowerCase())), false, `week ${week}`);
  }
  assert.equal(JSON.stringify(questions('listening', 3)).includes('get on with'), false);
  assert.equal(JSON.stringify(questions('listening', 4)).includes('Christmas market held'), false);
});

test('a question rewritten under an old ID is saved under a new answer key', () => {
  const rewritten = questions('reading', 2).find((q) => q.id === 'R2-D1');
  assert.equal(inputAnswerKey(rewritten), 'R2-D1.v2');
  const unchanged = questions('reading', 1).find((q) => q.id === 'R1-G1');
  assert.equal(inputAnswerKey(unchanged), 'R1-G1');
  // Every reused ID whose question changed has its own key.
  for (const id of ['R1-X2', 'R2-X1', 'R2-X2', 'R3-X2', 'R4-X1', 'R4-X2']) {
    assert.equal(inputAnswerKey(questions('reading', Number(id[1])).find((q) => q.id === id)), `${id}.v2`);
  }
  for (const id of ['L1-X1', 'L1-X2', 'L2-X2', 'L3-D1', 'L3-D5', 'L3-X2', 'L4-D6', 'L4-X1']) {
    assert.equal(inputAnswerKey(questions('listening', Number(id[1])).find((q) => q.id === id)), `${id}.v2`);
  }
});

test('an old saved answer never counts, restores or locks against the rewritten question', () => {
  const week2 = questions('reading', 2);
  const rows = [
    { item_id: 'R2-D1', answer: '28', correct: true },            // old "How old is Daniel?"
    { item_id: 'R2-X3', answer: 'deadline', correct: true },      // removed question
    { item_id: 'R2-G1', answer: week2[0].key, correct: true },    // unchanged question
    { item_id: 'R2-D1.v2', answer: 'that he is too old to change career', correct: true },
  ];
  const current = currentInputRows(week2, rows);
  assert.deepEqual(current.map((row) => [row.item_id, row.answer]), [
    ['R2-G1', week2[0].key],
    ['R2-D1', 'that he is too old to change career'],
  ]);
  // Old rows only: the rewritten question is still open.
  const finished = new Set(currentInputRows(week2, rows.slice(0, 3)).filter((row) => isFinalInputAttempt(row, false)).map((row) => row.item_id));
  assert.equal(finished.has('R2-D1'), false);
  assert.equal(finished.has('R2-G1'), true);
});

test('every server read and write of reading/listening answers uses the answer key', () => {
  const mark = readFileSync('src/app/api/week/input/mark/route.ts', 'utf8');
  assert.match(mark, /\.eq\('item_id', inputAnswerKey\(item\)\)/);
  assert.match(mark, /item_id: inputAnswerKey\(item\),/);
  assert.match(mark, /currentInputRows\(completionQuestions, savedAnswers\)/);
  assert.match(readFileSync('src/app/api/week/input/route.ts', 'utf8'), /currentInputRows\(bundled, answers \?\? \[\]\)/);
  assert.match(readFileSync('lib/curriculum/week-input-answers.ts', 'utf8'), /inputAnswerKey\(question\) === row\.item_id/);
  assert.match(readFileSync('lib/curriculum/learner-week.ts', 'utf8'), /currentInputRows\(bundled, savedRows\)/);
  assert.match(readFileSync('lib/curriculum/week-progress.ts', 'utf8'), /currentInputRows\(/);
  assert.match(readFileSync('src/app/api/week/reading/gloss/route.ts', 'utf8'), /currentInputRows\(bankQuestions/);
  // The browser only ever sees the question ID.
  assert.doesNotMatch(readFileSync('lib/curriculum/input-marking.mjs', 'utf8'), /answerKey/);
});
