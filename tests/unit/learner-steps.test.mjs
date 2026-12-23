import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SPEAKING_STEP_LABELS,
  SPEAKING_STEP_ORDER,
  SPEAKING_STEP_SUMMARIES,
  WRITING_STEP_LABELS,
  WRITING_STEP_ORDER,
  WRITING_STEP_SUMMARIES,
  completedStepTransition,
  firstUnfinishedStep,
  neighbouringStep,
  nextStepLabel,
  stepProgressPercent,
  stepProgressText,
} from '../../lib/curriculum/learner-steps.mjs';

/**
 * Task 27: the speaking and writing tasks, one step at a time on a phone.
 *
 * The step order is the same for every week (the steps are built from the
 * authored parts, not authored per week), so one list pins all 32 weeks.
 */

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('speaking and writing keep the step order the task names', () => {
  assert.deepEqual([...SPEAKING_STEP_ORDER], [
    'part1',
    'plan',
    'try1',
    'feedback',
    'try2',
    'part3',
    'model',
  ]);
  assert.deepEqual([...WRITING_STEP_ORDER], [
    'plan',
    'draft1',
    'feedback',
    'compare',
    'selfCheck',
    'draft2',
  ]);
  for (const order of [SPEAKING_STEP_ORDER, WRITING_STEP_ORDER]) {
    assert.equal(new Set(order).size, order.length, 'no step appears twice');
  }
  for (const key of SPEAKING_STEP_ORDER) {
    assert.ok(SPEAKING_STEP_LABELS[key], `${key} needs a label`);
    assert.ok(SPEAKING_STEP_SUMMARIES[key], `${key} needs a one-line summary`);
  }
  for (const key of WRITING_STEP_ORDER) {
    assert.ok(WRITING_STEP_LABELS[key], `${key} needs a label`);
    assert.ok(WRITING_STEP_SUMMARIES[key], `${key} needs a one-line summary`);
  }
  // "Next: Record try 2 →" is the next action right after the feedback.
  assert.equal(nextStepLabel(SPEAKING_STEP_LABELS.try2), 'Next: Record try 2 →');
  assert.equal(nextStepLabel(WRITING_STEP_LABELS.draft2), 'Next: Draft 2 →');
});

test('a reload lands on the first unfinished step and never on an optional one', () => {
  const steps = [
    { key: 'plan', done: true },
    { key: 'part1', done: false, optional: true },
    { key: 'try1', done: false },
    { key: 'feedback', done: false },
  ];
  assert.equal(firstUnfinishedStep(steps), 'try1');
  assert.equal(firstUnfinishedStep([{ key: 'plan', done: false }, { key: 'part1', done: false, optional: true }]), 'plan');
  // Everything finished: the last step stays open rather than an empty flow.
  assert.equal(firstUnfinishedStep(steps.map((step) => ({ ...step, done: true }))), 'feedback');
  assert.equal(firstUnfinishedStep([]), null);
});

test('a saved step is remembered before auto-advancing and restores at its new feedback step', () => {
  const before = [
    { key: 'plan', done: true },
    { key: 'draft1', done: false },
  ];
  const after = [
    { key: 'plan', done: true },
    { key: 'draft1', done: true },
    { key: 'feedback', done: false },
  ];

  const transition = completedStepTransition(after, 'draft1', before[1].done, ['plan']);
  assert.deepEqual(transition, { seen: ['plan', 'draft1'], nextKey: 'feedback' });
  assert.equal(
    firstUnfinishedStep(after.map((step) => ({ ...step, done: step.done || transition.seen.includes(step.key) }))),
    'feedback',
  );
  assert.equal(completedStepTransition(after, 'draft1', true, transition.seen), null, 'initially-complete steps do not cause another jump');
  assert.equal(completedStepTransition(before, 'draft1', false, ['plan']), null, 'an unfinished step is not added to history');
});

test('back and next stay inside the list, and the bar never overfills', () => {
  const steps = [{ key: 'a', done: false }, { key: 'b', done: false }, { key: 'c', done: false }];
  assert.equal(neighbouringStep(steps, 'b', 1).key, 'c');
  assert.equal(neighbouringStep(steps, 'b', -1).key, 'a');
  assert.equal(neighbouringStep(steps, 'c', 1), null);
  assert.equal(neighbouringStep(steps, 'a', -1), null);
  assert.equal(neighbouringStep(steps, 'missing', 1), null);
  assert.equal(stepProgressText(2, 7), 'Step 2 of 7');
  assert.equal(stepProgressPercent(2, 8), 25);
  assert.equal(stepProgressPercent(9, 8), 100);
  assert.equal(stepProgressPercent(0, 0), 0);
});

