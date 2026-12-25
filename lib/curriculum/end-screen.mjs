/**
 * What an end screen says (task 49 · 7.55): the score, one thing that went well
 * and one thing to look at again. It reads marks only; it never sees a key.
 */

/**
 * @typedef {{ label: string, right: number, total: number }} EndGroup
 */

/**
 * Count marks by group, in the order the groups first appear.
 * @param {{ label: string, correct: boolean | 'unscored' | undefined }[]} marks
 * @returns {EndGroup[]}
 */
export function endGroups(marks) {
  /** @type {Map<string, EndGroup>} */
  const groups = new Map();
  for (const { label, correct } of marks) {
    if (typeof correct !== 'boolean') continue;
    const group = groups.get(label) ?? { label, right: 0, total: 0 };
    group.total += 1;
    if (correct) group.right += 1;
    groups.set(label, group);
  }
  return [...groups.values()];
}

/**
 * One group that went well (at least half right) and one to look at again. They
 * are never the same group, and either can be missing.
 * @param {EndGroup[]} groups
 * @returns {{ well: EndGroup | null, review: EndGroup | null }}
 */
export function wellAndReview(groups) {
  const rate = (/** @type {EndGroup} */ group) => group.right / group.total;
  const byRate = [...groups].sort((a, b) => rate(b) - rate(a) || b.right - a.right);
  const well = byRate[0] && rate(byRate[0]) >= 0.5 ? byRate[0] : null;
  const weakest = [...byRate].reverse().find((group) => group !== well && group.right < group.total) ?? null;
  return { well, review: weakest };
}

/** Reading and listening ids name the kind of question: R1-G1, L1-D3, L2-X1. */
const INPUT_GROUPS = Object.freeze({ G: 'the main idea', D: 'details', I: 'what people feel or mean', X: 'words and grammar in the text' });

/** @param {string} id */
export function inputGroupLabel(id) {
  const letter = /-([GDIX])\d+$/.exec(id)?.[1];
  return INPUT_GROUPS[/** @type {keyof typeof INPUT_GROUPS} */ (letter)] ?? 'details';
}
