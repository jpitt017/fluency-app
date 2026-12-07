import 'server-only';
import { createServerSupabase } from '@/utils/supabase/server';
import { participleAttemptsFromRows } from './participle-practice.mjs';
import type { ParticipleAttempt } from './participle-practice.mjs';

/**
 * How many stored rows the check reads. Only the participle attempts the mark
 * route already writes are counted (`pp-<verb>-<g|c|f>`), so 500 rows is far
 * more than a few sessions of five and still a small, bounded read. The read
 * takes the newest rows, so an old attempt can never push out a recent one.
 */
const HISTORY_ROW_LIMIT = 500;

/**
 * The learner's most recent stored participle attempts, for the next
 * "Participle check" or Labs "Verb forms" round. The caller does not depend
 * on their order: summariseParticipleAttempts sorts them by time.
 *
 * There is no new table: the mark route already saves every check as a
 * week_grammar_attempts row, and this reads those rows back through the
 * learner's own authenticated client, so RLS limits the result to their own
 * attempts. Signed-out visitors get an empty history and keep the fixed
 * week check. A read failure is not worth failing the page for — the check
 * then simply behaves as it did before history existed.
 */
export async function loadParticipleHistory(): Promise<ParticipleAttempt[]> {
  try {
    const client = await createServerSupabase();
    if (!client) return [];
    const user = (await client.auth.getUser()).data.user;
    if (!user) return [];
    const { data, error } = await client
      .from('week_grammar_attempts')
      .select('item_id, correct, created_at')
      .like('item_id', 'pp-%')
      .order('created_at', { ascending: false })
      .limit(HISTORY_ROW_LIMIT);
    if (error) {
      console.error('[participle] could not read practice history:', error.message);
      return [];
    }
    return participleAttemptsFromRows(data ?? []);
  } catch (error) {
    console.error('[participle] practice history read failed:', error);
    return [];
  }
}
