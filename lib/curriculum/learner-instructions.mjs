/**
 * The instruction a learner reads at the top of each step.
 *
 * One instruction per step, B1 wording, 15 words or fewer. These used to be
 * spread across the grammar projection, the vocabulary component and the
 * reading/listening support panels, which is how the same step ended up with
 * two lines of instructions ("Match each word…" plus the authored version) and
 * how some lines grew to 20+ words.
 *
 * The wording here is interface copy. Authored task prompts, questions, answer
 * keys and feedback notes are untouched.
 *
 * Plain `.mjs` so the unit test can check the word count with no build step.
 */

export const INSTRUCTION_MAX_WORDS = 15;

/** Writing feedback: one instruction for the ranked fixes, not a second list. */
export const WRITING_FEEDBACK_INSTRUCTION = 'Up to three changes, with the biggest effect on meaning first.';

/**
 * Grammar steps, in the order the learner meets them.
 *
 * Each "Use it" task states its own sentence count — two, two to three, or
 * three — and the check enforces exactly that count, so the general line here
 * must not promise a range of its own.
 */
export const GRAMMAR_STEP_INSTRUCTIONS = Object.freeze({
  'See it': 'Read the short text, then answer what each form means.',
  'Learn it': 'Read when to use each form. Then practise saying the lines, if you like.',
  Practise: 'Choose the right form, then complete each sentence.',
  'Fix it': 'Find the mistake, then write the sentence again correctly.',
  'Use it': 'Write the number of sentences the task asks for.',
});

/** Rewrite items: the sentence is correct, and the brackets say what to use. */
export const REWRITE_INSTRUCTION = 'Rewrite the sentence. Use the words in brackets.';

/** "It isn't necessary to book a table. (don't have to)": not a mistake to find. */
export function isRewritePrompt(prompt) {
  const text = String(prompt ?? '');
  return !/_{2,}/.test(text) && /\([^()]+\)\s*$/.test(text);
}

/** The step's line, or the line of the Rewrite item on the screen. */
export function itemInstruction(stepInstruction, item) {
  return item?.step === 'Rewrite' && isRewritePrompt(item.prompt) ? REWRITE_INSTRUCTION : stepInstruction;
}

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];

/**
 * The Remember line, built from the step labels of the week's own items, so it
 * always says how many items there are and which week each one practises.
 * Optional Extra items are not counted. Labels: 'Review (this week)',
 * 'Review (Week 2)'.
 */
export function rememberInstruction(weekNumber, stepLabels) {
  const labels = stepLabels.filter((label) => /^Review\b/.test(label));
  if (!labels.length) return 'Practise this week\'s grammar again.';
  const counts = new Map();
  for (const label of labels) {
    const week = /\(this week\)$/.test(label) ? weekNumber : Number(/\(Week (\d+)\)$/.exec(label)?.[1]);
    if (!Number.isInteger(week)) return 'Practise some grammar you have studied before.';
    counts.set(week, (counts.get(week) ?? 0) + 1);
  }
  const parts = [...counts].map(([week, count], index) => {
    const place = week === weekNumber ? 'this week' : `Week ${week}`;
    const noun = index ? '' : `${week === weekNumber ? ' more' : ''} item${count === 1 ? '' : 's'}`;
    return `${COUNT_WORDS[count] ?? count}${noun} from ${place}`;
  });
  return `Try ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
}

/** Learn it, once every Say it line of the week has its recording. */
export const LEARN_IT_WITH_AUDIO_INSTRUCTION = 'Read when to use each form. Then listen and say, if you like.';

/** The words, once every word of the week has its recording. */
export const WORDS_WITH_AUDIO_INSTRUCTION = 'Read the new words for this week. Tap Listen to hear each one.';

/** Vocabulary steps, one short line each. Step 7 is optional. */
export const VOCABULARY_STEP_INSTRUCTIONS = Object.freeze([
  'Read the new words for this week.',
  'Match each word to its meaning.',
  'Choose a word for each gap in the text.',
  'Choose the verb that fits the sentence.',
  'Choose the right form of the word.',
  'Complete the sentence. The first letters are given.',
  'Write your own sentences about your life.',
]);

/**
 * The transcript/reading legend. It names both highlight colours once, so the
 * reading and listening pages cannot describe them differently.
 */
export const WORD_LEGEND_INSTRUCTION = 'Tap an amber word for its meaning. Green words are from your vocabulary.';

/** Above the optional four-word gloss check on both skills. */
export const GLOSS_CHECK_INSTRUCTION = 'Optional: check four key words. It does not unlock a week.';

/** Above the transcript once every listening question is answered. */
export const TRANSCRIPT_INSTRUCTION = 'Read the transcript to check words and find phrases. Extra practice; not marked.';

/**
 * The one instruction a step shows: the authored line for that step when it has
 * one, otherwise the general line. Never both.
 */
export function instructionForStep({ generic, authored } = {}) {
  const authoredText = typeof authored === 'string' ? authored.trim() : '';
  return authoredText || String(generic ?? '').trim();
}

/** Words in an instruction, for the 15-word rule. */
export function instructionWordCount(text) {
  return String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
}