test('the phone flow is one step at a time, collapses finished steps and keeps a desktop stacked', () => {
  const flow = read('components/b1b2/PhoneStepFlow.tsx');
  // The chrome is phone only; a step body is only hidden below 640 px.
  assert.match(flow, /sm:hidden/);
  assert.match(flow, /isOpen \? 'mt-2' : 'mt-2 hidden sm:block'/);
  assert.match(flow, /\$\{ahead \? 'hidden sm:block' : ''\}/);
  // "Step 2 of 7" plus a progress bar, as grammar and vocabulary show it.
  assert.match(flow, /stepProgressText\(currentCountedIndex \+ 1, total\)/);
  assert.match(flow, /Optional warm-up — this does not count for your week/);
  assert.match(flow, /countedSteps = steps\.filter\(\(step\) => !step\.optional\)/);
  assert.match(flow, /role="progressbar"/);
  assert.match(flow, /aria-valuenow=\{currentCountedIndex \+ 1\}/);
  // Back / Next directly under the step, with the next step's own name.
  assert.match(flow, /← Back/);
  assert.match(flow, /nextStepLabel\(following\.label\)/);
  // A finished step is one line with a tick and its summary, tappable again.
  assert.match(flow, /finished \? '✓' : index \+ 1/);
  assert.match(flow, /finished && !isOpen \? step\.summary : null/);
  assert.match(flow, /onClick=\{\(\) => goTo\(step\.key\)\}/);
  // The phone flow accounts for the two-row sticky header on narrow screens.
  assert.match(flow, /scroll-mt-28.*sm:scroll-mt-20/);
  // Saved work can advance the flow without a Next tap. It is recorded before
  // navigation, and the pure transition rule is tested above.
  assert.match(flow, /completedStepTransition\(/);
  assert.match(flow, /writeSeen\(storageKey, transition\.seen\)/);
  assert.match(flow, /previousDoneRef\.current = new Map/);
  const completionEffect = flow.slice(flow.indexOf('// A saved check'), flow.indexOf('  const open = steps'));
  assert.match(completionEffect, /open === completedKey/);
  assert.doesNotMatch(completionEffect, /cancelAnimationFrame/, 'a later refresh must not cancel an already-earned advance');
  // No fixed bar: the phone-only duplicate bar was removed in task 16b.
  assert.doesNotMatch(flow, /fixed inset-x-0 bottom-0/);
  assert.doesNotMatch(flow, /aria-label="Speaking recording controls"/);
});

test('the speaking steps carry every part of the task exactly once', () => {
  const component = read('components/b1b2/WeekSpeakingSupport.tsx');
  for (const key of SPEAKING_STEP_ORDER) {
    assert.match(
      component,
      new RegExp(`key: '${key}'`) ,
      `the speaking flow has a ${key} step`,
    );
  }
  assert.match(component, /<PhoneStepFlow[\s\S]*?flow=\{`week-\$\{week\}-speaking`\}/);
  // Part 1 is reachable but optional; the retry is optional; both still show.
  assert.match(component, /key: 'part1',[\s\S]{0,200}optional: true/);
  assert.match(component, /key: 'try2',[\s\S]{0,300}optional: true/);
  // The recordings stay with the recording step, where "listen to yourself"
  // happens, and the feedback is the step straight after it.
  assert.match(component, /<WeekSpeakingRecordings recordings=\{props\.recordings\} \/>[\s\S]*?key: 'feedback'/);
  // The labelled retry control is still the same button on every screen.
  // The try 2 step shows one labelled button ("Record try 2"); the try 1
  // recording is replayable above it.
  assert.ok(component.match(/<RecordButton/g), 'record buttons are present');
  assert.ok(component.match(/label=\{`Record try \$\{/), 'retry buttons carry a try-numbered label');
  assert.match(component, /label="Record try 1"/, 'the first recording step has its try-numbered button');
  assert.match(component, /label=\{`Record try \$\{nextTryNumber\}`\}/, 'the retry button uses the learner’s saved try count');
  assert.doesNotMatch(component, /className="hidden sm:block"/);
});

test('the writing steps keep two drafts, and the box lives in the step that applies', () => {
  const lab = read('components/labs/WritingLab.tsx');
  for (const key of WRITING_STEP_ORDER) {
    assert.match(lab, new RegExp(`key: '${key}'`), `the writing flow has a ${key} step`);
  }
  assert.match(lab, /<PhoneStepFlow/);
  assert.match(lab, /flow=\{`week-\$\{weekNum\}-writing`\}/);
  // The week task is stepped; the free Lab keeps its single column.
  const page = read('src/app/week/[n]/[task]/page.tsx');
  assert.match(page, /<WritingLab\n\s+key=\{[^\n]+\n\s+stepped\n/);
  assert.doesNotMatch(read('src/app/labs/page.tsx'), /\sstepped\b/);
  // Two drafts: the second only appears after Improve it, and only one writing
  // box is rendered at a time.
  assert.match(lab, /if \(editable && improving\) \{\n    writingSteps\.push\(\{\n      key: 'draft2'/);
  assert.equal((lab.match(/data-testid="writing-box"/g) ?? []).length, 2);
  assert.match(lab, /content: improving \? draftOneSavedBlock : draftOneBlock/);
});

test('the writing boxes are big enough to type in on a phone', () => {
  const lab = read('components/labs/WritingLab.tsx');
  const autoGrow = read('components/b1b2/useAutoGrow.ts');
  // At least eight lines on the Draft steps, growing as the learner writes.
  assert.match(lab, /useAutoGrowTextarea\(textareaRef, text, \{ minRows: 8 \}\)/);
  assert.match(autoGrow, /minRows = 8/);
  assert.match(autoGrow, /Math\.ceil\(wanted \/ lineBox\) \* lineBox/, 'the measured line count must be converted back to pixels');
  assert.match(autoGrow, /element\.style\.height = 'auto'/);
  // 16 px text on a phone: an iPhone zooms the page for anything smaller.
  assert.match(autoGrow, /text-base/);
  assert.match(autoGrow, /sm:text-sm/);
  assert.match(autoGrow, /w-full/);
  // The word count and the Check / Save button stay directly below the box.
  const box = lab.indexOf('data-testid="writing-box"');
  const wordCount = lab.indexOf('{wordCount} {wordCount === 1 ?');
  const check = lab.indexOf("stage === 'revise' ? 'Check and save Draft 2' : 'Check and save Draft 1'");
  assert.ok(box > 0 && wordCount > box, 'the word count follows the writing box');
  assert.ok(check > wordCount, 'the Check button follows the word count');
  // "Use it" asks for 2–3 sentences: four lines on a phone.
  const personal = read('components/b1b2/PersonalSentenceBox.tsx');
  assert.match(personal, /minRows: kind === 'grammar-use-it' \? SENTENCE_TEXTAREA_PHONE_ROWS : 3/);
  assert.match(autoGrow, /SENTENCE_TEXTAREA_PHONE_ROWS = 4/);
  assert.match(read('components/b1b2/SentenceBox.tsx'), /minRows: Math\.max\(rows, 3\)/);
});

test('the grammar phone test selects the textbox only from the open practice step', () => {
  const grammar = read('components/b1b2/GrammarPractice.tsx');
  const phoneTest = read('tests/e2e/week-steps-phone.spec.mjs');
  assert.match(grammar, /data-practice-step=\{step\.title\}/);
  assert.match(grammar, /data-practice-step-open=\{open \? 'true' : 'false'\}/);
  assert.match(grammar, /const open = !showVerbForms && stepIndex === index;/);
  assert.match(phoneTest, /grammar\.locator\('\[data-practice-step="Use it"\]\[data-practice-step-open="true"\]'\)/);
  assert.doesNotMatch(phoneTest, /grammar\.locator\('textarea'\)\.first\(\)/);
});

test('the signed-out header shows "Placement check" on a phone', () => {
  const header = read('components/b1b2/AppHeader.tsx');
  const links = [...header.matchAll(/className="([^"]*)"\s+href="\/onboarding\/placement"|href="\/onboarding\/placement"\s+className="([^"]*)"/g)]
    .map((match) => match[1] ?? match[2]);
  assert.equal(links.length, 2, 'the login page and the signed-out header both link to placement');
  for (const className of links) {
    assert.doesNotMatch(className, /\bhidden\b/, 'no phone-hidden class on a placement link');
  }
  // The signed-out header link is a real 44 px target at every width, like the
  // other header actions; it used to be `hidden` below 640 px.
  assert.ok(links.some((className) => className.includes('inline-flex') && className.includes('min-h-11')));
  // Keep the signed-out actions on one phone row. The wordmark yields to the
  // placement/sign-in actions below sm so the sticky header never doubles in
  // height and covers the section it just scrolled to.
  assert.match(header, /className="hidden items-center gap-2 sm:flex"/);
});
