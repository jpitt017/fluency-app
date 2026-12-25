import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { grammarApostropheReason, grammarFixHint, grammarGapHint, isTwoTryGrammarItem } from '../../lib/curriculum/grammar-marking.mjs';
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
