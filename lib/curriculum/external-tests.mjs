/**
 * Outside test results: EF SET and a vocabulary-size test (task 49 · 5.8).
 *
 * This is only the hook. The vocabulary-size test and its licence have not been
 * chosen, so there are no items, no page and nothing for a learner to see. When
 * one is chosen, its route saves the result here. Results live in
 * `external_test_results` (0109), which only the server role can use.
 */
import { extraWordsMissing } from './extra-words.mjs';

export const TEST_KINDS = Object.freeze(['ef_set', 'vocabulary_size']);
/** At sign-up, and at the end of each stage (Weeks 16 and 32). */
export const TEST_POINTS = Object.freeze(['sign_up', 'stage_1_end', 'stage_2_end']);

/** Turn this on only when a licensed test exists. */
export const VOCABULARY_SIZE_TEST_AVAILABLE = false;

/** The test point a learner has reached after finishing `week`, or null. */
export function testPointAfterWeek(week) {
  return week === 0 ? 'sign_up' : week === 16 ? 'stage_1_end' : week === 32 ? 'stage_2_end' : null;
}

/** Save one result with the server client. A second result replaces the first. */
export async function saveExternalTestResult(admin, { userId, kind, point, score = null, cefr = null, takenOn }) {
  if (!userId || !TEST_KINDS.includes(kind) || !TEST_POINTS.includes(point) || (score === null && cefr === null)
      || (score !== null && !Number.isFinite(score)) || !/^\d{4}-\d{2}-\d{2}$/.test(takenOn ?? '')) return { ok: false, supported: true };
  const { error } = await admin.from('external_test_results').upsert(
    { user_id: userId, test_kind: kind, test_point: point, score, cefr, taken_on: takenOn },
    { onConflict: 'user_id,test_kind,test_point' },
  );
  if (error && !extraWordsMissing(error)) console.error('[external-tests] could not save a result:', error.message);
  return { ok: !error, supported: !extraWordsMissing(error) };
}
