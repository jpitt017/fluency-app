/** Server-side content projection for the writing lab. Never send models before a check.
 *
 * The 80-prompt bank is indexed once, at module load: by block, by
 * block+type and by id, with the public projection (no `model`) materialised
 * a single time. Callers then read a pre-built list instead of re-filtering
 * and re-mapping the whole bank, and nothing here validates content — word
 * counts, target words and plan starters belong to the unit tests
 * (`tests/unit/writing-lab-bank-draft.test.mjs`), never to a click handler.
 */
import bank from '../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json' with { type: 'json' };
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };

export const WRITING_TYPES = ['informal email', 'formal email', 'review', 'article', 'essay'];
const syllabusByWeek = new Map((syllabus.weeks ?? []).map((w) => [w.number, w]));

/** C1: rotate type by week within each block so consecutive weeks differ. */
const BLOCK_TYPE_ROTATION = ['informal email', 'formal email', 'review', 'article'];

export function writingBlock(week) {
  return Number.isInteger(week) && week >= 1 && week <= 32 ? Math.ceil(week / 4) : null;
}

/** The public shape of a task: the model stays server-side until a check. */
function projectTask(task) {
  return {
    id: task.id, block: task.block, type: task.type, reader: task.reader,
    purpose: task.purpose, prompt: task.prompt, wordRange: task.wordRange,
    plan: task.plan, targetWords: task.targetWords,
    // Grammar fitted to this prompt's type (H2) — never the current week's
    // narrative list — so the lab's feedback asks for the right structures.
    grammar: Array.isArray(task.grammar) ? task.grammar : [],
  };
}

const bankTasks = Array.isArray(bank?.tasks) ? bank.tasks : [];
const projected = bankTasks.map(projectTask);

const byBlock = new Map();
const byBlockType = new Map();
const byId = new Map();
const modelById = new Map();
for (const task of projected) {
  const blockList = byBlock.get(task.block);
  if (blockList) blockList.push(task);
  else byBlock.set(task.block, [task]);
  const typeKey = `${task.block}:${task.type}`;
  const typeList = byBlockType.get(typeKey);
  if (typeList) typeList.push(task);
  else byBlockType.set(typeKey, [task]);
  if (!byId.has(task.id)) byId.set(task.id, task);
}
// Models are resolved from the raw bank, never through the public projection.
for (const task of bankTasks) {
  if (!modelById.has(task.id)) modelById.set(task.id, task.model ?? null);
}

/** The authored word range of one task, or null (Task 44: feedback never uses
 * a fixed number). */
export function writingLabWordRange(id) {
  const range = byId.get(id)?.wordRange;
  return Array.isArray(range) && range.length === 2 && range.every(Number.isFinite) ? [range[0], range[1]] : null;
}

/** Every authored task of the week's block, in bank order (read-only). */
export function writingLabTasksForWeek(week) {
  const block = writingBlock(week);
  if (!block) return [];
  return byBlock.get(block) ?? [];
}

/** One writing type inside the week's block, in bank order (read-only). */
export function writingLabTasksOfType(week, type) {
  const block = writingBlock(week);
  if (!block) return [];
  return byBlockType.get(`${block}:${type}`) ?? [];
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
  const task = byId.get(id);
  if (!task || task.block !== writingBlock(week)) return null;
  return modelById.get(id) ?? null;
}
