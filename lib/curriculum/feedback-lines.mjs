/**
 * One rule, said once (task 49 · session C).
 *
 * A wrong choice has two authored notes: `reason` (the rule) and `whyNot` (why
 * this option is wrong). In most items both teach the same rule in other words,
 * so the learner reads it twice. The bank keeps both; the learner gets one.
 *
 * By default `whyNot` is shown, because it talks about the answer they chose.
 */

/** Items where `reason` is the clearer of the two (it names the form to use). */
export const SHOW_REASON = Object.freeze(new Set([
  'W1-C1', 'W1-C2', 'W1-C4', 'W1-C5', 'W1-C6', 'W1-L4',
  'W2-M4', 'W2-M3', 'W2-C7', 'W2-C5', 'W2-L1', 'W2-L2', 'W2-L3', 'W2-V3',
  'W3-C5', 'W3-L2', 'W3-V1', 'W3-V2',
  'W4-M1', 'W4-M4', 'W4-C2', 'W4-C7', 'W4-V3', 'W4-V2',
]));

/** Items where the two notes teach different things, so both are shown. */
export const SHOW_BOTH = Object.freeze(new Set(['W2-C8', 'W3-L4', 'W4-L5']));

/**
 * @param {string} id
 * @param {string | null | undefined} reason
 * @param {string | null | undefined} whyNot
 * @returns {{ reason: string | null, whyNot: string | null }}
 */
export function oneRule(id, reason, whyNot) {
  if (!reason || !whyNot) return { reason: reason || whyNot || null, whyNot: null };
  if (SHOW_BOTH.has(id)) return { reason, whyNot };
  return { reason: SHOW_REASON.has(id) ? reason : whyNot, whyNot: null };
}

const words = (/** @type {string} */ text) => text.normalize('NFKC').toLowerCase()
  .replace(/[‘’]/g, "'").match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * Lines written at run time (the AI's tip and praise, a quoted sentence) cannot
 * be judged by hand, so a line is dropped only when its words are already in a
 * line above it.
 *
 * @param {(string | null | undefined)[]} lines
 * @returns {string[]}
 */
export function distinctLines(lines) {
  /** @type {string[]} */
  const kept = [];
  for (const line of lines) {
    const text = line?.trim();
    if (!text) continue;
    const own = words(text);
    const repeated = own.length > 0 && kept.some((earlier) => {
      const seen = new Set(words(earlier));
      return own.filter((word) => seen.has(word)).length / own.length >= 0.85;
    });
    if (!repeated) kept.push(text);
  }
  return kept;
}
