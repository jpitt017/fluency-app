#!/usr/bin/env node
/**
 * Task 49 · 6.2: the saved-word prompt on the real model. Twelve sentences from
 * the course texts, one answer each: no learner data, no Supabase, no other
 * eval. The app's own prompt, model and checks are used, so a refused answer
 * here is one the learner would see as "We couldn't get the meaning".
 *
 * Run it from the "Real-model fixture evaluation" workflow with `words` ticked.
 */
import { appendFileSync } from 'node:fs';
import Groq from 'groq-sdk';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { WORD_MEANING_MODEL, readWordMeaning, wordMeaningMessages } from '../../lib/b1b2/word-meaning-prompt.mjs';
import { SAVED_WORD_FIXTURES, savedWordPlace } from '../../tests/fixtures/saved-words.mjs';
import { pacedCompletion } from './rate-limit.mjs';
import { wordsReport } from './words-report.mjs';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
// Only a request that Groq turns away (busy or over the rate limit) is sent again.
const pacing = pacedCompletion((params) => sdk.chat.completions.create(params), { intervalMs: 3000 });

const rows = [];
for (const item of SAVED_WORD_FIXTURES) {
  const { sentence, word } = savedWordPlace(item);
  let sent = 0;
  // The app may ask again after broken JSON. Here that counts as a failure, so
  // twelve words are twelve answers.
  const client = { chat: { completions: { create: (params) => {
    sent += 1;
    if (sent > 1) throw new Error('The answer was not valid JSON');
    return pacing.call(params);
  } } } };
  let raw = null;
  let error = null;
  try {
    ({ parsed: raw } = await createGroqJsonCompletion(client, {
      model: WORD_MEANING_MODEL, messages: wordMeaningMessages(sentence, word), temperature: 0, maxCompletionTokens: 1024,
    }));
  } catch (cause) {
    // The status only: an SDK error can carry the key in its request options.
    error = cause?.status ? `Groq error ${cause.status}` : 'no valid JSON';
  }
  rows.push({ item, raw, read: raw ? readWordMeaning(raw, sentence, word) : null, error });
}

const { markdown, failed } = wordsReport(rows);
console.log(markdown);
console.log(`Requests: ${pacing.stats.calls}, sent again after a refusal by Groq: ${pacing.stats.retried}.`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, 'utf8');
if (failed) process.exitCode = 1;
