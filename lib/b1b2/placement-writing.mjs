/**
 * The placement writing task, in one place: the learner reads it, the page
 * sends it to be marked, and the marking route recognises it by its start.
 */
export const PLACEMENT_WRITING_START = 'Write 60-100 words.';
export const PLACEMENT_WRITING_PROMPT = `${PLACEMENT_WRITING_START} Say why you are learning English and what you find hard to talk about.`;

/** The start before December 2026. A page opened before an update still sends it. */
const EARLIER_START = 'Write 3–5 sentences (60–100 words)';

/** @param {unknown} prompt */
export function isPlacementWritingPrompt(prompt) {
  return typeof prompt === 'string' && [PLACEMENT_WRITING_PROMPT, EARLIER_START].some((start) => prompt.startsWith(start));
}
