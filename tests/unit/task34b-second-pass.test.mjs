import test from 'node:test';
import assert from 'node:assert/strict';
import { approvedSpeakingGroups, evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { buildSpeakingSystemPrompt } from '../../lib/b1b2/feedback-schema.ts';
import { GRAMMAR_CORRECTION_PROMPT, numberCorrectionSentences } from '../../lib/b1b2/grammar-correction-prompt.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';

const correction = { original: 'want change', corrected_sentence: 'want to change', error_category: 'word_order', explanation: 'Use to after want: want to change.', severity: 'moderate' };
function verdicts(params) {
  const payload = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { edits: payload.edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) };
}
// The marking has real marks, so nothing is asked twice.
const areas = { grammar_and_vocabulary: { score: 3 }, discourse_management: { score: 3 } };
const longText = `I want change my job. ${'I enjoy learning new skills and I have a clear plan for the future. '.repeat(6)}`;
function fakeGroq({ failExtra = false } = {}) {
  let calls = 0;
  return {
    groq: { chat: { completions: { async create(params) {
      calls++;
      if (params.messages[0].content.includes('independent English correction verifier')) return { choices: [{ message: { content: JSON.stringify(verdicts(params)) } }], usage: {} };
      if (calls > 1 && failExtra) throw Object.assign(new Error('quota'), { status: 429 });
      const json = calls === 1 ? { areas, corrections: [], feedback: 'You explained your plan.' } : { corrections: [correction] };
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
      : [{ original: 'intend to studying', corrected_sentence: 'intend to study', error_category: 'tense', explanation: 'Use the base verb after intend to.', severity: 'moderate' }];
    return { choices: [{ message: { content: JSON.stringify({ areas, corrections }) } }], usage: {} };
  } } } };
  // Task 42: "will applying" is now a shared rule-backed repair, so the
  // leftover that needs the repair pass is "intend to studying".
  const result = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: 'I want change my job. I intend to studying tomorrow.', prompt: 'Plans', targetPhrase: '' });
  assert.equal(calls, 3);
  assert.match(result.validated.wordsToBetter.text, /intend to study\b/);
  assert.doesNotMatch(result.validated.wordsToBetter.text, /intend to studying/);
});

test('a failed leftover repair keeps verified edits visible and is not cacheable', async () => {
  let calls = 0;
  const groq = { chat: { completions: { async create(params) {
    calls++;
    if (params.messages[0].content.includes('independent English correction verifier')) return { choices: [{ message: { content: JSON.stringify(verdicts(params)) } }], usage: {} };
    if (calls > 1) throw Object.assign(new Error('quota'), { status: 429 });
    return { choices: [{ message: { content: JSON.stringify({ areas, corrections: [correction] }) } }], usage: {} };
  } } } };
  const result = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: 'I want change my job. I intend to studying tomorrow.', prompt: 'Plans', targetPhrase: '' });
  assert.equal(calls, 4); // both repair models failed, then verification ran
  assert.match(result.validated.wordsToBetter.text, /want to change/);
  assert.match(result.validated.wordsToBetter.text, /intend to studying/);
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
    return { choices: [{ message: { content: JSON.stringify({ areas, corrections: [correction] }) } }], usage: {} };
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

const belongsToGroup = (item, group) =>
  group.original.toLowerCase().includes(item.original.toLowerCase())
  && group.corrected_sentence.toLowerCase().includes(item.corrected_sentence.toLowerCase());
const reproducesGroup = (item, group) => {
  const result = applyAllCorrections(group.original, [item]);
  const compact = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  return Boolean(result.text) && compact(result.text) === compact(group.corrected_sentence);
};

test('Task 40B: duplicate one-hunk proposals do not veto six independently verified Better fixes', () => {
  const cases = [
    {
      fixture: 'F2 / can to book',
      group: { original: 'can to book', corrected_sentence: 'can book' },
      full: { original: 'can to book', corrected_sentence: 'can book' },
      alias: { original: 'can to', corrected_sentence: 'can' },
      accepted: ['group', 'full'],
    },
    {
      fixture: 'F3 / cities in Europe is',
      group: { original: 'many famous cities in Europe is very crowded in summer', corrected_sentence: 'many famous cities in Europe are very crowded in summer' },
      full: { original: 'many famous cities in Europe is very crowded in summer', corrected_sentence: 'many famous cities in Europe are very crowded in summer' },
      alias: { original: 'is', corrected_sentence: 'are' },
      accepted: ['group', 'full'],
    },
    {
      fixture: 'F10 / I never lived alone before',
      group: { original: 'When I moved to Spain, I never lived alone before.', corrected_sentence: 'When I moved to Spain, I had never lived alone before.' },
      full: { original: 'When I moved to Spain, I never lived alone before.', corrected_sentence: 'When I moved to Spain, I had never lived alone before.' },
      alias: { original: 'I never lived alone before', corrected_sentence: 'I had never lived alone before' },
      accepted: ['alias'],
    },
    {
      fixture: 'F12 / the most cheap',
      group: { original: "It's the most cheap place to eat in the area.", corrected_sentence: "It's the cheapest place to eat in the area." },
      full: { original: "It's the most cheap place to eat in the area.", corrected_sentence: "It's the cheapest place to eat in the area." },
      alias: { original: 'the most cheap', corrected_sentence: 'the cheapest' },
      accepted: ['group', 'full'],
    },
    {
      fixture: 'F16 / was damage in the storm',
      group: { original: 'The roof was damage in the storm, and it is more big than the old one.', corrected_sentence: 'The roof was damaged in the storm, and it is more big than the old one.' },
      full: { original: 'The roof was damage in the storm, and it is more big than the old one.', corrected_sentence: 'The roof was damaged in the storm, and it is more big than the old one.' },
      alias: { original: 'The roof was damage in the storm,', corrected_sentence: 'The roof was damaged in the storm,' },
      accepted: ['alias'],
    },
    {
      fixture: 'F18 / I make some new friends',
      group: { original: 'Gradually, I make some new friends at work.', corrected_sentence: 'Gradually, I made some new friends at work.' },
      full: { original: 'Gradually, I make some new friends at work.', corrected_sentence: 'Gradually, I made some new friends at work.' },
      alias: { original: 'Gradually, I make', corrected_sentence: 'Gradually, I made' },
      accepted: ['group', 'full'],
    },
  ];
  for (const item of cases) {
    const members = [item.full, item.alias];
    const allowed = new Set([
      ...(item.accepted.includes('group') ? [item.group] : []),
      ...(item.accepted.includes('full') ? [item.full] : []),
      ...(item.accepted.includes('alias') ? [item.alias] : []),
    ]);
    assert.deepEqual(
      approvedSpeakingGroups([item.group], members, allowed, belongsToGroup, reproducesGroup),
      [item.group],
      item.fixture,
    );
  }
});

test('Task 40B: a rejected independent change still blocks a multi-hunk group', () => {
  const group = { original: 'She like coffee. She go home.', corrected_sentence: 'She likes coffee. She went home.' };
  const whole = { ...group };
  const first = { original: 'She like', corrected_sentence: 'She likes' };
  const second = { original: 'She go', corrected_sentence: 'She went' };
  const allowed = new Set([group, whole, first]);
  assert.deepEqual(
    approvedSpeakingGroups([group], [whole, first, second], allowed, belongsToGroup, reproducesGroup),
    [],
  );
});
