/** Task 50: which model answers for a saved word, and which answers are refused.
 * Run by task50-small-model-test.test.mjs (no AI call). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { cardFitsText, readWordMeaning, spanishFitsKind, WORD_MEANING_SETTINGS, wordMeaningMessages } from '../../lib/b1b2/word-meaning-prompt.mjs';
import { savedWordAnswer, savedWordPlace } from '../fixtures/saved-words.mjs';
import { TASK50_WORDS } from '../fixtures/saved-words-task50.mjs';

const LARGE = 'openai/gpt-oss-120b', SMALL = 'openai/gpt-oss-20b';
const item = (id) => TASK50_WORDS.find((entry) => entry.id === id);
const read = (id, change = {}) => { const { sentence, word } = savedWordPlace(item(id)); return readWordMeaning({ ...savedWordAnswer(item(id)), ...change }, sentence, word); };

/** Ask as the route does; `answers` are what Groq says, in order. */
async function ask(id, answers) {
  const asked = [];
  const { sentence, word } = savedWordPlace(item(id));
  const groq = { chat: { completions: { create: async (params) => {
    asked.push(params);
    const answer = answers[asked.length - 1];
    if (answer instanceof Error) throw answer;
    return { choices: [{ message: { content: typeof answer === 'string' ? answer : JSON.stringify(answer) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
  } } } };
  const result = await createGroqJsonCompletion(groq, { ...WORD_MEANING_SETTINGS, messages: wordMeaningMessages(sentence, word), accept: (parsed) => readWordMeaning(parsed, sentence, word) !== null })
    .catch((error) => ({ error }));
  return { ...result, asked, models: asked.map((params) => params.model) };
}

test('task 50 · the large model answers first; the small one only on the last try', async () => {
  const good = savedWordAnswer(item('W4-corner')), bad = { ...good, spanish: 'estar cerca' };
  assert.deepEqual((await ask('W4-corner', [good])).models, [LARGE]);
  const second = await ask('W4-corner', ['{"card": "corner', good]);
  assert.deepEqual(second.models, [LARGE, LARGE]);
  assert.equal(second.promptTokens, 20);
  // A refused answer is asked again too, not at temperature 0.
  const third = await ask('W4-corner', [bad, bad, good]);
  assert.deepEqual(third.models, [LARGE, LARGE, SMALL]);
  assert.deepEqual([third.modelUsed, third.parsed.spanish], [SMALL, good.spanish]);
  assert.deepEqual(third.asked.map((params) => params.temperature), [0, 0.3, 0.3]);
  // Three bad answers: never a fourth request, and the caller refuses the last.
  const none = await ask('W4-corner', [bad, bad, bad, good]);
  assert.equal(none.asked.length, 3);
  assert.equal(none.parsed.spanish, bad.spanish);
});

test('task 50 · when the large model is down, the small one is asked at once; the first error is reported', async () => {
  const error = (status) => Object.assign(new Error(String(status)), { status });
  assert.deepEqual((await ask('W4-corner', [error(503), savedWordAnswer(item('W4-corner'))])).models, [LARGE, SMALL]);
  const down = await ask('W4-corner', [error(429), error(503)]);
  assert.deepEqual(down.models, [LARGE, SMALL]);
  assert.equal(down.error.status, 429);
});

test('task 50 · the route sends this order and logs the model that answered', () => {
  const route = readFileSync('src/app/api/week/saved-words/route.ts', 'utf8');
  assert.match(route, /\.\.\.WORD_MEANING_SETTINGS, messages: wordMeaningMessages\(sentence, word\),\s+accept: \(parsed\) => readWordMeaning\(parsed, sentence, word\) !== null/);
  assert.match(route, /log\.model = completion\.modelUsed/);
});

test('task 50 · Spanish: from Spain, and never a verb for a place or a linking phrase', () => {
  for (const spanish of ['estar cerca', 'acercarse', 'estar a la vuelta de la esquina']) assert.equal(read('W4-corner', { spanish }), null, spanish);
  for (const spanish of ['a la vuelta de la esquina', 'muy cerca']) assert.ok(read('W4-corner', { spanish }), spanish);
  for (const spanish of ['extrañar', 'extrañar a']) assert.equal(read('W1-miss', { spanish }), null, spanish);
  assert.ok(read('W1-miss', { spanish: 'echar de menos' }));
  assert.ok(read('W4-uneven', { spanish: 'irregular' }));
  for (const spanish of ['ayer', 'a pesar de', 'por otro lado', 'para ser sincero', 'al azar']) assert.equal(spanishFitsKind('other', spanish), true, spanish);
});

test('task 50 · the card: no extra words, and "take turns" stays plural', () => {
  assert.equal(read('W2-deadline', { text: 'before the deadline', card: 'before the deadline' }), null);
  assert.equal(read('W2-deadline', { text: 'the deadline', card: 'the deadline' }), null);
  assert.equal(read('W3-take-turns', { card: 'take turn' }), null);
  assert.equal(read('NEW-work-nights', { card: 'work night' }), null);
  assert.ok(read('W3-take-turns'));
  assert.equal(cardFitsText('verb', 'split the bill', 'split the bills'), true);
  assert.equal(cardFitsText('verb', 'look forward to', 'looking forward to'), true);
  assert.equal(cardFitsText('noun', 'row of', 'row of'), true);
});
