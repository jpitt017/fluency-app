// A mark the AI did not give: asked for once more, then left out. Never a 3.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateSpeakingFeedback, validateWritingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { markingTokenLimit } from '../../lib/b1b2/marking-call.ts';
import { hasFeedback, missingMarks, readMark, withMissingMarks } from '../../lib/b1b2/model-marks.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';

const COPIED = 'one whole number from 0 to 5, from the band descriptions';
const KEYS = ['content', 'communicative_achievement', 'organisation', 'language'];
const areas = (scores) => Object.fromEntries(Object.entries(scores).map(([key, score]) => [key, { score, strength: 'You gave a clear example.', improvement: '' }]));
const reply = (content, finish_reason = 'stop') => ({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
const isSecondAsk = (messages) => messages[0].content.includes('Mark ONLY the areas below');
const TEXT = 'I moved to a new city last year. My flat is small but I like it. Now I know my neighbours and I feel at home.';

test('only a real number from 0 to 5 is a mark', () => {
  for (const [value, mark] of [[0, 0], [5, 5], ['4', 4], [3.6, 4]]) assert.equal(readMark(value), mark);
  for (const value of [COPIED, null, undefined, '', ' ', [], {}, true, NaN, 45, -1, '4/5']) assert.equal(readMark(value), null, String(value));
});

test('a missing mark stays missing in writing, and the other marks are still saved', () => {
  for (const missing of [COPIED, null, '', undefined]) {
    const out = validateWritingFeedback({ areas: areas({ content: 4, communicative_achievement: 2, organisation: missing, language: 2 }), corrections: [] }, TEXT, { weekNumber: 1 });
    assert.equal(out.areas.organisation.score, null);
    assert.equal(out.areas.language.score, 2);
    assert.equal(out.areas.communicative_achievement.score, 2);
  }
  const none = validateWritingFeedback({ feedback: 'A clear text.', corrections: [] }, TEXT, { weekNumber: 1 });
  assert.deepEqual(KEYS.map((key) => none.areas[key].score), [null, null, null, null]);
});

test('a missing mark is not a low mark: it does not pull the other marks down or up', () => {
  const three = `Dear Sam,\n\n${Array(3).fill('I moved to a new city last year and I like my small flat because it is near the park and my work in the centre. My neighbours are friendly and we often talk on the stairs after dinner.').join('\n\n')}\n\nBest wishes,\nAlex`;
  const out = validateWritingFeedback({ areas: areas({ content: 5, communicative_achievement: 5, organisation: 5, language: null }), corrections: [] }, three, {});
  assert.deepEqual(KEYS.map((key) => out.areas[key].score), [5, 5, 5, null]);
});

test('speaking: a missing mark is null, also in Discuss and decide', () => {
  const out = validateSpeakingFeedback({ areas: areas({ grammar_and_vocabulary: COPIED, discourse_management: 4, interactive_communication: null }), corrections: [] }, TEXT, { includeInteractive: true });
  assert.equal(out.areas.grammar_and_vocabulary.score, null);
  assert.equal(out.areas.discourse_management.score, 4);
  assert.equal(out.areas.interactive_communication.score, null);
});

test('the second answer fills only the gaps', () => {
  const first = { areas: areas({ content: 2, language: COPIED }), corrections: [1] };
  assert.deepEqual(missingMarks(first, ['content', 'language']), ['language']);
  const both = withMissingMarks(first, { areas: { content: { score: 5 }, language: { score: 3 } } }, ['content', 'language']);
  assert.equal(both.areas.content.score, 2);
  assert.equal(both.areas.language.score, 3);
  assert.deepEqual(both.corrections, [1]);
});

const writing = async (first, second, text = TEXT) => {
  const asked = [];
  const limits = [];
  const groq = { chat: { completions: { create: async ({ messages, max_completion_tokens }) => {
    if (isSecondAsk(messages)) { asked.push(messages); if (second instanceof Error) throw second; return reply(second); }
    if (messages[1].content.startsWith('Task Prompt:')) { limits.push(max_completion_tokens); return reply(first); }
    return reply({ corrections: [] });
  } } } };
  return { ...await proposeWritingFeedback(groq, { text, prompt: 'Write about a change.', targetKeywords: [], targetLevel: 'B1', weekGoals: { weekNumber: 1, requiredPoints: ['What changed'] } }), asked, limits };
};

test('writing: a copied instruction is asked for once more, and only for that mark', async () => {
  const first = { areas: areas({ content: 4, communicative_achievement: 4, organisation: 3, language: COPIED }), corrections: [] };
  const good = await writing(first, { areas: { language: { score: 2 } } });
  assert.equal(good.asked.length, 1);
  assert.match(good.asked[0][0].content, /"language"/);
  assert.doesNotMatch(good.asked[0][0].content, /"organisation"/);
  assert.equal(good.raw.areas.language.score, 2);
  assert.equal(good.incomplete, false);

  for (const second of [{ areas: { language: { score: COPIED } } }, {}, Object.assign(new Error('busy'), { status: 429 })]) {
    const still = await writing(first, second);
    assert.equal(still.asked.length, 1, 'asked once, never again');
    assert.equal(still.marked, true);
    assert.equal(still.incomplete, true, 'not kept for a week');
    const shown = validateWritingFeedback(still.raw, TEXT, { weekNumber: 1 });
    assert.equal(shown.areas.language.score, null);
    assert.equal(shown.areas.content.score > 0, true);
  }
  const full = await writing({ areas: areas({ content: 4, communicative_achievement: 4, organisation: 4, language: 4 }), corrections: [] }, {});
  assert.equal(full.asked.length, 0, 'no extra question when every mark is there');
});

const speaking = async (first, second, options = {}) => {
  let asked = 0;
  const saved = [];
const supabase = { rpc: async (name, args) => { if (name === 'set_owned_ai_eval_cache') saved.push(args); return { data: null }; } };
  const groq = { chat: { completions: { create: async ({ messages }) => {
    if (isSecondAsk(messages)) { asked += 1; return reply(second); }
    return reply(first);
  } } } };
  const result = await evaluateSpeakingTranscript({ groq, supabase, transcript: TEXT, prompt: '', targetPhrase: '', weekNumber: 1, cueLabels: [], ...options });
  return { ...result, asked, saved };
};

test('speaking: asked once more, then shown without the mark and not cached', async () => {
  const first = { areas: areas({ grammar_and_vocabulary: COPIED, discourse_management: 3 }), corrections: [], feedback: 'You gave clear examples.' };
  const good = await speaking(first, { areas: { grammar_and_vocabulary: { score: 2 } } });
  assert.equal(good.asked, 1);
  assert.equal(good.validated.areas.grammar_and_vocabulary.score, 2);
  assert.equal(good.saved.length, 1);
  const still = await speaking(first, {});
  assert.equal(still.asked, 1);
  assert.equal(still.marked, true);
  assert.equal(still.validated.areas.grammar_and_vocabulary.score, null);
  assert.equal(still.validated.areas.discourse_management.score, 3);
  assert.equal(still.saved.length, 0);
});

test('an answer with corrections but no marks is feedback; an empty answer is still an honest error', () => {
  assert.equal(hasFeedback({ corrections: [{ original: 'a' }] }), true);
  assert.equal(hasFeedback({ feedback: 'Good examples.' }), true);
  for (const empty of [null, {}, { corrections: [] }, { feedback: ' ' }, { areas: { content: { score: COPIED } } }]) assert.equal(hasFeedback(empty), false);
});

test('a cut-off answer is never read as an answer: the next model is asked, and the log says why', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...parts) => warnings.push(parts.join(' '));
  try {
    const models = [];
    const cut = '{"corrections":[{"original":"I goed"}],"areas":{"content":{"score":';
    const answer = await createGroqJsonCompletion({ chat: { completions: { create: async ({ model }) => {
      models.push(model);
      return models.length === 1 ? reply(cut, 'length') : reply({ areas: areas({ content: 3 }) });
    } } } }, { model: 'openai/gpt-oss-120b', fallbackModel: 'openai/gpt-oss-20b', messages: [] });
    assert.equal(models.length, 2);
    assert.equal(answer.parsed.areas.content.score, 3);
    assert.ok(warnings.some((line) => /cut off at the token limit/.test(line)));
    assert.ok(!warnings.some((line) => line.includes('goed')), 'no learner words in the log');
  } finally { console.warn = warn; }
});

