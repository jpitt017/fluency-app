import { createGroqJsonCompletion, type JsonCompletionClient } from './groq-json';
import { missingMarks, withMissingMarks } from './model-marks.mjs';

/**
 * The room for one marking answer. The corrections come before the marks, and a
 * weak text can need one correction for every eight words, about 95 tokens each,
 * with the rewritten answer after them. Over 120 words that can pass 4096. Only
 * the tokens that are used cost money.
 */
export function markingTokenLimit(text: string): number {
  return text.trim().split(/\s+/).length > 120 ? 8192 : 4096;
}

/**
 * Ask one more time, and only for the marks that are missing. If there is still
 * no real number, the mark stays missing: the feedback is shown without it.
 */
export async function askForMissingMarks<K extends string>(
  groq: JsonCompletionClient,
  raw: Record<string, unknown>,
  keys: readonly K[],
  { model, system, user }: { model: string; system: (missing: K[]) => string; user: string },
) {
  const missing = missingMarks(raw, keys);
  let answer = raw;
  let promptTokens = 0;
  let completionTokens = 0;
  if (missing.length) {
    try {
      const second = await createGroqJsonCompletion(groq, {
        // One model in the list means exactly one call.
        models: [model],
        messages: [{ role: 'system', content: system(missing) }, { role: 'user', content: user }],
        temperature: 0,
        maxCompletionTokens: 2048,
      });
      ({ promptTokens, completionTokens } = second);
      answer = withMissingMarks(raw, second.parsed, missing);
    } catch {
      // The corrections and comments stand on their own.
    }
  }
  const left = missingMarks(answer, keys);
  // Names of areas only: never the learner's words.
  if (missing.length) console.warn('[marks]', JSON.stringify({ missing, stillMissing: left }));
  return { raw: answer, complete: left.length === 0, promptTokens, completionTokens };
}
