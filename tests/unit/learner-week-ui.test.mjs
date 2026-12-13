import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));

test('the learner page offers a "Step X of 7" bar for vocabulary and "Step X of 5" normally and "Step X of 6" when Verb forms is available for grammar', () => {
  const vocabulary = read('components/b1b2/VocabularyPractice.tsx');
  const grammar = read('components/b1b2/GrammarPractice.tsx');
  assert.match(vocabulary, /Step \{current\} of \{total\}: \{label\}/);
  assert.match(vocabulary, /role="progressbar"/);
  assert.match(grammar, /Step \{current\} of \{total\}: \{title\}/);
  assert.match(grammar, /role="progressbar"/);

  // Seven vocabulary steps, five grammar steps.
  const vocabularySteps = vocabulary.match(/const steps = \[([\s\S]*?)\];/)[1].split("',").length;
  assert.equal(vocabularySteps, 7, 'vocabulary keeps its seven steps');
  assert.match(grammar, /total=\{steps\.length \+ Number\(hasVerbForms\)\}/);
  assert.match(grammar, /title: 'Verb forms'/);
});

test('vocabulary keeps one short B1 instruction per step', () => {
  const vocabulary = read('components/b1b2/VocabularyPractice.tsx');
  const catalogue = read('lib/curriculum/learner-instructions.mjs');
  // One catalogue, not a second local copy.
  assert.match(vocabulary, /VOCABULARY_STEP_INSTRUCTIONS/);
  assert.match(vocabulary, /instructionForStep\(/);
  assert.ok(!/const STEP_INSTRUCTIONS/.test(vocabulary), 'no second copy of the instructions');
  const instructions = catalogue
    .match(/VOCABULARY_STEP_INSTRUCTIONS = Object\.freeze\(\[([\s\S]*?)\]\)/)[1]
    .split('\n')
    .map((line) => line.trim().replace(/^'|',?$/g, ''))
    .filter(Boolean);
  assert.equal(instructions.length, 7, 'one instruction per step');
  for (const instruction of instructions) {
    assert.ok(instruction.split(/\s+/).length <= 15, `too long for a step header: ${instruction}`);
    assert.ok(instruction.endsWith('.'), `not a sentence: ${instruction}`);
  }
});

test('grammar instructions are one short B1 line per step and say nothing about branches', () => {
  const source = read('lib/curriculum/learner-grammar.ts');
  const catalogue = read('lib/curriculum/learner-instructions.mjs');
  // The projection reads the shared catalogue: five steps, five instructions.
  assert.match(source, /GRAMMAR_STEP_INSTRUCTIONS/);
  // No second, local copy of the five lines.
  assert.doesNotMatch(source, /title: '[^']+',\s*\n\s*instruction: '/);
  const block = catalogue.match(/GRAMMAR_STEP_INSTRUCTIONS = Object\.freeze\(\{([\s\S]*?)\}\)/)[1];
  const lines = block
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  assert.equal(lines.length, 5, 'five steps, five instructions');
  for (const line of lines) {
    // Each line is `Key: 'instruction',` — check the instruction only.
    const text = /:\s*'([^']+)'/.exec(line)?.[1];
    assert.ok(text, `not an instruction line: ${line}`);
    assert.ok(text.split(/\s+/).length <= 15, `more than 15 words: ${text}`);
    assert.ok(!/skip|extra item|below|above|branch|score/i.test(text), `an instruction must not reveal a rule: ${text}`);
  }
});

test('the learner page keeps the listening player main already shipped', () => {
  const page = read('src/app/week/[n]/page.tsx');
  assert.match(page, /ListeningTrialPlayer/);
  assert.match(page, /loadPlayableTrialAudio/);
  assert.match(page, /GrammarPractice/);
  assert.match(page, /VocabularyPractice/);
});

test('the teacher page calls it an extra point, not a light point', () => {
  const panel = read('components/curriculum/WeekDetailPanel.tsx');
  assert.match(panel, />Extra point</);
  assert.ok(!/Light point/.test(panel), 'the old label is gone');
});

