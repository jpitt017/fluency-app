/**
 * Reading/listening keep one row per item, so the row itself is the try
 * counter. The first check inserts it; the second updates `updated_at`. An
 * answer is final when it is correct or when that second check has happened.
 *
 * Rows written before this rule (and test fixtures) have no timestamps, so
 * they stay countable exactly as they were.
 */
export function isFinalInputAttempt(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.correct === true) return true;
  if (!row.created_at && !row.updated_at) return true;
  if (!row.created_at || !row.updated_at) return false;
  const created = Date.parse(row.created_at);
  const updated = Date.parse(row.updated_at);
  if (!Number.isFinite(created) || !Number.isFinite(updated)) return false;
  return updated > created;
}
