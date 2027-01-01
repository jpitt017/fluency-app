/**
 * "Saved speaking this week" on /week/N/speaking shows the saved feedback, with
 * the same component and the same rules as My work.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { hasSavedSpeakingFeedback, speakingWorkCards } from '../../lib/curriculum/portfolio-speaking.mjs';
import { weekSavedSpeakingItems } from '../../lib/curriculum/week-saved-speaking.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const { createElement } = createRequire(import.meta.url)('react');
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
const read = (file) => readFileSync(file, 'utf8');

const FULL = {
  summary: 'You gave a clear reason.',
  tryTwoFixes: [{ before: 'I go yesterday', after: 'I went yesterday', reason: 'Use the past simple.' }],
  wordsToBetter: { text: 'I went to the market yesterday.' },
  pronunciation: { hardWords: [{ word: 'market', sentence: 'I go to the market.' }] },
  targetChecklist: [{ form: 'used to', used: false }],
  grammarTip: 'Try one sentence with used to.',
};
const at = (minute, day = 18) => `2026-12-${day}T10:${String(minute).padStart(2, '0')}:00Z`;
const attempt = (partType, feedback, createdAt, extra = {}) => ({
  recordingUrl: `/api/checkpoints/recording/${partType}-${createdAt}`, targetKey: `attempt:${partType}-${createdAt}`, weekNumber: 1, source: 'labs', kind: 'attempt',
  takeKind: null, transcript: 'I go to the market.', feedback: feedback && { ...feedback, partType }, createdAt, ...extra,
});
const turn = (turnIndex, createdAt, extra = {}) => ({
  recordingUrl: `/api/speaking/part3/recording/${turnIndex}`, targetKey: `part3:${turnIndex}`, weekNumber: 1, source: 'labs', kind: 'part3',
  takeKind: null, transcript: `Turn ${turnIndex}.`, reply: 'OK.', turnIndex, feedback: null, createdAt, ...extra,
});
const withFeedback = (items) => items.filter((item) => item.feedback);

async function html(items) {
  const { default: WeekSavedSpeaking } = await loadAppModule('components/b1b2/WeekSavedSpeaking.tsx');
  return renderToStaticMarkup(createElement(WeekSavedSpeaking, { items }));
}

test('Part 1 and Part 4 answers have a closed fold with the four parts of My work', async () => {
  const items = weekSavedSpeakingItems([attempt('questions_about_you', FULL, at(1)), attempt('follow_up', FULL, at(2))]);
  assert.deepEqual(items.map((item) => [item.label, Boolean(item.feedback)]), [['Part 4 answer', true], ['Part 1 answer', true]]);
  const page = await html(items);
  assert.equal(page.match(/<details/g).length, 2);
  assert.doesNotMatch(page, /<details[^>]*\sopen/, 'closed at first');
  assert.match(page, /<summary[^>]*min-h-11[^>]*>See feedback/);
  for (const part of ['Fix these', 'Better', 'Sounds', 'This week&#x27;s grammar']) assert.equal(page.split(`aria-label="${part}"`).length, 3, part);
  for (const words of ['I went yesterday', 'Use the past simple.', 'I went to the market yesterday.', 'Not yet used: used to', 'Try one sentence with used to.']) assert.ok(page.includes(words), words);
});

test('no saved feedback, no fold', async () => {
  const items = weekSavedSpeakingItems([
    attempt('questions_about_you', null, at(1)), attempt('follow_up', {}, at(2)), attempt('follow_up', { tryTwoFixes: [], improvedResponse: ' ', wordsToBetter: null }, at(3)), turn(1, at(4)),
  ]);
  assert.equal(items.length, 4, 'the answers are still listed');
  assert.deepEqual(withFeedback(items), []);
  const page = await html(items);
  assert.doesNotMatch(page, /<details|See feedback/);
  assert.equal(await html([]), '');
});

test('Part 3 feedback is there once per discussion, never on a turn', () => {
  const recordings = [turn(1, at(1)), turn(2, at(2)), attempt('discuss_and_decide', { summary: 'First check.' }, at(3)), turn(3, at(4)), attempt('discuss_and_decide', FULL, at(5))];
  const items = weekSavedSpeakingItems(recordings);
  assert.equal(items.length, 5);
  const shown = withFeedback(items);
  assert.deepEqual(shown.map((item) => [item.label, item.createdAt]), [['Part 3 discussion', at(5)]], 'the newest check, as in My work');
  assert.equal(shown[0].turns.length, 3);

  // A discussion repeated over a year later is a new one, with its own feedback.
  const later = [turn(4, '2028-01-10T10:00:00Z'), attempt('discuss_and_decide', { ...FULL, summary: 'Later.' }, '2028-01-10T10:05:00Z')];
  assert.deepEqual(withFeedback(weekSavedSpeakingItems([...recordings, ...later])).map((item) => item.createdAt), ['2028-01-10T10:05:00Z', at(5)]);
});

test('the week page shows exactly the feedback that My work shows', () => {
  const recordings = [
    attempt('questions_about_you', FULL, at(1)), turn(1, at(2)), attempt('discuss_and_decide', { summary: 'Old.' }, at(3)), attempt('discuss_and_decide', FULL, at(4)),
    attempt('follow_up', { summary: 'Only a summary.' }, at(5)), attempt('follow_up', null, at(6)),
  ];
  const cards = speakingWorkCards(recordings).filter((card) => hasSavedSpeakingFeedback(card.feedback, card.turns));
  assert.deepEqual(withFeedback(weekSavedSpeakingItems(recordings)).map((item) => item.feedback), cards.map((card) => card.feedback));
});

test('a full Part 3 does not push out the feedback of an older answer', () => {
  const recordings = [attempt('questions_about_you', FULL, at(0)), ...Array.from({ length: 12 }, (_, index) => turn(index + 1, at(index + 1))), attempt('discuss_and_decide', FULL, at(20))];
  const items = weekSavedSpeakingItems(recordings);
  assert.deepEqual(withFeedback(items).map((item) => item.label), ['Part 3 discussion', 'Part 1 answer']);
  assert.equal(items.length, 11, 'the newest ten, and the older answer with feedback');
  assert.match(read('src/app/week/[n]/[task]/page.tsx'), /loadRecordings\(client, user\.id, \{ weekNumber: week, limit: 100 \}\)/);
});

test('a recording deleted after 12 months keeps its feedback, and says that the audio is gone', async () => {
  const [item] = weekSavedSpeakingItems([attempt('follow_up', FULL, at(1), { deleted: true })]);
  assert.equal(item.deleted, true);
  const page = await html([item]);
  assert.match(page, /data-testid="recording-deleted"/);
  assert.doesNotMatch(page, /<audio/);
  assert.match(page, /See feedback/);
});

test('every week from 1 to 32 works the same way', () => {
  for (let week = 1; week <= 32; week += 1) {
    const items = weekSavedSpeakingItems([
      attempt('questions_about_you', FULL, at(1), { weekNumber: week }), turn(1, at(2), { weekNumber: week }),
      attempt('discuss_and_decide', FULL, at(3), { weekNumber: week }), attempt('follow_up', FULL, at(4), { weekNumber: week }),
    ]);
    assert.deepEqual(items.map((item) => [item.label, Boolean(item.feedback)]),
      [['Part 4 answer', true], ['Part 3 discussion', true], ['Part 3 turn', false], ['Part 1 answer', true]], `Week ${week}`);
  }
});

test('only the four parts reach the page: no model answer, score or private key', async () => {
  const secret = { modelAnswer: 'LOCKED MODEL', model: 'LOCKED MODEL', examplePromptMessage: 'LOCKED PROMPT', ttsAudioPath: 'PRIVATE KEY', areas: { grammar_and_vocabulary: { score: 2, strength: 'PRIVATE SCORE' } } };
  const page = await html(weekSavedSpeakingItems([attempt('follow_up', { ...FULL, ...secret }, at(1))]));
  assert.doesNotMatch(page, /LOCKED|PRIVATE/);
  // The list is made on the server, so the saved row itself is never sent to the browser.
  assert.doesNotMatch(read('components/b1b2/WeekSavedSpeaking.tsx') + read('components/b1b2/SavedSpeakingFeedback.tsx'), /'use client'|fetch\(/);
});

test('My work and the week page use one component, and My work looks the same', async () => {
  const portfolio = read('src/app/portfolio/page.tsx');
  assert.match(portfolio, /<SavedSpeakingFeedback feedback=\{item\.feedback\} turns=\{item\.turns\} \/>/);
  assert.doesNotMatch(portfolio, /function SavedSpeakingFeedback|aria-label="Fix these"/);
  assert.match(read('components/b1b2/WeekSavedSpeaking.tsx'), /<SavedSpeakingFeedback /);
  const { default: SavedSpeakingFeedback } = await loadAppModule('components/b1b2/SavedSpeakingFeedback.tsx');
  const show = (props) => renderToStaticMarkup(createElement(SavedSpeakingFeedback, { turns: [], ...props }));
  const work = show({ feedback: FULL });
  assert.equal(work.match(/<h3 /g).length, 4, 'My work keeps its h3 headings');
  assert.equal(show({ feedback: FULL, heading: 'h4' }), work.replaceAll('h3', 'h4'), 'only the heading level is different');
  assert.equal(show({ feedback: { summary: 'Only a summary.' } }), '<p class="text-sm leading-6 text-stone-700">Only a summary.</p>');
  assert.equal(show({ feedback: null }), '');
});
