/**
 * Tolerating the old schema while a new one rolls out.
 *
 * 0070 adds `check_due_at`, `finished_at`, `review_seconds` and
 * `first_reviewed_on`, and a fourteen-argument `apply_review_grade()`. During a
 * rolling deployment the new app can meet the old database for a few minutes
 * (and the migration can be applied before every instance is replaced), so every
 * read, write and call that names one of those things has to be able to fall
 * back to what 0080 already has. Without the fallback the Review page and the
 * weekly vocabulary route would 500 during the overlap.
 *
 * Both predicates are deliberately narrow: only a genuinely missing column or
 * function is treated as "old schema". Any other error (permissions, network,
 * a bad value) propagates, because silently pretending the write succeeded is
 * exactly the failure this must not introduce.
 */

/** PostgREST: 42703 is Postgres' undefined_column, PGRST204 a missing column. */
const MISSING_COLUMN_CODES = new Set(['42703', 'PGRST204']);
const MISSING_FUNCTION_CODES = new Set(['PGRST202', '404', '42883']);

const columnMessage = /column .* does not exist|could not find the '.*' column|schema cache/i;
const functionMessage = /could not find the function|function .* does not exist|no function matches/i;

export function isMissingColumn(error) {
  if (!error) return false;
  if (MISSING_COLUMN_CODES.has(String(error.code ?? ''))) return true;
  return columnMessage.test(String(error.message ?? ''));
}

export function isMissingFunction(error) {
  if (!error) return false;
  if (MISSING_FUNCTION_CODES.has(String(error.code ?? ''))) return true;
  return functionMessage.test(String(error.message ?? ''));
}

/** Columns 0070 adds, on both card tables. */
export const REVIEW_SCHEDULE_COLUMNS = ['check_due_at', 'finished_at', 'first_reviewed_on'];

// A process that has seen 0070 can remember it: the migration is the only thing
// that ever adds these columns, and it never removes them. The negative answer is
// *not* cached, so a database migrated mid-flight is picked up on the next
// request instead of needing every instance rebuilt.
let confirmed = false;

/** Test seam: forget the cached positive answer. */
export function resetReviewSchemaProbe() {
  confirmed = false;
}

/**
 * Does the database have 0070's review-schedule columns?
 *
 * One cheap, RLS-safe read of a single row on the learner's own table. Anything
 * other than "column does not exist" is treated as the new schema: an unrelated
 * error (a network blip, a permissions problem) must not silently drop a
 * learner into the degraded path.
 */
export async function reviewSchemaSupports0070(client) {
  if (confirmed) return true;
  if (!client?.from) return true;
  const { error } = await client
    .from('error_review_cards')
    .select(`id, ${REVIEW_SCHEDULE_COLUMNS.join(', ')}`)
    .limit(1);
  if (error && isMissingColumn(error)) return false;
  if (error) return true;
  confirmed = true;
  return true;
}
