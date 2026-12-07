import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { effectiveVocabularyMark } from './vocabulary-marking.mjs';

export type PracticeAttempt = { item_id: string; answer: unknown; correct: boolean; created_at: string };
export type PracticeAttemptTable = 'week_grammar_attempts' | 'week_vocabulary_attempts';

/** Read every saved attempt oldest first; the last mark for each item wins. */
export async function readPracticeAttempts(
  client: SupabaseClient,
  table: PracticeAttemptTable,
  userId: string,
  week: number,
): Promise<{ rows: PracticeAttempt[]; error: unknown | null }> {
  const rows: PracticeAttempt[] = [];
  const pageSize = 500;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from(table)
      .select('item_id, answer, correct, created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) return { rows: [], error };
    const bankWeek = table === 'week_vocabulary_attempts'
      ? vocabularyBank.weeks.find((entry) => entry.week === week)
      : null;
    rows.push(...((data ?? []) as PracticeAttempt[]).map((row) => ({
      ...row,
      // The old spelling marker could accept a different real word. Correct
      // that interpretation on read, without changing any saved learner data.
      correct: bankWeek
        ? effectiveVocabularyMark(bankWeek, row.item_id, row.answer, row.correct)
        : row.correct,
    })));
    if (!data || data.length < pageSize) return { rows, error: null };
  }
}
