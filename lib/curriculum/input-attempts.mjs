/**
 * Reading/listening keep one row per item, so the row itself is the try
 * counter. A one-check choice question is final as soon as its row exists.
 * A typed gap still gets two tries: the first check inserts the row; the
 * second updates `updated_at`.
 *
 * Rows written before this rule (and test fixtures) have no timestamps, so
 * they stay countable exactly as they were.
 */
export function isFinalInputAttempt(row, typed = true) {
  if (!row || typeof row !== 'object') return false;
  // Choice questions have one check and show their answer straight away.
  if (!typed) return true;
  if (row.correct === true) return true;
  if (!row.created_at && !row.updated_at) return true;
  if (!row.created_at || !row.updated_at) return false;
  const created = Date.parse(row.created_at);
  const updated = Date.parse(row.updated_at);
  if (!Number.isFinite(created) || !Number.isFinite(updated)) return false;
  return updated > created;
}

/**
 * The key a reading/listening answer is saved under. Usually the question ID;
 * a question that was rewritten under an existing ID (Task 49, 1.27) carries
 * an `answerKey` such as "R2-D1.v2", so an answer saved for the old question
 * is never shown, counted or locked against the new one. The learner and the
 * browser only ever see the question ID.
 */
export function inputAnswerKey(item) {
  if (item && typeof item.answerKey === 'string' && item.answerKey.trim()) return item.answerKey;
  return item?.id;
}

/**
 * Keep only the saved rows that belong to the current version of a question,
 * and give each one its question ID. Rows for removed questions, and rows for
 * an older version of a rewritten question, are dropped.
 */
export function currentInputRows(questions, rows) {
  const idByKey = new Map((questions ?? []).map((question) => [inputAnswerKey(question), question.id]));
  const result = [];
  for (const row of rows ?? []) {
    if (!row || typeof row.item_id !== 'string') continue;
    const id = idByKey.get(row.item_id);
    if (id) result.push({ ...row, item_id: id });
  }
  return result;
}
