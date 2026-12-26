import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { computeWordDiff, markChangedWords } from '../../lib/b1b2/diff.ts';
import { finalFixExplanation, isGoodExplanation, normaliseExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { fullSentenceFor } from '../../lib/curriculum/answer-feedback.mjs';
import { choiceFeedbackLines } from '../../lib/curriculum/input-choice-feedback.mjs';
import { restoreInputAnswer } from '../../lib/curriculum/input-feedback.mjs';
import { VOCABULARY_STEP_INSTRUCTIONS, WORDS_WITH_AUDIO_INSTRUCTION } from '../../lib/curriculum/learner-instructions.mjs';
import { grammarApostropheReason, grammarFixHint, grammarGapHint, grammarLearnerSentence, isTwoTryGrammarItem } from '../../lib/curriculum/grammar-marking.mjs';
import { buildLabTopics } from '../../lib/curriculum/lab-topics.mjs';
import { pronunciationFocusForWeek } from '../../lib/curriculum/pronunciation-support.mjs';
import { WRITING_TYPES, writingLabTasksForWeek } from '../../lib/curriculum/writing-lab-tasks.mjs';
import { buildWritingTaskIndex, nextWritingTaskId } from '../../lib/curriculum/writing-lab-rotation.mjs';
import { PLACEMENT_LEVELS, savedLevelTestResult } from '../../lib/curriculum/placement-progress.mjs';
import { APOSTROPHE_HINT, onlyApostropheWrong } from '../../lib/curriculum/missing-apostrophe.mjs';

import { WRITING_STEP_ORDER } from '../../lib/curriculum/learner-steps.mjs';
import { showsPlanPoints, supportLevelForWeek } from '../../lib/curriculum/support-level.mjs';
import { buildParagraphPlanPrompts } from '../../lib/curriculum/week-writing-support.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const inputReasons = JSON.parse(read('lib/curriculum/input-reasons.json')).items;
const text = (tokens) => tokens.map((token) => token.text).join(' ');
const words = (tokens, type) => tokens.filter((token) => token.type === type).map((token) => token.text);

test('6: the Listen line is shown only when every word has a recording', () => {
  assert.doesNotMatch(VOCABULARY_STEP_INSTRUCTIONS[0], /listen/i);
  assert.match(WORDS_WITH_AUDIO_INSTRUCTION, /Tap Listen to hear each one\./);
  assert.match(read('components/b1b2/VocabularyPractice.tsx'), /step === 0 && cards\.length > 0 && cards\.every\(\(card\) => card\.audioUrl\)\s*\? WORDS_WITH_AUDIO_INSTRUCTION : VOCABULARY_STEP_INSTRUCTIONS\[step\]/);
});

test('7: a gap card never shows "The changes"', () => {
  const studio = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(studio, /const showChanges = !isQuestion && !isGapCard && hasRealChanges\(diffTokens\);/);
  assert.equal(studio.match(/<WordDiffLine tokens/g).length, 3);
  assert.equal(studio.match(/showChanges && \(/g).length, 3, 'every changes line uses the one rule');
});

test('18: the correct sentence keeps its capital letter and has no stray space', () => {
  const landlord = "We're meeting the landlord at ten tomorrow. It's all arranged.";
  const marked = markChangedWords("We meet the landlord at ten tomorrow. It's all arranged.", landlord);
  assert.equal(text(marked), landlord);
  assert.deepEqual(words(marked, 'added'), ["We're", 'meeting']);
  const clouds = "Look at those clouds! It's going to rain.";
  assert.equal(text(markChangedWords('Look at those clouds! It will rain.', clouds)), clouds);
  assert.deepEqual(words(markChangedWords('Look at those clouds! It will rain.', clouds), 'added'), ["It's", 'going', 'to']);
  // Same words, written another way: nothing is marked.
  assert.deepEqual(words(markChangedWords('We are meeting.', "We're meeting."), 'added'), []);
});

test('18: every accepted grammar sentence is shown exactly as written, whatever the learner typed', () => {
  for (const { grammar } of details.weeks) {
    for (const item of grammar.practice.items) {
      if (item.step === 'Use it' || item.options.length || !item.prompt.includes('___')) continue;
      const wrong = Array.isArray(item.key) ? item.key.map(() => 'zzz') : 'zzz';
      const correct = fullSentenceFor(item.prompt, item.key);
      assert.equal(text(markChangedWords(grammarLearnerSentence(item, wrong) ?? '', correct)), correct, item.id);
      assert.doesNotMatch(correct, /^\p{Ll}|\s['’](?:s|re|ll|ve|m|d)\b/u, item.id);
    }
  }
});

test('18: the changes line keeps the capital letter and never cuts "It\'s"', () => {
  const landlord = computeWordDiff('We meet the landlord.', "We're meeting the landlord.");
  assert.deepEqual(words(landlord, 'same'), ['We', 'the', 'landlord.']);
  assert.deepEqual(words(landlord, 'added'), ['are', 'meeting']);
  const rain = computeWordDiff('It will rain.', "It's going to rain.");
  assert.deepEqual(words(rain, 'removed'), ['It', 'will']);
  assert.deepEqual(words(rain, 'added'), ["It's", 'going', 'to']);
});

test('30: a True/False reason is a full sentence, then the quotation on its own line', () => {
  let checked = 0;
  for (const skill of ['reading', 'listening']) for (const { week, questions } of details[skill].weeks) for (const item of questions) {
    if (!/^(?:True|False)\s*\(/.test(item.key)) continue;
    const reviewed = inputReasons.find((entry) => entry.week === week && entry.skill === skill && entry.id === item.id);
    for (const answer of item.options) {
      const correct = item.key.startsWith(answer);
      const feedback = restoreInputAnswer(item, { answer, correct }, reviewed);
      const lines = choiceFeedbackLines(feedback);
      assert.equal(lines.length, 2, `${item.id}: ${lines}`);
      assert.match(lines[0], /^\p{Lu}[^“”]*\.$/u, item.id);
      assert.match(lines[1], /^“\p{Lu}[^”]+”$/u, item.id);
    }
    checked += 1;
  }
  assert.ok(checked >= 9);
  // An item with no reason yet still gets a sentence, not the bare note.
  const item = { options: ['True', 'False'], key: 'False (she had visited twice on holiday)' };
  assert.deepEqual(choiceFeedbackLines(restoreInputAnswer(item, { answer: 'True', correct: false }, { sourceLine: 'I had visited the UK twice on holiday.' })),
    ['She had visited twice on holiday.', '“I had visited the UK twice on holiday.”']);
});

test('"Use in past narrative the verb must be…" is written as a sentence', () => {
  for (const raw of ['in past narrative the verb must be in the past simple', 'Use in past narrative the verb must be in the past simple.']) {
    const fixed = normaliseExplanation(raw);
    assert.equal(fixed, 'In a story about the past, the verb must be in the past simple.');
    assert.equal(isGoodExplanation(fixed), true);
    assert.equal(finalFixExplanation(raw, 'Then I go home', 'Then I went home'), fixed);
  }
  // Labels still become a full sentence.
  assert.equal(normaliseExplanation('will for quick decisions'), 'Use will for quick decisions.');
  assert.equal(normaliseExplanation('modal can for ability'), 'Use the modal can for ability.');
  assert.equal(normaliseExplanation('on Monday, not in Monday'), 'Use on Monday, not in Monday.');
});

// Pilot report, rows 18-23, and one name for the level test.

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

test('row 24: one name for the level: the menu says what the level test said, and nothing before it', () => {
  assert.equal(savedLevelTestResult({ band: 'Foundation' }), 'Below B1');
  assert.equal(savedLevelTestResult({ band: 'Stage 1' }), 'B1');
  assert.equal(savedLevelTestResult({ band: 'Stage 2', score: 22 }), PLACEMENT_LEVELS.stage2.level);
  for (const none of [null, undefined, {}, { band: null }, { band: 'toString' }, { band: 'B1_low' }]) assert.equal(savedLevelTestResult(none), null);
  // The names above are the ones the finished test may save.
  assert.match(read('src/app/api/placement/complete/route.ts'), /BANDS = new Set\(\['Foundation', 'Stage 1', 'Stage 2'\]\)/);
  const header = read('components/b1b2/AppHeader.tsx');
  assert.equal(header.match(/summary\.level &&/g)?.length, 2);
  assert.equal(header.match(/Your level: \{summary\.level\}/g)?.length, 2);
  for (const file of ['components/b1b2/AppHeader.tsx', 'lib/b1b2/data.ts']) assert.doesNotMatch(read(file), /B1 Low|learner_band/, file);
});

test('row 25: Speaking counts its final steps from the start', () => {
  const speaking = read('components/b1b2/WeekSpeakingSupport.tsx');
  for (const key of ['feedback', 'model', 'finish']) assert.match(speaking, new RegExp(`steps\\.push\\(later\\('${key}'\\)\\);`), key);
  const flow = read('components/b1b2/TaskStepFlow.tsx');
  assert.match(flow, /const steps = allSteps\.filter\(\(step\) => !step\.later && !step\.skipped\);/, 'a later or skipped step can never be opened');
  assert.match(flow, /const counted = allSteps\.filter\(\(step\) => !step\.optional\);/);
  assert.match(read('components/b1b2/TaskStepper.tsx'), /const closed = step\.later \|\| step\.skipped;[\s\S]*disabled=\{closed \|\| /);
  assert.match(read('components/b1b2/TaskStepper.tsx'), /\{step\.later && <span[^>]*>Opens later<\/span>\}/, 'the words, not only a colour');
  assert.doesNotMatch(read('lib/b1b2/speaking-plan.mjs'), /SPEAKING_HEADER = '[^']*\d parts/);
});

test('Writing counts its final steps from the start: 6 in Weeks 1–16, 5 in Weeks 17–32', () => {
  const lab = read('components/labs/WritingLab.tsx');
  // Every step that is not optional is in the list from the start, open or not.
  for (const key of ['feedback', 'compare', 'draft2', 'finish']) assert.match(lab, new RegExp(`\\} else if \\(weekTask\\) \\{\\n    writingSteps\\.push\\(later\\('${key}'\\)\\);`), key);
  for (const start of ["(editable || weekTask) && paragraphPrompts.length > 0", 'editable || weekTask']) assert.ok(lab.includes(`if (${start}) {`), start);
  // Only the Plan step depends on the week, and never on the learner.
  const frame = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json')).weeks[0].writing.planFrame;
  const counted = WRITING_STEP_ORDER.filter((key) => key !== 'selfCheck');
  for (let week = 1; week <= 32; week += 1) {
    const plan = showsPlanPoints(supportLevelForWeek(week)) && buildParagraphPlanPrompts(frame, [], week).length > 0;
    assert.equal(counted.filter((key) => key !== 'plan' || plan).length, week <= 16 ? 6 : 5, `week ${week}`);
  }
  // A skipped Draft 2 has its own word, never a tick, and cannot be opened.
  assert.match(lab, /stage === 'skipped'\) \{\n    writingSteps\.push\(\{ key: 'draft2'[^\n]*skipped: true, done: false/);
  assert.match(read('components/b1b2/TaskStepper.tsx'), /\{step\.skipped && <span[^>]*>Skipped<\/span>\}/);
  assert.match(read('components/b1b2/TaskStepFlow.tsx'), /complete: !step\.later && !step\.skipped && isDone\(step\)/);
});
