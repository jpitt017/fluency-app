import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedSpeakingGroups, evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { buildSpeakingSystemPrompt } from '../../lib/b1b2/feedback-schema.ts';
import { GRAMMAR_CORRECTION_PROMPT, numberCorrectionSentences } from '../../lib/b1b2/grammar-correction-prompt.mjs';

const correction = { original: 'want change', corrected_sentence: 'want to change', error_category: 'word_order', explanation: 'Use to after want: want to change.', severity: 'moderate' };
function verdicts(params) {
  const payload = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { edits: payload.edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) };
}
const longText = `I want change my job. ${'I enjoy learning new skills and I have a clear plan for the future. '.repeat(6)}`;
function fakeGroq({ failExtra = false } = {}) {
  let calls = 0;
  return {
    groq: { chat: { completions: { async create(params) {
      calls++;
      if (params.messages[0].content.includes('independent English correction verifier')) return { choices: [{ message: { content: JSON.stringify(verdicts(params)) } }], usage: {} };
      if (calls > 1 && failExtra) throw Object.assign(new Error('quota'), { status: 429 });
      const json = calls === 1 ? { corrections: [], feedback: 'You explained your plan.' } : { corrections: [correction] };
      return { choices: [{ message: { content: JSON.stringify(json) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } };
    } } } },
    count: () => calls,
  };
}

test('correction-only prompt numbers every sentence without capping errors', () => {
  assert.equal(numberCorrectionSentences('Yes. I will try! Why not?'), 'Sentence 1: Yes.\nSentence 2: I will try!\nSentence 3: Why not?');
  assert.match(GRAMMAR_CORRECTION_PROMPT, /EVERY real/i);
  assert.match(GRAMMAR_CORRECTION_PROMPT, /no limit/i);
  assert.match(GRAMMAR_CORRECTION_PROMPT, /Fix these/i);
  assert.doesNotMatch(GRAMMAR_CORRECTION_PROMPT, /up to \d+ corrections/i);
});

test('speaking prompt does not contain a conflicting three-correction cap', () => {
  const prompt = buildSpeakingSystemPrompt('Your plans', 'British', { weekNumber: 2 });
  assert.doesNotMatch(prompt, /Return at most 3 corrections per text/i);
  assert.match(prompt, /Return EVERY real language error/i);
});

test('long answers merge correction-only proposals through the normal validator', async () => {
  const fake = fakeGroq();
  const result = await evaluateSpeakingTranscript({ groq: fake.groq, supabase: null, transcript: longText, prompt: 'Your plans', targetPhrase: '', weekNumber: 2 });
  // First pass, the long-turn pass, then one verifier call. The candidate-gated
  // week pass does not run because this transcript has no week-2 candidate.
  assert.equal(fake.count(), 3);
  assert.equal(result.proposedCorrections.length, 1);
  assert.ok(result.validated.corrections.some(item => item.original === 'want change'));
  assert.match(result.validated.wordsToBetter.text, /want to change/);
});

test('extra-pass failure retains the first response', async () => {
  const fake = fakeGroq({ failExtra: true });
  const result = await evaluateSpeakingTranscript({ groq: fake.groq, supabase: null, transcript: longText, prompt: 'Your plans', targetPhrase: '', weekNumber: 2 });
  // First pass, then both long-turn models fail. There is no week candidate
  // and no proposal to verify, so the first response is retained after 3 calls.
  assert.equal(fake.count(), 3);
  assert.ok(result.validated);
});

test('a known leftover error gets one focused repair pass before display', async () => {
  let calls = 0;
  const groq = { chat: { completions: { async create(params) {
    calls++;
    if (params.messages[0].content.includes('independent English correction verifier')) return { choices: [{ message: { content: JSON.stringify(verdicts(params)) } }], usage: {} };
    const corrections = calls === 1
      ? [{ original: 'want change', corrected_sentence: 'want to change', error_category: 'word_order', explanation: 'Use to after want.', severity: 'moderate' }]
      : [{ original: 'will applying', corrected_sentence: 'will apply', error_category: 'modal_verb', explanation: 'Use apply, not applying, after will.', severity: 'moderate' }];
    return { choices: [{ message: { content: JSON.stringify({ corrections }) } }], usage: {} };
  } } } };
  const result = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: 'I want change my job. I will applying tomorrow.', prompt: 'Plans', targetPhrase: '' });
  assert.equal(calls, 3);
  assert.match(result.validated.wordsToBetter.text, /will apply/);
  assert.doesNotMatch(result.validated.wordsToBetter.text, /will applying/);
});

test('a failed leftover repair keeps verified edits visible and is not cacheable', async () => {
  let calls = 0;
  const groq = { chat: { completions: { async create(params) {
    calls++;
    if (params.messages[0].content.includes('independent English correction verifier')) return { choices: [{ message: { content: JSON.stringify(verdicts(params)) } }], usage: {} };
    if (calls > 1) throw Object.assign(new Error('quota'), { status: 429 });
    return { choices: [{ message: { content: JSON.stringify({ corrections: [correction] }) } }], usage: {} };
  } } } };
  const result = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: 'I want change my job. I will applying tomorrow.', prompt: 'Plans', targetPhrase: '' });
  assert.equal(calls, 4); // both repair models failed, then verification ran
  assert.match(result.validated.wordsToBetter.text, /want to change/);
  assert.match(result.validated.wordsToBetter.text, /will applying/);
  assert.equal(result.extraPassFailed, true);
  assert.equal(result.extraPassFailureReason, 'leftover_repair_failed');
});

test('short answers do not request a second pass', async () => {
  const fake = fakeGroq();
  await evaluateSpeakingTranscript({ groq: fake.groq, supabase: null, transcript: 'I like reading books at home.', prompt: 'Free time', targetPhrase: '', weekNumber: 2 });
  assert.equal(fake.count(), 1);
});

test('a rejected underlying edit cannot ride inside an accepted merged Better change', async () => {
  let calls = 0;
  const groq = { chat: { completions: { async create(params) {
    calls++;
    if (params.messages[0].content.includes('independent English correction verifier')) {
      const payload = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
      return { choices: [{ message: { content: JSON.stringify({ edits: payload.edits.map(e => ({ id: e.id, original_correct: e.id === 0 ? 'yes' : 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
    }
    return { choices: [{ message: { content: JSON.stringify({ corrections: [correction] }) } }], usage: {} };
  } } } };
  const result = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: 'I want change my job.', prompt: 'Plans', targetPhrase: '' });
  assert.equal(calls, 2);
  assert.equal(result.verification.counts.original_correct, 1);
  assert.equal(result.validated.wordsToBetter, null);
  assert.equal(result.validated.corrections.length, 0);
});


test('a verified group without a selected underlying correction is not shown', () => {
  const group = { original: 'practice five hours', corrected_sentence: 'practice for five hours' };
  assert.deepEqual(approvedSpeakingGroups([group], [], new Set([group]), () => true), []);
  const item = { ...group };
  assert.deepEqual(approvedSpeakingGroups([group], [item], new Set([group, item]), () => true), [group]);
});
