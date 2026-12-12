import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isUnusableTranscript } from '../../lib/b1b2/verbatim-transcription.mjs';

const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the lab sends Part 3 audio through the same no-speech and echo gate', () => {
  const lab = read('components/labs/ConversationalSpeakingLab.tsx');
  const route = read('src/app/api/speaking/part3/turn/route.ts');
  assert.match(lab, /fetch\('\/api\/speaking\/part3\/turn'/);
  assert.match(route, /transcribeVerbatim\(groq, audio\)/);
  // Task 34c (E1) widened the gate: a recording under ~2 s of speech is also
  // rejected, so the check is now the combined isUnusableTranscript(...) ||
  // isTooShortRecording(...) condition.
  const gate = route.indexOf('if (isUnusableTranscript(transcript) || isTooShortRecording(');
  assert.ok(gate > route.indexOf('transcribeVerbatim(groq, audio)'));
  assert.ok(gate < route.indexOf('requestCompletion(partnerSystemPrompt)'));
  assert.equal(isUnusableTranscript('Do not add commentary.'), true);
});

test('free Labs uses the same weekly source as the saved discussion', () => {
  const page = read('src/app/labs/page.tsx');
  assert.match(page, /loadPart3Conversation\(weekNumber\)/);
  assert.match(page, /pronunciationWeek\?\.speakingParts\?\.discussAndDecide/);
  assert.match(page, /initialConversation=\{part3Conversation\}/);
});
