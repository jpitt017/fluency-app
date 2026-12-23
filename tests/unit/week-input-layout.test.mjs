import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DOCKED_PLAYER_CLASS,
  READING_TEXT_INNER_CLASS,
  READING_TEXT_PANEL_CLASS,
  formatClock,
  glossCheckScore,
  inputSummary,
  isInputQuestionResolved,
  isListeningPlayerPastViewport,
  isShortOptionSet,
  seededOptionRandom,
  shuffleInputOptions,
  questionPositionLabel,
  wordPositionLabel,
} from '../../lib/curriculum/week-input-ui.mjs';
import { projectReadingSupport } from '../../lib/curriculum/reading-support.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const readingContent = JSON.parse(read('supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json'));

test('multiple-choice options are shuffled without changing their values', () => {
  const original = ['key', 'real detail one', 'real detail two'];
  const shuffled = shuffleInputOptions(original, () => 0);
  assert.deepEqual(shuffled, ['real detail one', 'real detail two', 'key']);
  assert.deepEqual(original, ['key', 'real detail one', 'real detail two'], 'shuffle does not mutate authored options');
  const forQuestion = shuffleInputOptions(original, seededOptionRandom('R1-G1'));
  assert.notDeepEqual(forQuestion, original, 'the authored key-first order is not shown for this gist');
  assert.deepEqual(forQuestion, shuffleInputOptions(original, seededOptionRandom('R1-G1')), 'server and browser use the same per-question order');
  for (const week of [...details.reading.weeks, ...details.listening.weeks]) {
    const gist = week.questions.find((question) => question.step === 'Gist');
    assert.notDeepEqual(shuffleInputOptions(gist.options, seededOptionRandom(gist.id)), gist.options, `${gist.id} gets a shuffled order`);
  }
});

test('choice questions lock after one check; typed gaps keep the two-try policy', () => {
  assert.equal(isInputQuestionResolved(null, false), false);
  assert.equal(isInputQuestionResolved({ correct: false, retry: false }, false), true);
  assert.equal(isInputQuestionResolved({ correct: false, retry: false }, true), true);
  assert.equal(isInputQuestionResolved({ correct: false, retry: true }, true), false);
  assert.equal(isInputQuestionResolved({ correct: true, retry: false }, true), true);
});

test('positions, scores and the clock read exactly as the brief asks', () => {
  assert.equal(questionPositionLabel(2, 10), 'Question 3 of 10');
  assert.equal(wordPositionLabel(1, 4), 'Word 2 of 4');
  assert.equal(inputSummary(10, 8, 10), 'You answered 10 of 10. 8 were right.');
  assert.equal(inputSummary(10, 1, 10), 'You answered 10 of 10. 1 was right.');
  assert.equal(glossCheckScore(3, 4), 'You got 3 of 4 right.');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(95.7), '1:35');
  assert.equal(formatClock(Number.NaN), '0:00');
});

test('only True/False and Yes/No count as short option sets', () => {
  for (const options of [['True', 'False'], ['False', 'True'], ['yes', 'NO'], [' Yes ', 'No ']]) {
    assert.equal(isShortOptionSet(options), true, JSON.stringify(options));
  }
  for (const options of [[], ['True'], ['True', 'False', 'Maybe'], ['before', 'after'], ['not allowed', 'not necessary'], [null, 'True']]) {
    assert.equal(isShortOptionSet(options), false, JSON.stringify(options));
  }
  // Both sets really occur in the authored Weeks 1–4 bank.
  const options = [...details.reading.weeks, ...details.listening.weeks].flatMap((week) => week.questions.map((q) => q.options));
  assert.ok(options.some((set) => isShortOptionSet(set)));
});

