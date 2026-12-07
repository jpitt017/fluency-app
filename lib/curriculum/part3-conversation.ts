import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPart3ConversationFinished, projectPart3Conversation } from '@/lib/b1b2/speaking-part3.mjs';
import { createServerSupabase } from '@/utils/supabase/server';

export type SavedPart3Conversation = {
  turns: { turnId: string; turnIndex: number; href: string; transcript: string; reply: string }[];
  turnsUsed: number;
  finished: boolean;
};

/** RLS and explicit owner/week filters apply to both the turns and the finish. */
export async function readPart3Conversation(
  client: SupabaseClient | null,
  userId: string | null,
  week: number,
): Promise<SavedPart3Conversation> {
  const empty: SavedPart3Conversation = { turns: [], turnsUsed: 0, finished: false };
  if (!client || !userId || !Number.isInteger(week) || week < 1 || week > 32) return empty;
  try {
    const { data, error } = await client.from('speaking_part3_turns')
      .select('id,user_id,week_number,turn_index,status,recording_path,transcript,reply')
      .eq('user_id', userId)
      .eq('week_number', week)
      .order('turn_index', { ascending: true });
    // The old schema has no Part 3 table. Fail closed without exposing keys.
    if (error || !data) return empty;
    const projected = projectPart3Conversation(data, userId, week);
    const lastTurn = projected.turns.at(-1);
    const lastRow = data.find((row) => row.id === lastTurn?.turnId);
    if (!lastRow) return { ...projected, finished: false };
    const attempts = await client.from('speaking_attempts')
      .select('audio_path,feedback,status')
      .eq('user_id', userId)
      .eq('week_number', week)
      .eq('audio_path', lastRow.recording_path)
      .eq('status', 'evaluated')
      .contains('feedback', { partType: 'discuss_and_decide' })
      .limit(1);
    return {
      ...projected,
      finished: !attempts.error && isPart3ConversationFinished(data, attempts.data ?? [], userId, week),
    };
  } catch (error) {
    console.error('[speaking-part3] Could not load saved conversation:', error);
    return empty;
  }
}

export async function loadPart3Conversation(week: number): Promise<SavedPart3Conversation> {
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    return readPart3Conversation(client, user?.id ?? null, week);
  } catch {
    return { turns: [], turnsUsed: 0, finished: false };
  }
}
