/** Server-side content projection for the writing lab. Never send models before a check. */
import bank from '../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json' with { type: 'json' };
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };

export const WRITING_TYPES = ['informal email', 'formal email', 'review', 'article', 'essay'];
const syllabusByWeek = new Map((syllabus.weeks ?? []).map((w) => [w.number, w]));

/** C1: rotate type by week within each block so consecutive weeks differ. */
const BLOCK_TYPE_ROTATION = ['informal email', 'formal email', 'review', 'article'];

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
    grammarToTry: Array.isArray(task.grammarToTry) ? task.grammarToTry : [],
  }));
}

function themeWords(week) {
  const row = syllabusByWeek.get(Number(week));
  if (!row) return [];
  return String(row.theme ?? '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
}

function promptThemeScore(task, week) {
  const words = themeWords(week);
  if (!words.length) return 0;
  const hay = `${task.prompt} ${task.purpose}`.toLowerCase();
  return words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
}

/**
 * Default bank prompt for a week with no authored task.
 * Rotates type by week within each block (informal email → formal email →
 * review → article, and essay where it fits) and prefers a prompt that
 * matches the week's theme when there is a choice.
 */
export function defaultWritingLabTaskId(week, hasWeeklyTask) {
  if (hasWeeklyTask) return null;
  const tasks = writingLabTasksForWeek(week);
  if (!tasks.length) return null;
  const position = ((Number(week) - 1) % 4);
  const block = writingBlock(week) ?? 1;
  const wantedType = position === 3
    ? (block % 2 === 0 ? 'article' : 'essay')
    : (BLOCK_TYPE_ROTATION[position] ?? BLOCK_TYPE_ROTATION[0]);
  const ofType = tasks.filter((task) => task.type === wantedType);
  const pool = ofType.length ? ofType : tasks;
  // Prefer the prompt whose text matches the week's theme.
  const scored = [...pool].sort((a, b) => promptThemeScore(b, week) - promptThemeScore(a, week) || a.id.localeCompare(b.id));
  return scored[0]?.id ?? tasks[0].id;
}

/** The writing type used as the default for a week (for tests/reporting). */
export function defaultWritingLabTask(week, hasWeeklyTask) {
  const id = defaultWritingLabTaskId(week, hasWeeklyTask);
  if (!id) return null;
  return writingLabTasksForWeek(week).find((task) => task.id === id) ?? null;
}

/** Resolve on the server only, after a successful check, and only in the matching block. */
export function writingLabModel(id, week) {
  return bank.tasks.find((task) => task.id === id && task.block === writingBlock(week))?.model ?? null;
}
