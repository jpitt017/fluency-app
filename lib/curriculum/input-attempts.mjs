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
