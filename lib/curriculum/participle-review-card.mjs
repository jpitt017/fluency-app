/**
 * The per-verb Review card a participle mistake creates.
 *
 * One card per verb, whatever surface the mistake happened on: the card's
 * normalized_key is "participle:<base>", so the (user, category,
 * normalized_key) unique index dedupes across grammar, Labs and every
 * later session. A repeat mistake raises occurrence_count instead of
 * making a second card — the same rule feedback-schema applies to writing
 * and speaking corrections.
 *
 * New cards are capped at NEW_CARDS_PER_TASK (3) per session: the caller
 * reports how many new participle cards this session already created, and
 * beyond the cap the mistake is simply not carded (the learner still saw
 * the feedback). The queue's own limits — 20 cards a day, 10 new a day, 15
 * minutes — then apply to the card like any other.
 *
 * The client is injected (a Supabase client in the app, a fake in tests),
 * and only ever touched through error_review_cards reads/writes the
 * existing schema already allows: no migration is needed.
 */
import { NEW_CARDS_PER_TASK } from './review-new-cards.mjs';
import { participleCardKey, participleExampleShapes, participleFeedbackReason } from './participle-practice.mjs';
import { likeExample } from './past-participles.mjs';

/** The Review card row for one verb's mistake, before any cap/dedupe logic. */
export function participleReviewCard(userId, entry, answer) {
  const shapes = participleExampleShapes(entry);
  const like = likeExample(entry);
  return {
    user_id: userId,
    category: 'tense',
    prompt_sentence: shapes.gap,
    corrected_sentence: shapes.corrected,
    // The explanation carries the template feedback; Review also infers the
    // form box (forms, Like line, Say it) from the corrected sentence.
    explanation: `${participleFeedbackReason(entry, answer)}${like ? ` Like: ${like}.` : ''}`,
    context_sentence: null,
    card_format: 'cloze',
    normalized_key: participleCardKey(entry.base),
    due_at: new Date().toISOString(),
  };
}

/**
 * Ensure the verb's card exists. Returns what happened:
 * - { created: true }  a new card was inserted (counts toward the cap)
 * - { existing: true } the card was already there; occurrence_count rose
 * - { skipped: true }  the session cap is full, or the write failed closed
 * - { error }          the read/write failed; callers log and carry on
 */
export async function ensureParticipleReviewCard(client, userId, entry, { newCardsInSession = 0, answer = entry?.base } = {}) {
  if (!client || !userId || !entry) return { created: false, existing: false, skipped: true };

  const { data: existing, error: readError } = await client
    .from('error_review_cards')
    .select('id, occurrence_count')
    .eq('user_id', userId)
    .eq('category', 'tense')
    .eq('normalized_key', participleCardKey(entry.base))
    .maybeSingle();
  if (readError) return { created: false, existing: false, skipped: false, error: readError };

  if (existing) {
    const { error } = await client
      .from('error_review_cards')
      .update({ occurrence_count: (existing.occurrence_count ?? 1) + 1 })
      .eq('id', existing.id)
      .eq('user_id', userId);
    if (error) return { created: false, existing: false, skipped: false, error };
    return { created: false, existing: true, skipped: false };
  }

  if (newCardsInSession >= NEW_CARDS_PER_TASK) {
    return { created: false, existing: false, skipped: true };
  }

  const { error } = await client
    .from('error_review_cards')
    .insert(participleReviewCard(userId, entry, answer));
  if (error) {
    // 23505 is the unique index winning a race with another surface: the
    // card exists now, which is all the learner needs.
    if (error.code === '23505') return { created: false, existing: true, skipped: false };
    return { created: false, existing: false, skipped: false, error };
  }
  return { created: true, existing: false, skipped: false };
}