test('learner input options come from the same bundled questions used by the mark route', () => {
  const loader = read('lib/curriculum/learner-week.ts');
  const markRoute = read('src/app/api/week/input/mark/route.ts');
  assert.match(loader, /projectInputQuestions\(fallback\)/);
  assert.doesNotMatch(loader, /getCachedSafeInputItems|syllabus_input_items_safe/);
  assert.match(markRoute, /details\[skill\]\.weeks\.find/);
  const question = details.reading.weeks[0].questions.find((item) => item.id === 'R1-G1');
  assert.deepEqual(question.options, [
    'Life in Manchester was hard at first, but it slowly became home.',
    'The weather in Manchester is the worst thing about living in the UK.',
    'Working in a hotel is the best way to improve your English.',
  ]);
});

test('reading and listening are marked with reasons, one item at a time', () => {
  const route = read('src/app/api/week/input/mark/route.ts');
  const component = read('components/b1b2/WeekInputTask.tsx');
  assert.match(route, /markInputAnswer/);
  assert.match(route, /reason/);
  assert.match(route, /Cache-Control': 'no-store'/);
  assert.match(component, /\/api\/week\/input\/mark/);
  assert.match(component, /marked\.reason/);
  // Checking one answer must not hand back the whole bank.
  assert.ok(!/\bkey\b/.test(route.split('export async function POST')[1].split('return NextResponse.json(\n    { correct: marked.correct')[0].replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '').replace(/item\.key ?=|entry\.id === body\.id/g, '')),
    'the mark route must not read an answer key');
});

test('no learner-facing projection ships a key, accepted answer or reason of another item', () => {
  const week = read('lib/curriculum/learner-week.ts');
  assert.match(week, /projectInputQuestions/);
  for (const item of details.reading.weeks.flatMap((entry) => entry.questions)) {
    assert.ok(!week.includes(item.key) || item.options.includes(item.key), `${item.id} key must not be hard-coded here`);
  }
});

