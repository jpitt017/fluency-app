/**
 * Scaffolding fade (Task 49, 1.18; CEFR Alignment Map and Grammar Plan,
 * 22 Dec 2026). One rule for the speaking Part 2 plan, Parts 3–4 phrases and
 * the writing plan cards, so the support a learner sees fades the same way in
 * both skills across all 32 weeks:
 *
 *   full    Weeks 1–4   starters shown (speaking: 1 per point; writing: 2 per paragraph)
 *   help    Weeks 5–8   starters behind "Need help?" (writing: 1 per paragraph)
 *   points  Weeks 9–16  plan points / paragraph topics only, no starters
 *   prompt  Weeks 17–32 the prompt only; the learner plans
 *
 * A week may name its own `supportLevel` in the syllabus; otherwise the level
 * comes from its number. Pure and client-safe.
 */

export const SUPPORT_LEVELS = ['full', 'help', 'points', 'prompt'];

/** The default level for a week number (1–32). Unknown weeks get no starters. */
export function defaultSupportLevel(weekNumber) {
  const week = Number(weekNumber);
  if (!Number.isInteger(week) || week < 1) return 'prompt';
  if (week <= 4) return 'full';
  if (week <= 8) return 'help';
  if (week <= 16) return 'points';
  return 'prompt';
}

/** The authored level when it is valid, else the default for the week. */
export function supportLevelForWeek(weekNumber, authored) {
  return SUPPORT_LEVELS.includes(authored) ? authored : defaultSupportLevel(weekNumber);
}

/** How many writing starters a paragraph may show at this level. */
export function writingStartersPerParagraph(level) {
  return level === 'full' ? 2 : level === 'help' ? 1 : 0;
}

/** Whether speaking starters are shown at all, and whether behind "Need help?". */
export function speakingStarterMode(level) {
  if (level === 'full') return 'shown';
  if (level === 'help') return 'behind-help';
  return 'hidden';
}

/** Whether the plan points (speaking) or paragraph topics (writing) are shown. */
export function showsPlanPoints(level) {
  return level !== 'prompt';
}

/**
 * Content-check helper: a list of problems when a week's authored starters do
 * not match its level. `speakingStarters` is the number of starters per Part 2
 * point; `writingStarters` the number per writing paragraph.
 */
export function supportLevelProblems({ week, level, speakingStarters = [], writingStarters = [] }) {
  const resolved = supportLevelForWeek(week, level);
  const problems = [];
  const maxWriting = writingStartersPerParagraph(resolved);
  writingStarters.forEach((count, index) => {
    if (resolved === 'full' && count !== 2) problems.push(`Week ${week} writing paragraph ${index + 1} has ${count} starters; level "full" needs 2.`);
    else if (resolved !== 'full' && count > maxWriting) problems.push(`Week ${week} writing paragraph ${index + 1} has ${count} starters; level "${resolved}" allows ${maxWriting}.`);
  });
  speakingStarters.forEach((count, index) => {
    if (resolved === 'full' && count < 1) problems.push(`Week ${week} speaking point ${index + 1} has no starter; level "full" needs one.`);
    if ((resolved === 'points' || resolved === 'prompt') && count > 0) problems.push(`Week ${week} speaking point ${index + 1} has a starter; level "${resolved}" shows none.`);
  });
  return problems;
}
