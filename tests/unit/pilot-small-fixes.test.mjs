import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { grammarApostropheReason, grammarFixHint, grammarGapHint, isTwoTryGrammarItem } from '../../lib/curriculum/grammar-marking.mjs';
import { buildLabTopics } from '../../lib/curriculum/lab-topics.mjs';
import { pronunciationFocusForWeek } from '../../lib/curriculum/pronunciation-focus.mjs';
import { WRITING_TYPES, writingLabTasksForWeek } from '../../lib/curriculum/writing-lab-tasks.mjs';
import { buildWritingTaskIndex, nextWritingTaskId } from '../../lib/curriculum/writing-lab-rotation.mjs';
import { APOSTROPHE_HINT, onlyApostropheWrong } from '../../lib/curriculum/missing-apostrophe.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

/** Source files a learner's screen can come from. Teacher pages keep their own specification terms. */
const TEACHER_ONLY = /^src\/app\/(?:curriculum|assessments|teacher)\/|^components\/curriculum\/|Teacher/;
function learnerFiles() {
  return ['src/app', 'components', 'lib'].flatMap((root) =>
    readdirSync(new URL(`../../${root}`, import.meta.url), { recursive: true })
      .map((name) => `${root}/${name}`)
      .filter((path) => /\.(?:tsx|ts|mjs)$/.test(path) && !path.endsWith('.d.mts') && !TEACHER_ONLY.test(path)));
}
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  // A thrown error goes to the server log, never to the screen.
  .replace(/throw new Error\(.*\);/g, '');

test('learners see one name for the test: "Level test"', () => {
  const oldName = /\b[Pp]lacement (?:[Cc]heck|[Tt]est|[Qq]uiz|questions)\b|>\s*Placement\b|Placement ·|\byour placement\b/;
  for (const path of learnerFiles()) {
    assert.doesNotMatch(withoutComments(read(path)), oldName, path);
  }
  assert.equal(read('components/b1b2/AppHeader.tsx').match(/^\s*Level test$/gm)?.length, 2);
  assert.match(read('src/app/page.tsx'), /<span>Level test<\/span>/);
  assert.match(read('components/b1b2/PlacementQuizClient.tsx'), />Level test<\/h1>/);
  assert.match(read('src/app/dashboard/page.tsx'), />Level test<\/h2>/);
});

test('row 19: the Draft 2 message uses the name that is on the button', () => {
  const lab = read('components/labs/WritingLab.tsx');
  assert.doesNotMatch(lab, /Check improved draft|The button is called/);
  assert.match(lab, /Your Draft 1 is in the box\. Change it, then press Check and save Draft 2\./);
  assert.match(lab, /stage === 'revise' \? 'Check and save Draft 2'/);
});

const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const typedItems = details.weeks.flatMap((week) => week.grammar.practice.items).filter(isTwoTryGrammarItem);
const item = (id) => typedItems.find((entry) => entry.id === id);

test('row 18: a right form without its apostrophe gets the apostrophe hint, not a tense hint', () => {
  assert.equal(grammarGapHint(item('W1-G5'), 'hadnt slept'), APOSTROPHE_HINT);
  assert.equal(grammarGapHint(item('W1-G5'), "had'nt slept"), APOSTROPHE_HINT);
  assert.equal(grammarGapHint(item('W2-VF1'), 'wont tell'), APOSTROPHE_HINT);
  assert.equal(grammarGapHint(item('W2-G1'), 're moving'), APOSTROPHE_HINT);
  assert.equal(grammarFixHint(item('W2-F2'), 'Im visiting my parents on Saturday because we arranged it last week.'), APOSTROPHE_HINT);
  assert.match(grammarApostropheReason(item('W1-G5'), 'hadnt slept'), /apostrophe is missing or in the wrong place/);
  // The hint never shows the answer.
  assert.doesNotMatch(APOSTROPHE_HINT, /n't|'(?:s|re|ve|ll|d|m)\b/);
});

test('row 18: every other wrong answer keeps its own hint', () => {
  for (const answer of ['havent slept', 'hadnt sleep', 'slept', "haven't slept", '']) {
    assert.equal(grammarGapHint(item('W1-G5'), answer), item('W1-G5').hint, answer);
  }
  assert.equal(grammarGapHint(item('W1-G5')), item('W1-G5').hint, 'no answer given');
});

