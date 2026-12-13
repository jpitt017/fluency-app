/** Server-side content projection for the writing lab. Never send models before a check. */
import bank from '../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json' with { type: 'json' };

export const WRITING_TYPES = ['informal email', 'formal email', 'review', 'article', 'essay'];

export function writingBlock(week) {
  return Number.isInteger(week) && week >= 1 && week <= 32 ? Math.ceil(week / 4) : null;
}

export function writingLabTasksForWeek(week) {
  const block = writingBlock(week);
  if (!block) return [];
  return bank.tasks.filter((task) => task.block === block).map((task) => ({
    id: task.id, block: task.block, type: task.type, reader: task.reader,
    purpose: task.purpose, prompt: task.prompt, wordRange: task.wordRange,
    plan: task.plan, targetWords: task.targetWords,
  }));
}

/** The first bank prompt is the default only when the week has no authored task. */
export function defaultWritingLabTaskId(week, hasWeeklyTask) {
  return hasWeeklyTask ? null : writingLabTasksForWeek(week)[0]?.id ?? null;
}

/** Resolve on the server only, after a successful check, and only in the matching block. */
export function writingLabModel(id, week) {
  return bank.tasks.find((task) => task.id === id && task.block === writingBlock(week))?.model ?? null;
}
