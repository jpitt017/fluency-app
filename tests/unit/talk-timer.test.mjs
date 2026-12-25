import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { recordedSeconds, TALK_TARGET, talkLengthHint } from '../../lib/b1b2/talk-length.mjs';

test('the weekly talk timer shows whole seconds and the target', () => {
  assert.equal(TALK_TARGET, 'Target: 60–90 seconds');
  assert.deepEqual([0, 999, 1000, 61_900].map((ms) => recordedSeconds(ms).label), ['0 seconds', '0 seconds', '1 second', '61 seconds']);
  assert.equal(recordedSeconds(-5).seconds, 0);
  assert.deepEqual([0, 59, 60, 90, 91].map(talkLengthHint), ['', '', 'You can stop when you are ready.', 'You can stop when you are ready.', 'Finish your talk now.']);
});

test('every button that records the weekly talk has the timer, and other recordings do not', () => {
  const week = readFileSync('components/b1b2/WeekSpeakingSupport.tsx', 'utf8');
  const buttons = week.match(/<RecordButton[\s\S]*?\/>/g);
  assert.equal(buttons.length, 4);
  for (const button of buttons) assert.match(button, /\n\s+talk\n/, button);
  const details = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(details, /\{talk && recording && <TalkTimer \/>\}/);
  for (const button of details.match(/<RecordButton[\s\S]*?\/>/g)) assert.doesNotMatch(button, /\btalk\b/);
  // Labs has the same talk for all 32 weeks; Part 1 and Part 4 have other lengths.
  assert.match(readFileSync('components/labs/SpeakingLab.tsx', 'utf8'), /\{isRecording && showPlanCard && <TalkTimer \/>\}/);
});