test('a long text has more room, so its marks are not cut off', async () => {
  assert.equal(markingTokenLimit('word '.repeat(120)), 4096);
  assert.equal(markingTokenLimit('word '.repeat(121)), 8192);
  const full = { areas: areas({ content: 4, communicative_achievement: 4, organisation: 4, language: 4 }), corrections: [] };
  assert.deepEqual((await writing(full, {}, 'I like my new city very much. '.repeat(30))).limits, [8192]);
});

test('saving and the screens accept a missing mark', () => {
  const migrations = readFileSync('supabase-b1-b2/migrations/0002_learner_state.sql', 'utf8');
  for (const column of ['task_response', 'organisation', 'grammar_accuracy', 'style', 'coherence', 'fluency']) {
    const line = migrations.split('\n').find((row) => row.trim().startsWith(`${column} `));
    assert.ok(line, column);
    assert.doesNotMatch(line, /not null/i, column);
  }
  // The teacher sees an empty box, not an invented mark.
  assert.match(readFileSync('components/b1b2/TeacherConsoleClient.tsx', 'utf8'), /typeof aiVal === 'number'\) out\[field\.key\] = String\(aiVal\);\n\s+else out\[field\.key\] = '';/);
  assert.match(readFileSync('components/labs/WritingLab.tsx', 'utf8'), /item\.score === null \? 'Not marked'/);
});