test('row 18: right answers and good English are never sent to the apostrophe', () => {
  for (const entry of typedItems) {
    if (Array.isArray(entry.key)) continue;
    for (const right of [entry.key, ...(entry.accepted ?? [])]) {
      assert.equal(grammarApostropheReason(entry, right), null, `${entry.id}: ${right}`);
    }
  }
  const rightIs = (key) => (text) => text === key;
  assert.equal(onlyApostropheWrong('We were ill.', rightIs('We are ill.')), false);
  assert.equal(onlyApostropheWrong('its', rightIs('its')), false);
  assert.equal(onlyApostropheWrong(['dont', 'go'], (gaps) => gaps[0] === "don't" && gaps[1] === 'go'), true);
});

test('row 18: the page after a reload and Review use the same hint', () => {
  assert.match(read('lib/curriculum/fixed-answer-feedback.ts'), /hint: apostrophe \? grammarGapHint\(item, answer\) : item\.hint \?\? null/);
  assert.match(read('src/app/api/review/check-rewrite/route.ts'), /apostropheOnly \? APOSTROPHE_HINT : reviewRetryHint\(/);
});

const allWeeks = Array.from({ length: 32 }, (_, index) => index + 1);

test('row 20: Practice names the same pronunciation focus as the weekly task, in all 32 weeks', () => {
  const authored = JSON.parse(read('supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json')).weeks;
  const { pool } = buildLabTopics({ unlockedWeeks: allWeeks, currentWeek: 1 });
  for (const week of allWeeks) {
    const { focus } = authored.find((row) => row.week === week);
    assert.equal(pronunciationFocusForWeek(week)?.focus, focus, `week ${week}`);
    const topics = pool.filter((topic) => topic.week === week);
    assert.ok(topics.length, `week ${week} has speaking topics`);
    for (const topic of topics) assert.equal(topic.pronunciationTip, focus, topic.id);
  }
  const page = read('src/app/labs/[tool]/page.tsx');
  assert.match(page, /pronunciationFocus = pronunciationFocusForWeek\(weekNumber\)\?\.focus/);
  assert.doesNotMatch(page, /phaseForWeek/);
});

test('row 21: choosing a writing type always finds a task of that type, in all 32 weeks', () => {
  for (const week of allWeeks) {
    const tasks = writingLabTasksForWeek(week);
    const index = buildWritingTaskIndex(tasks);
    for (const type of WRITING_TYPES) {
      const id = nextWritingTaskId(index, type, '', []);
      assert.equal(tasks.find((task) => task.id === id)?.type, type, `week ${week}: ${type}`);
    }
  }
  const selector = read('components/labs/WritingLabTaskSelector.tsx');
  assert.match(selector, /else showTaskOfType\(nextType\)/);
  assert.match(selector, /<option value="">Week \{week\} task<\/option>/, 'the week\'s own task can be chosen again');
});

test('row 22: the small buttons are at least 44 px high', () => {
  const buttons = (path) => read(path).match(/<button\b[\s\S]*?<\/button>/g) ?? [];
  const shadowing = buttons('components/b1b2/ShadowingLab.tsx');
  assert.equal(shadowing.length, 6);
  for (const button of shadowing) assert.match(button, /\bmin-h-11\b/, button.slice(0, 200));
  assert.match(buttons('components/b1b2/GapText.tsx').find((button) => button.includes('gap-button-')), /\bmin-h-11\b/);
  assert.match(buttons('components/labs/WritingLab.tsx').find((button) => button.includes('Skip the second draft')), /\bmin-h-11\b/);
});

test('row 23: every "Press Finish again" has a Finish again button beside it', () => {
  const summary = read('components/b1b2/PracticeFeedback.tsx');
  assert.match(summary, /needsFinish = Boolean\(summary\.scoreNeedsRefresh\) \|\| summary\.reviewMistakes < summary\.wrong/);
  assert.match(summary, /\{needsFinish && \(\s*<button type="button" onClick=\{onFinishAgain\} disabled=\{finishDisabled\}[^>]*>\s*Finish again\s*<\/button>/);
  for (const name of ['Grammar', 'Vocabulary']) {
    assert.match(read(`components/b1b2/${name}Practice.tsx`), /onFinishAgain=\{finish\}\s*finishDisabled=\{busy \|\| checking\}/, name);
  }
});
