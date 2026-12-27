import { answeredWithoutMark } from './open-answer.mjs';
import { isTwoTryGrammarItem } from './grammar-marking.mjs';

/**
 * Finish snapshots are server-derived from saved, checked attempts. This gate
 * is shared by the week page and dashboard so a learner who answered every
 * required item cannot lose the Review handoff by closing the tab before Finish.
 *
 * Completion rows and Review cards already have unique keys; finishPractice
 * treats duplicate Review inserts as success. That makes concurrent page loads
 * idempotent as well as later visits after a partial failure.
 */
export async function finishAnsweredPracticeSummaries({
  week,
  userId,
  client,
  admin,
  plans,
  readAttempts,
  finishPractice,
}) {
  if (!Number.isInteger(week) || week < 1 || !userId || !client || !admin) return [];

  const completionResult = await client
    .from('week_skill_completions')
    .select('skill')
    .eq('user_id', userId)
    .eq('week_number', week);
  if (completionResult.error || !Array.isArray(completionResult.data)) return [];

  const completed = new Set(completionResult.data.map((row) => row.skill));
  const created = [];
  for (const skill of ['grammar', 'vocabulary']) {
    const plan = plans[skill];
    if (!plan || completed.has(skill)) continue;

    const table = skill === 'grammar' ? 'week_grammar_attempts' : 'week_vocabulary_attempts';
    const attemptResult = await readAttempts(client, table, userId, week);
    if (attemptResult.error) continue;
    const known = new Set(plan.items.filter((item) => item.counted).map((item) => item.id));
    // A typed item with one wrong try is still waiting for its second try.
    const typed = new Set(plan.items.filter((item) => item.counted
      && (item.typedRecall || (skill === 'grammar' && Array.isArray(item.options) && isTwoTryGrammarItem(item)))).map((item) => item.id));
    const byItem = new Map();
    for (const row of attemptResult.rows) {
      if (!known.has(row.item_id) || typeof row.correct !== 'boolean') continue;
      const list = byItem.get(row.item_id) ?? [];
      list.push(row);
      byItem.set(row.item_id, list);
    }
    const answered = new Set(
      [...byItem]
        .filter(([itemId, rows]) => !typed.has(itemId) || rows.some((row) => row.correct) || rows.length >= 2)
        .map(([itemId]) => itemId),
    );
    // An answer nobody could check is still an answer: the week goes on.
    for (const itemId of answeredWithoutMark(attemptResult.rows)) if (known.has(itemId)) answered.add(itemId);
    if (!known.size || [...known].some((itemId) => !answered.has(itemId))) continue;

    const result = await finishPractice({ admin, client, userId, skill, week });
    if (result.ok) {
      completed.add(skill);
      created.push(skill);
    }
  }
  return created;
}
