import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isUnusableTranscript } from '../../lib/b1b2/verbatim-transcription.mjs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the lab sends Part 3 audio through the same no-speech and echo gate', () => {
  const lab = read('components/labs/ConversationalSpeakingLab.tsx');
  const route = read('src/app/api/speaking/part3/turn/route.ts');
  assert.match(lab, /fetch\('\/api\/speaking\/part3\/turn'/);
  assert.match(route, /transcribeLearnerAudio\(\{ groq, file: audio \}\)/);
  // Task 34c (E1) widened the gate: a recording under ~2 s of speech is also
  // rejected, so the check is now the combined isUnusableTranscript(...) ||
  // isTooShortRecording(...) condition.
  const gate = route.indexOf('if (isUnusableTranscript(transcript) || isTooShortRecording(');
  assert.ok(gate > route.indexOf('transcribeLearnerAudio({ groq, file: audio })'));
  // Task 41: the partner call is now the shared composePart3PartnerReply(...);
  // the gate must still run before it.
  assert.ok(gate < route.indexOf('composePart3PartnerReply('));
  assert.equal(isUnusableTranscript('Do not add commentary.'), true);
});

test('Task 36 keeps the concrete Part 3 pool and saved turns scoped to Labs', () => {
  const page = read('src/app/labs/[tool]/page.tsx');
  const selector = read('components/labs/LabPart3DiscussionSelector.tsx');
  assert.match(page, /loadPart3LabState\(unlockedLabWeeks\)/);
  assert.match(page, /discussAndDecidePool\(unlockedLabWeeks, weekNumber\)/);
  assert.match(page, /conversationsByWeek=\{conversationsByWeek\}/);
  assert.match(page, /turnsUsedByWeek=\{turnsUsedByWeek\}/);
  assert.match(selector, /weekNumber=\{activeDiscussion\.week\}/);
  assert.match(selector, /discussAndDecide=\{activeDiscussion\}/);
});
