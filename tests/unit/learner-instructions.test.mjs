import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  GLOSS_CHECK_INSTRUCTION,
  GRAMMAR_STEP_INSTRUCTIONS,
  INSTRUCTION_MAX_WORDS,
  REWRITE_INSTRUCTION,
  TRANSCRIPT_INSTRUCTION,
  VOCABULARY_STEP_INSTRUCTIONS,
  WORD_LEGEND_INSTRUCTION,
  instructionForStep,
  instructionWordCount,
  isRewritePrompt,
  itemInstruction,
  rememberInstruction,
} from '../../lib/curriculum/learner-instructions.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const catalogue = {
  ...GRAMMAR_STEP_INSTRUCTIONS,
  ...Object.fromEntries(VOCABULARY_STEP_INSTRUCTIONS.map((line, index) => [`vocabulary step ${index + 1}`, line])),
  'word legend': WORD_LEGEND_INSTRUCTION,
  'gloss check': GLOSS_CHECK_INSTRUCTION,
  'transcript': TRANSCRIPT_INSTRUCTION,
  rewrite: REWRITE_INSTRUCTION,
};

test('every learner instruction is B1 and 15 words or fewer', () => {
  assert.equal(INSTRUCTION_MAX_WORDS, 15);
  const jargon = /\b(?:rubric|diagnostic|lexical|collocation|coherence|phonemic|morphology|syntax)\b/i;
  for (const [name, line] of Object.entries(catalogue)) {
    assert.ok(line.trim().length > 0, `${name} is empty`);
    assert.ok(instructionWordCount(line) <= INSTRUCTION_MAX_WORDS, `${name} has ${instructionWordCount(line)} words: ${line}`);
    assert.match(line, /^[A-Z]/, `${name} starts a sentence`);
    assert.match(line, /[.!?]$/, `${name} ends a sentence`);
    assert.doesNotMatch(line, jargon, `${name} uses metalanguage`);
  }
});

test('a rewrite item with brackets has no mistake to find, so it says to rewrite', () => {
  const general = GRAMMAR_STEP_INSTRUCTIONS['Fix it'];
  const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
  const items = details.weeks.flatMap((week) => week.grammar.practice.items);
  const rewrites = items.filter((item) => item.step === 'Rewrite');
  assert.equal(rewrites.length, 12);
  for (const item of rewrites) {
    // W1-R2 is the one with a real mistake: "the film already started".
    assert.equal(itemInstruction(general, item), item.id === 'W1-R2' ? general : REWRITE_INSTRUCTION, item.id);
  }
  for (const item of items.filter((entry) => entry.step === 'Fix')) {
    assert.equal(itemInstruction(general, item), general, item.id);
  }
  assert.equal(itemInstruction(general, undefined), general);
  assert.equal(isRewritePrompt('She ___ here. (work)'), false, 'a gap is not a rewrite');
  assert.match(read('components/b1b2/GrammarPractice.tsx'), /\{itemInstruction\(current\.instruction, currentItem\)\}/);
});

test('the offline page and banner do not promise pages that are not kept', () => {
  for (const file of ['src/app/offline/page.tsx', 'components/b1b2/OfflineBanner.tsx']) {
    assert.doesNotMatch(read(file), /already opened|previously opened|remain available|still here/i, file);
  }
});