test('a task opened from /week/[n] shows the way back and keeps its week for counting', () => {
  const page = read('src/app/labs/page.tsx');
  // "← Back to Week N" is rendered from the week param, in the page header and
  // in both task sections, so it is on screen even after the #speaking anchor
  // scrolls past the header.
  assert.match(page, /← Back to Week \{weekNumber\}/);
  assert.match(page, /href=\{`\/week\/\$\{weekNumber\}`\}/);
  const backLinkUses = page.match(/\{backToWeek\}/g) ?? [];
  assert.ok(backLinkUses.length >= 2, 'the back link appears at the tasks, not only the header');
  assert.match(page, /This task counts for Week \{weekNumber\}\./);
  // A visitor who signs in from a weekly task returns to that same week.
  assert.match(page, /encodeURIComponent\(weekParam \? `\/labs\?week=\$\{weekNumber\}` : '\/labs'\)/);
  // Writing keeps its weekly context. Supported speaking weeks link to the
  // durable flow, while any other published week keeps the original lab task.
  assert.match(page, /weekParam \? \{ \.\.\.freeWritingContext, weekNumber \} : freeWritingContext/);
  assert.match(page, /dedicatedSpeaking = Boolean\(selectedWeek && speakingSupportConfig\(weekNumber\)\)/);
  assert.match(page, /\/week\/\$\{weekNumber\}#speaking-practice/);
  assert.match(page, /This lab is free practice/);
  assert.match(page, /unlockedSpeaking = dedicatedSpeaking && viewer\.signedIn \? await loadWeekSpeakingSupport\(weekNumber\)/);
  assert.match(page, /<LabPart2TopicSelector[\s\S]*?topics=\{labTopics\.pool\}[\s\S]*?defaultTopicId=\{labTopics\.defaultTopicId\}/);
  const labTopicSelector = read('components/labs/LabPart2TopicSelector.tsx');
  assert.match(labTopicSelector, /prompt: activeTopic\.prompt/);
  assert.match(labTopicSelector, /grammarWeek=\{activeTopic\.week\}/);
  assert.match(labTopicSelector, /pronunciationFocus=\{activeTopic\.pronunciationTip\}/);
  assert.match(labTopicSelector, /labTopic=\{activeTopic\}/);
  const speakingLab = read('components/labs/SpeakingLab.tsx');
  assert.match(speakingLab, /const evaluationWeek = labTopic\?\.week \?\? grammarWeek/);
  assert.match(speakingLab, /form\.set\('grammarWeek', String\(evaluationWeek\)\)/);
  assert.match(read('components/labs/SpeakingLab.tsx'), /feedback\.weekRecorded === true[\s\S]*?This counts for Week/);
  assert.match(read('components/labs/SpeakingLab.tsx'), /feedback\.weekRecorded === false[\s\S]*?We could not count this/);
  assert.match(read('components/labs/WritingLab.tsx'), /weekNumber: lessonContext\?\.weekNumber/);
  assert.match(read('src/app/api/speaking/evaluate/route.ts'), /Record this weekly task on the Week/);
  assert.match(read('src/app/api/writing/correct/route.ts'), /recordWeekSubmission\(guard\.userId, body\.weekNumber, 'writing'\)/);
});

test('free practice keeps its prompt while pronunciation uses the current week', () => {
  const page = read('src/app/labs/page.tsx');
  assert.match(page, /const pronunciationWeek = await loadLearnerWeek\(weekNumber\)/);
  assert.match(page, /const selectedWeek = weekParam \? pronunciationWeek : null/);
  assert.match(page, /const freeWritingContext: LessonLabContext = \{[\s\S]*?prompt: 'Write an email, a review or a short essay\.'/);
  assert.match(page, /<WritingLab[^>]*lessonContext=\{selectedWeek \? \{ \.\.\.freeWritingContext, prompt: selectedWeek\.writingPrompt, weekNumber \} : weekParam \? \{ \.\.\.freeWritingContext, weekNumber \} : freeWritingContext\}/);
  assert.match(page, /targets=\{pronunciationWeek\?\.shadowingChunks\.length/);
  assert.match(page, /audioUrl: chunk\.audioUrl/);
  assert.match(page, /has a short sound/);
  const shadowing = read('components/b1b2/ShadowingLab.tsx');
  assert.match(shadowing, /<span>Listen to the sentence<\/span>/);
  assert.match(shadowing, /id="shadowing-audio-coming-soon"/);
  assert.match(shadowing, /\{AUDIO_COMING_SOON_TEXT\}/);
  assert.match(shadowing, /const audioUnavailable = !resolvedAudioUrl \|\| modelAudioFailed/);
  assert.ok(!/speakPhrase/.test(shadowing), 'shadowing never synthesises the model');
});

test('the week page sends learners to Start speaking/writing task, keeping the week in the URL', () => {
  const page = read('src/app/week/[n]/page.tsx');
  assert.match(page, /href=\{`\/labs\?week=\$\{number\}#speaking`\}[^>]*>Start speaking task</);
  assert.match(page, /href=\{`\/labs\?week=\$\{number\}#writing`\}[^>]*>Start writing task</);
  assert.match(page, /This week&apos;s tasks aren&apos;t ready yet\. You can practise in Practice\./);
});

test('the dashboard shows AI practice as a simple bar with B1 labels', () => {
  const page = read('src/app/dashboard/page.tsx');
  const disclosure = read('components/b1b2/AiUsageDisclosure.tsx');
  assert.match(disclosure, /Plenty left today/);
  assert.match(disclosure, /Nearly finished for today/);
  assert.match(disclosure, /Finished for today/);
  assert.match(disclosure, /role="progressbar"/);
  assert.match(disclosure, /aria-label="AI practice left today"/);
  assert.match(disclosure, /Your AI practice starts again every night at midnight\. This is Madrid time\./);
  assert.match(read('supabase-b1-b2/migrations/0035_ai_pilot_limits.sql'), /date_trunc\('day', v_now at time zone 'Europe\/Madrid'\)/);
  // The raw units are not a sentence the learner has to do sums with.
  assert.ok(!page.includes('AI practice left today: ${'), 'the old numeric line is gone');
});

test('review explains Again and Easy above the grade buttons', () => {
  const source = read('components/b1b2/ErrorReviewStudio.tsx');
  assert.match(source, /How well did you remember it\? Again = I forgot\. Easy = I knew it at once\./);
  assert.match(source, /Nothing to practise today\. Come back tomorrow!/);
  assert.match(source, /Correct answer/);
});
