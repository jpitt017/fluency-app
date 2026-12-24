import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPart3ConversationFinished, lastPart3Turns, part3TurnsUsed, projectPart3Conversation } from '@/lib/b1b2/speaking-part3.mjs';
import { deletedRecordings, retentionCutoff } from '@/lib/b1b2/recording-retention.mjs';
import { createServerSupabase } from '@/utils/supabase/server';

export type SavedPart3Conversation = {
  turns: { turnId: string; turnIndex: number; href: string; transcript: string; reply: string; deleted?: boolean }[];
  turnsUsed: number;
  /** This week's Part 3 counts as done, now or in an earlier year. */
  finished: boolean;
  /** The discussion shown in `turns` is finished. */
  shownFinished?: boolean;
};

const EMPTY_PART3_CONVERSATION: SavedPart3Conversation = { turns: [], turnsUsed: 0, finished: false };

/** RLS and explicit owner/week filters apply to both the turns and the finish. */
export async function readPart3Conversation(
  client: SupabaseClient | null,
  userId: string | null,
  week: number,
  /** Progress counts need no look at the audio files. */
  { withAudioState = true }: { withAudioState?: boolean } = {},
): Promise<SavedPart3Conversation> {
  const empty: SavedPart3Conversation = { ...EMPTY_PART3_CONVERSATION };
  if (!client || !userId || !Number.isInteger(week) || week < 1 || week > 32) return empty;
  try {
    const { data, error } = await client.from('speaking_part3_turns')
      .select('id,user_id,week_number,turn_index,status,recording_path,transcript,reply,created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .order('turn_index', { ascending: true });
    // The old schema has no Part 3 table. Fail closed without exposing keys.
    if (error || !data) return empty;
    const projected = projectPart3Conversation(data, userId, week);
    const lastPaths = lastPart3Turns(data, userId, week).map((row) => String(row.recording_path));
    if (!lastPaths.length) return { ...projected, finished: false, shownFinished: false };
    const rowById = new Map(data.map((row) => [String(row.id), row]));
    const deleted = withAudioState
      ? await deletedRecordings(client, projected.turns.map((turn) => ({
        key: turn.turnId,
        path: rowById.get(turn.turnId)?.recording_path ?? '',
        createdAt: rowById.get(turn.turnId)?.created_at,
      })))
      : new Set<string>();
    const turns = projected.turns.map((turn) => (deleted.has(turn.turnId) ? { ...turn, deleted: true } : turn));
    const attempts = await client.from('speaking_attempts')
      .select('audio_path,feedback,status')
      .eq('user_id', userId)
      .eq('week_number', week)
      .in('audio_path', lastPaths)
      .eq('status', 'evaluated')
      .contains('feedback', { partType: 'discuss_and_decide' });
    const finished = !attempts.error && isPart3ConversationFinished(data, attempts.data ?? [], userId, week);
    const shownPath = rowById.get(String(turns.at(-1)?.turnId))?.recording_path;
    return {
      ...projected,
      turns,
      finished,
      shownFinished: finished && (attempts.data ?? []).some((attempt) => attempt.audio_path === shownPath),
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
    return { ...EMPTY_PART3_CONVERSATION };
  }
}

/**
 * The per-week Part 3 turn slots used by this learner. The Labs discussion
 * selector rotates among week-scoped sets, so it needs the server-known cap
 * for alternate weeks too. Only counts cross the Server/Client boundary —
 * transcripts and recording routes stay on the selected conversation path.
 */
export async function readPart3TurnCounts(
  client: SupabaseClient | null,
  userId: string | null,
  weeks: number[],
): Promise<Record<number, number>> {
  const unlocked = [...new Set((weeks ?? []).filter((week) => Number.isInteger(week) && week >= 1 && week <= 32))];
  const counts = Object.fromEntries(unlocked.map((week) => [week, 0]));
  if (!client || !userId || unlocked.length === 0) return counts;
  try {
    const { data, error } = await client.from('speaking_part3_turns')
      .select('week_number,created_at')
      .eq('user_id', userId)
      .in('week_number', unlocked)
      .gte('created_at', retentionCutoff().toISOString());
    if (error || !data) return counts;
    const rows = data as { week_number: number; created_at: string }[];
    for (const week of unlocked) counts[week] = part3TurnsUsed(rows.filter((row) => Number(row.week_number) === week));
    return counts;
  } catch (error) {
    console.error('[speaking-part3] Could not load turn counts:', error);
    return counts;
  }
}

export async function loadPart3TurnCounts(weeks: number[]): Promise<Record<number, number>> {
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    return readPart3TurnCounts(client, user?.id ?? null, weeks);
  } catch {
    return Object.fromEntries((weeks ?? []).map((week) => [week, 0]));
  }
}

type Part3LabState = {
  conversationsByWeek: Record<number, SavedPart3Conversation>;
  turnsUsedByWeek: Record<number, number>;
};

function validPart3Weeks(weeks: number[]) {
  return [...new Set((weeks ?? []).filter((week) => Number.isInteger(week) && week >= 1 && week <= 32))];
}

/**
 * Load the Lab's per-week caps, plus restored conversations for the four
 * authored sets that are unchanged from their week-page tasks. For weeks 5–32
 * the old Lab set was generic and has changed, so only the cap is loaded; its
 * old transcript is never shown under the new options.
 */
export async function readPart3LabState(
  client: SupabaseClient | null,
  userId: string | null,
  weeks: number[],
): Promise<Part3LabState> {
  const unlocked = validPart3Weeks(weeks);
  const [turnsUsedByWeek, conversationEntries] = await Promise.all([
    readPart3TurnCounts(client, userId, unlocked),
    Promise.all(unlocked.filter((week) => week <= 4).map(async (week) => [
      week,
      await readPart3Conversation(client, userId, week),
    ] as const)),
  ]);
  return { turnsUsedByWeek, conversationsByWeek: Object.fromEntries(conversationEntries) };
}

export async function loadPart3LabState(weeks: number[]): Promise<Part3LabState> {
  const unlocked = validPart3Weeks(weeks);
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    return readPart3LabState(client, user?.id ?? null, unlocked);
  } catch {
    return {
      turnsUsedByWeek: Object.fromEntries(unlocked.map((week) => [week, 0])),
      conversationsByWeek: Object.fromEntries(unlocked.filter((week) => week <= 4).map((week) => [week, { ...EMPTY_PART3_CONVERSATION }])),
    };
  }
}