test('the reading predict line is gone from the learner page but stays in the teacher JSON', () => {
  const before = read('components/b1b2/ReadingSupport.tsx');
  const projection = read('lib/curriculum/reading-support.mjs');
  const loader = read('lib/curriculum/learner-week.ts');
  const page = read('src/app/week/[n]/[task]/page.tsx');
  const teacher = read('components/curriculum/InputSpec.tsx');
  assert.doesNotMatch(before, /support\.predict/, 'no predict line before the reading questions');
  assert.doesNotMatch(before, /\{support\.predict\}|First line:/, 'no old predict copy rendered');
  assert.doesNotMatch(projection, /predict\s*[:,=]/, 'the learner projection has no predict field at all');
  assert.doesNotMatch(loader, /reading\.predict/, 'the loader no longer passes the authored predict');
  assert.match(before, /support\.before/, 'the purpose-for-reading line is shown');
  assert.match(before, /<WordsToKnow words=\{support\.wordsToKnow\}/, 'the new 4–6 word preparation replaces two key words');
  assert.match(page, /before=\{<ReadingBeforeQuestions/);
  // Teachers keep the authored prompt: JSON, validator and teacher page.
  for (const week of details.reading.weeks) assert.ok(week.predict.startsWith('Title:'), `week ${week.week} keeps its predict`);
  assert.match(read('supabase-b1-b2/scripts/validate-details.mjs'), /needs a prediction prompt/);
  assert.match(teacher, /content\.predict/);
});

test('no week can project the predict line, even if a caller passes one', () => {
  for (const week of details.reading.weeks) {
    const projected = projectReadingSupport(readingContent, week.week, {
      text: week.text,
      predict: week.predict,
    });
    assert.equal(Object.hasOwn(projected, 'predict'), false, `week ${week.week}`);
    assert.equal(JSON.stringify(projected).includes(week.predict), false, `week ${week.week} text leaked`);
    assert.equal(projected.context.length > 0, true, `week ${week.week} keeps its context`);
    assert.equal(projected.keyWords.length, 2, `week ${week.week} keeps its two key words`);
  }
});

test('listening keeps the structured intro and never renders the old predict line', () => {
  const intro = read('components/b1b2/ListeningSupport.tsx');
  const loader = read('lib/curriculum/learner-week.ts');
  assert.match(intro, /support\.before/, 'the brief’s purpose-for-listening prompt replaces prediction');
  assert.doesNotMatch(loader, /listening\.predict/, 'the old Title/Caption line is not projected');
  for (const week of details.listening.weeks) assert.ok(week.predict.startsWith('Title:'), 'teacher JSON keeps the old line');
});

test('reading and listening questions are one at a time, with a jumpable progress bar', () => {
  const task = read('components/b1b2/WeekInputTask.tsx');
  const pager = read('components/b1b2/PracticeItemPager.tsx');
  assert.match(task, /<PracticeItemPager/);
  assert.match(task, /unit="Question"/);
  // Back and Next live in the task bar; the pager keeps the numbered jumps.
  assert.match(task, /navigation=\{false\}/);
  assert.match(task, /'Back to the previous question'/);
  assert.match(task, /'Next question'/);
  assert.match(task, /initiallyAnswered=\{results\}/, 'the pager resumes from final saved answers');
  assert.match(task, /initialAnswer=\{initiallyAnswered\[question\.id\]\}/, 'each question restores its own answer and feedback');
  assert.match(pager, /role="progressbar"/);
  assert.match(pager, /aria-valuetext=\{`\$\{unit\} \$\{selectedIndex \+ 1\} of \$\{total\}`\}/);
  assert.match(pager, /role="tablist"/);
  assert.match(pager, /aria-label=\{`Go to \$\{unitLower\} \$\{index \+ 1\} of \$\{total\}\$\{mark === undefined \? '' : mark \? ', right' : ', not right'\}`\}/);
  assert.match(pager, /onTabKeyDown/);
  assert.match(pager, /hidden=\{position < 0 \|\| position !== selectedIndex\}/, 'panels stay mounted, so marks and reasons survive a jump');
  assert.match(pager, /unit = 'Item'/, 'grammar/vocabulary keep their Item wording');
  assert.match(pager, /Previous \$\{unitLower\}/);
  assert.match(pager, /Next \$\{unitLower\}/);
  // Each question's Check, mark and saving are unchanged.
  assert.match(task, /\/api\/week\/input\/mark/);
  assert.match(task, /marked\.reason/);
  assert.match(task, /marked\.sourceLine/);
  assert.match(task, /Finish and save/);
});

test('every choice, True/False included, is a full-width answer card with a real radio', () => {
  const task = read('components/b1b2/WeekInputTask.tsx');
  const cards = read('components/b1b2/OptionCards.tsx');
  assert.match(task, /<OptionCards/);
  assert.match(task, /labelledBy=\{`\$\{question\.id\}-question`\}/, 'the question names the group');
  assert.doesNotMatch(task, /type="radio"|grid-cols-2/, 'no second kind of choice');
  assert.match(cards, /type="radio"/);
  assert.match(cards, /min-h-1[1-4]/, 'a 44 px touch target or more');
});

test('the summary appears after the last question and unlocks the server-side gates', () => {
  const task = read('components/b1b2/WeekInputTask.tsx');
  assert.match(task, /inputSummary\(answered, correct, questions\.length\)/);
  assert.match(task, /<p role="status" className="text-body font-semibold">\{inputSummary/);
  assert.match(task, /<EndScreen/);
  assert.match(task, /if \(complete && available && signedIn\) router\.refresh\(\)/);
  assert.match(task, /const complete = questions\.length > 0 && answered === questions\.length/);
  assert.match(read('lib/curriculum/learner-week.ts'), /questionsAnswered = questions\.length > 0 && answered === questions\.length/);
});

test('Check four words is one word at a time, with feedback and a short score', () => {
  const support = read('components/b1b2/ListeningSupport.tsx');
  const reading = read('components/b1b2/ReadingSupport.tsx');
  assert.match(support, /unit="Word"/);
  assert.match(support, /showPrevious=\{false\}/);
  assert.match(support, /nextLabel="Next"/);
  assert.match(support, /<OptionCards/, 'the same answer cards as every other choice');
  assert.match(support, /<PracticeItemPager/);
  assert.match(support, /role="status"/, 'one-line feedback after each answer');
  assert.match(support, /glossCheckScore\(correctCount, items\.length\)/);
  assert.match(reading, /endpoint="\/api\/week\/reading\/gloss"/, 'reading shares the same check');
  assert.equal(readingContent.weeks.every((week) => week.glossCheck.length === 4), true);
});

test('the reading text is on the page on a phone and a sticky left column on a computer', () => {
  const reading = read('components/b1b2/ReadingSupport.tsx');
  const ui = read('lib/curriculum/week-input-ui.mjs');
  // The phone used to get the passage only through a fixed "Show the text"
  // button, which was rendered only while the question column was on screen.
  // A learner arriving at #reading-practice saw "Before you read" and "Words to
  // know" and no text at all, with no control to ask for it. The passage is now
  // an ordinary card in the reading task, so no state, observer or button can
  // stand between a phone and its reading text.
  assert.doesNotMatch(reading, /Show the text|Close the text/);
  assert.doesNotMatch(reading, /useState|IntersectionObserver|matchMedia/);
  assert.doesNotMatch(ui, /readingTextPanelClass|READING_TEXT_BUTTON_CLASS/);
  assert.equal((reading.match(/data-testid="reading-text-panel"/g) ?? []).length, 1, 'one text node, always rendered');
  assert.match(reading, /READING_TEXT_PANEL_CLASS/);
  assert.match(reading, /READING_TEXT_INNER_CLASS/);
  assert.match(reading, /<h3 className="text-lg font-semibold lg:sr-only">Reading text<\/h3>/, 'the passage is named on a phone');
  // Nothing in the phone class string can hide or clip the passage.
  for (const banned of ['hidden', 'fixed', 'absolute', 'inset-', 'max-h-', 'overflow-', 'sr-only', 'display']) {
    assert.equal(READING_TEXT_PANEL_CLASS.includes(banned), false, `panel class must not contain ${banned}`);
  }
  // The computer keeps its two columns, with the text as the sticky one.
  assert.match(reading, /lg:grid lg:grid-cols-2 lg:items-start/);
  assert.match(READING_TEXT_INNER_CLASS, /lg:sticky lg:top-20 lg:max-h-\[calc\(100vh-11rem\)\]/);
  assert.equal(/max-h-|overflow-|fixed|hidden/.test(READING_TEXT_INNER_CLASS.replace(/lg:[^ ]*/g, '')), false, 'the phone card is never clipped');
});

test('the player docks only when it is is above the viewport', () => {
  assert.equal(isListeningPlayerPastViewport({ height: 0, bottom: 0 }), false, 'closed accordion is not scrolled past');
  assert.equal(isListeningPlayerPastViewport({ height: 240, bottom: 800 }), false, 'below viewport');
  assert.equal(isListeningPlayerPastViewport({ height: 240, bottom: 1 }), false, 'still partly visible');
  assert.equal(isListeningPlayerPastViewport({ height: 240, bottom: 0 }), true, 'just past the top');
  assert.equal(isListeningPlayerPastViewport({ height: 240, bottom: -240 }), true, 'above viewport');
  assert.equal(isListeningPlayerPastViewport({ height: 220, bottom: 65 }, 65), true, 'behind the sticky header');
  assert.equal(isListeningPlayerPastViewport({ height: 220, bottom: 200 }, 65), false, 'more than half still below the header');
  assert.equal(isListeningPlayerPastViewport({ height: 220, bottom: 900 }, 65), false, 'below the viewport');
});

test('one listening player, docked on top of the task bar while answering', () => {
  const player = read('components/b1b2/ListeningTrialPlayer.tsx');
  const page = read('src/app/week/[n]/[task]/page.tsx');
  assert.equal((player.match(/<audio\s+ref=/g) ?? []).length, 1, 'one audio element');
  assert.match(player, /IntersectionObserver/, 'docks once it is scrolled past');
  assert.match(player, /docked \? DOCKED_PLAYER_CLASS/);
  assert.match(player, /compact=\{docked\}/, 'back, play and time stay on screen');
  assert.match(player, /height: dockedGap/, 'the page does not jump when it docks');
  // It is a row of the sticky task bar, so it can cover neither a question nor
  // the Back and Next buttons. The sound element stays out of the moving part.
  assert.doesNotMatch(DOCKED_PLAYER_CLASS, /fixed|absolute/);
  assert.match(player, /createPortal\(controls, dock\)/);
  assert.ok(player.indexOf('<audio') > player.indexOf('return (\n    <div ref={sectionRef}>'), 'the audio element is outside the docked controls');
  const task = read('components/b1b2/WeekInputTask.tsx');
  assert.match(page, /trial=\{trialAudio && \{ \.\.\.trialAudio, captionsUrl: null \}\}/);
  assert.match(task, /<ListeningTrialPlayer trial=\{trial\} dock=\{dock\}>[\s\S]*?\{questionStep\}[\s\S]*?\{afterStep\}[\s\S]*?<\/ListeningTrialPlayer>/, 'questions and transcript are inside the player section');
  assert.match(task, /dockRef=\{trial \? setDock : undefined\}/);
});

test('CI runs the new checks', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.match(ci, /tests\/unit\/week-input-layout\.test\.mjs/);
  assert.match(ci, /tests\/unit\/migration-history-docs\.test\.mjs/);
});
