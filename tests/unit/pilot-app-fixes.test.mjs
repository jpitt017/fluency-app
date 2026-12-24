import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLACEMENT_WRITING_PROMPT, isPlacementWritingPrompt } from '../../lib/b1b2/placement-writing.mjs';
import { fetchWithTimeout } from '../../lib/b1b2/text-utils.mjs';
import { planQueue, reviewCountLine } from '../../lib/b1b2/review-queue.mjs';
import { STUDY_PACE_INCLUDES } from '../../lib/curriculum/study-pace.mjs';
import { PROVIDER_FAILURE_MESSAGES } from '../../lib/b1b2/provider-errors.mjs';
import { sanitizeLearnerText } from '../../lib/b1b2/prompt-guard.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('3: the privacy page says what a teacher can really see', () => {
  const page = read('src/app/privacy/page.tsx');
  assert.equal(page.split('Your teacher can read your writing and transcripts, and listen to your recordings.').length, 3, 'in the short version and in the full text');
  assert.match(page, /For your saved words and your extra minutes, they see numbers only\./);
  assert.match(page, /For your saved words and your extra listening and reading, your teacher sees numbers only/);
  assert.doesNotMatch(page, /Teachers see numbers only/);
  // What the page promises is what the teacher tools read.
  const console = read('components/b1b2/TeacherConsoleClient.tsx');
  assert.match(console, /spk\.transcript/);
  assert.match(console, /weekly_recordings/);
  assert.match(read('lib/b1b2/data.ts'), /rpc\('teacher_get_extra_practice'\)/);
});

test('10: "Your text is saved" is shown only while the newest words are saved', () => {
  assert.equal(PROVIDER_FAILURE_MESSAGES.savedText, "Feedback isn't working right now. Your text is saved. Please try again later.");
  assert.match(read('components/labs/WritingLab.tsx'), /feedbackDown && draft\.textSaved \? PROVIDER_FAILURE_MESSAGES\.savedText : error/);
  const hook = read('components/labs/useWorkDraft.ts');
  assert.match(hook, /const textSaved = state === 'saved' && savedText === text;/);
  assert.match(hook, /setState\('saved'\);\s*setSavedText\(nextText\);/, 'only a confirmed save counts');
});

test('11: the word-count tip is in plain words', () => {
  const lab = read('components/labs/WritingLab.tsx');
  assert.equal(lab.split('Write at least {CONTENT_CAP_WORDS} words to get a better mark for Content.').length, 3);
  assert.doesNotMatch(lab, /not capped/);
});

test('13: the plan step has a way to the optional Part 1 warm-up', () => {
  const support = read('components/b1b2/WeekSpeakingSupport.tsx');
  assert.match(support, /setRequestedStep\(\{ key: 'part1' \}\)/);
  assert.match(support, /Part 1 warm-up \(optional\)/);
  assert.match(support, /requestedStep=\{requestedStep\}/);
});

test('14: the placement task says 60-100 words, and the marker still knows it', () => {
  assert.equal(PLACEMENT_WRITING_PROMPT, 'Write 60-100 words. Say why you are learning English and what you find hard to talk about.');
  // The route cleans the prompt before it looks at it.
  assert.equal(isPlacementWritingPrompt(sanitizeLearnerText(PLACEMENT_WRITING_PROMPT, 500).text), true);
  // A page opened before the update still sends the earlier words.
  assert.equal(isPlacementWritingPrompt('Write 3–5 sentences (60–100 words). Say why you are learning English and what you find hard to talk about.'), true);
  for (const other of ['Write 60-100 words. Describe your town.', 'Write an email to a friend.', '', null]) {
    assert.equal(isPlacementWritingPrompt(other), false);
  }
  assert.match(read('src/app/api/writing/correct/route.ts'), /const isPlacementSample = isPlacementWritingPrompt\(prompt\);/);
  assert.doesNotMatch(read('components/b1b2/PlacementQuizClient.tsx'), /3–5 sentences|60–100|Minimum \$/);
});

test('14: the caller can stop a slow request before its time limit', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  try {
    const request = new AbortController();
    const waiting = fetchWithTimeout('/x', { signal: request.signal }, 60_000, 'stopped');
    request.abort();
    await assert.rejects(waiting, /stopped/);
    await assert.rejects(fetchWithTimeout('/x', { signal: AbortSignal.abort() }, 60_000, 'stopped'), /stopped/);
    await assert.rejects(fetchWithTimeout('/x', {}, 5, 'too slow'), /too slow/);
  } finally { globalThis.fetch = realFetch; }
});

test('15: the placement answers are cleared only after the result is saved', () => {
  const quiz = read('components/b1b2/PlacementQuizClient.tsx');
  assert.match(quiz, /if \(saved\) \{\s*clearProgress\(\);/);
  assert.equal(quiz.split('clearProgress()').length, 4, 'the function, Start again, and a saved result');
  assert.match(quiz, /We couldn&apos;t save your result\. Try again\./);
});

test('27: the last step shows the count from the page', () => {
  assert.match(read('components/b1b2/WeekInputTask.tsx'), /<AnsweredCount\.Provider value=\{answered\}>\{after\}/);
  for (const file of ['ListeningSupport', 'ReadingSupport']) assert.match(read(`components/b1b2/${file}.tsx`), /useAnsweredCount\(/);
  // Only a number: the transcript still opens from the answers on the server.
  assert.doesNotMatch(read('components/b1b2/AnsweredCount.tsx'), /transcriptUnlocked/);
});

test('28: one count line for the dashboard and Review', () => {
  assert.equal(reviewCountLine(10, 64), '10 cards today · 64 more waiting');
  assert.equal(reviewCountLine(1, 0), '1 card today');
  assert.equal(reviewCountLine(0, 64), '64 more waiting');
  const cards = Array.from({ length: 74 }, (_, index) => ({ id: `c${index}`, type: 'vocab', due_at: '2026-01-01T00:00:00Z', reps: 0 }));
  const plan = planQueue(cards, {});
  assert.equal(reviewCountLine(plan.shown, plan.remaining), '10 cards today · 64 more waiting', 'the numbers in the report');
});

test('33, 35: what the hours include, and links that a thumb can hit', () => {
  assert.equal(STUDY_PACE_INCLUDES, 'This includes Review, second tries and extra listening.');
  const near = (file, words) => {
    const source = read(file);
    return source.slice(Math.max(0, source.indexOf(words) - 420), source.indexOf(words));
  };
  assert.match(near('components/b1b2/ErrorReviewStudio.tsx', '              Report this card\n'), /min-h-11/);
  assert.match(near('src/app/login/LoginForm.tsx', "'Switch to login'"), /min-h-11/);
  assert.match(near('src/app/dashboard/page.tsx', 'Practise your mistakes →'), /min-h-11/);
});