test('the dashboard links to the level test until it is done', () => {
  const dashboard = read('src/app/dashboard/page.tsx');
  assert.match(dashboard, /!staff && !data\.telemetry\.placementRecommendation && \([\s\S]{0,600}href="\/onboarding\/placement"/);
});

test('a step shows one instruction, not the general line and the authored line', () => {
  const general = VOCABULARY_STEP_INSTRUCTIONS[2];
  assert.equal(instructionForStep({ generic: general, authored: 'Choose a word for each gap.' }), 'Choose a word for each gap.');
  assert.equal(instructionForStep({ generic: general, authored: '' }), general);
  assert.equal(instructionForStep({ generic: general, authored: '   ' }), general);
  assert.equal(instructionForStep({ generic: general }), general);
  // Whatever it returns is exactly one line.
  for (const value of [general, instructionForStep({ generic: general, authored: 'Use this one.' })]) {
    assert.ok(!value.includes('\n'));
  }

  // The vocabulary page asks the shared helper instead of printing both.
  const vocabulary = read('components/b1b2/VocabularyPractice.tsx');
  assert.match(vocabulary, /instructionForStep\(/);
  assert.doesNotMatch(vocabulary, /\{exercises\.match\.instruction\}/);
  assert.doesNotMatch(vocabulary, /\{exercises\.text\.instruction\}/);
  assert.doesNotMatch(vocabulary, /const STEP_INSTRUCTIONS = \[/);

  // The grammar page takes its instruction from the same catalogue.
  const grammar = read('lib/curriculum/learner-grammar.ts');
  assert.match(grammar, /GRAMMAR_STEP_INSTRUCTIONS/);
  assert.doesNotMatch(grammar, /const INSTRUCTIONS: Record<LearnerGrammarStep\['title'\], string> = \{/);
});

test('reading and listening describe the highlight colours the same way, once', () => {
  for (const file of ['components/b1b2/ReadingSupport.tsx', 'components/b1b2/ListeningSupport.tsx']) {
    const source = read(file);
    assert.match(source, /WORD_LEGEND_INSTRUCTION/, `${file} does not use the shared legend`);
    assert.doesNotMatch(source, /Amber words open a meaning/, `${file} still has the long legend`);
    assert.doesNotMatch(source, /Tap an amber word to see its meaning/, `${file} still has the long legend`);
  }
  const listening = read('components/b1b2/ListeningSupport.tsx');
  assert.match(listening, /TRANSCRIPT_INSTRUCTION/);
  assert.doesNotMatch(listening, /Read the transcript to check words you didn/, 'the 30-word transcript note is gone');
  assert.doesNotMatch(listening, /Finished the questions\? Read the transcript/, 'the 30-word transcript note is gone');
  // The gloss check is explained once: the caller's line, not the component default too.
  assert.match(read('components/b1b2/ReadingSupport.tsx'), /description=""/);
});

test('the long instruction copy this pass shortened stays shortened', () => {
  const removed = [
    ['components/b1b2/WeekSpeakingSupport.tsx', /has not been counted for this week/],
    ['components/b1b2/WeekSpeakingSupport.tsx', /Choose up to two structures/],
    ['components/labs/WritingLab.tsx', /Your second draft is the same as your first/],
    ['components/b1b2/ShadowingLab.tsx', /Then record yourself and compare/],
    ['components/b1b2/ParticipleLabs.tsx', /Mistakes you make come back in your Review/],
  ];
  for (const [file, pattern] of removed) {
    assert.doesNotMatch(read(file), pattern, `${file} still has the long instruction`);
  }
  assert.match(read('components/labs/WritingLab.tsx'), /Draft 2 is the same as Draft 1\. Change one thing, then check again\./);
  // The placement writing prompt is the task itself, not an instruction: both
  // halves stay, and the marker receives the same words the learner reads.
  const placement = read('components/b1b2/PlacementQuizClient.tsx');
  assert.equal(placement.split('{PLACEMENT_WRITING_PROMPT}').length, 2);
  assert.match(placement, /prompt: PLACEMENT_WRITING_PROMPT/);
});

test('the Use it line defers to the task instead of promising its own sentence count', () => {
  // Each task states its own count (two, two-to-three, or three) and the check
  // enforces exactly that range. A general line showing a different range made
  // a learner who followed it get refused.
  const line = GRAMMAR_STEP_INSTRUCTIONS['Use it'];
  assert.equal(line, 'Write the number of sentences the task asks for.');
  assert.doesNotMatch(line, /\d/, 'the general line does not restate a count');
  assert.ok(instructionWordCount(line) <= INSTRUCTION_MAX_WORDS);
});

test('the Remember line is built from the items of each week, for all 32 weeks', () => {
  const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
  assert.deepEqual(details.weeks.map((week) => rememberInstruction(week.number, week.grammar.practice.items.map((item) => item.step))), [
    'Try two more items from this week.',
    'Try two items from Week 1.',
    'Try one item from Week 2 and one from Week 1.',
    'Try one item from Week 3 and one from Week 2.',
  ]);
  for (let week = 1; week <= 32; week += 1) {
    const labels = week === 1 ? ['Review (this week)', 'Extra'] : ['Review (this week)', `Review (Week ${week - 1})`, 'Extra'];
    const line = rememberInstruction(week, labels);
    assert.ok(instructionWordCount(line) <= INSTRUCTION_MAX_WORDS, line);
    assert.match(line, week === 1 ? /^Try one more item from this week\.$/ : new RegExp(`from this week and one from Week ${week - 1}\\.$`));
  }
});
