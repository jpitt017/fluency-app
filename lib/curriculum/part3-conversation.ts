import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPart3ConversationFinished, lastPart3Turns, part3TurnSource, part3TurnsUsed, projectPart3Conversation, readPart3Turns, readPart3TurnsWithSource, type Part3Source } from '@/lib/b1b2/speaking-part3.mjs';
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

/**
 * RLS and explicit owner/week filters apply to both the turns and the finish.
 * From Week 5 the week page and the Labs each have their own conversation.
 */
export async function readPart3Conversation(
  client: SupabaseClient | null,
  userId: string | null,
  week: number,
  /** Progress counts need no look at the audio files. */
  { withAudioState = true, source = 'week' }: { withAudioState?: boolean; source?: Part3Source } = {},
): Promise<SavedPart3Conversation> {
  const empty: SavedPart3Conversation = { ...EMPTY_PART3_CONVERSATION };
  if (!client || !userId || !Number.isInteger(week) || week < 1 || week > 32) return empty;
  try {
    const { data, error } = await readPart3Turns(week, source, (ofSource) => ofSource(client.from('speaking_part3_turns')
      .select('id,user_id,week_number,turn_index,status,recording_path,transcript,reply,created_at')
      .eq('user_id', userId)
      .eq('week_number', week))
      .order('turn_index', { ascending: true }));
    // The old schema has no Part 3 table. Fail closed without exposing keys.
    if (error || !data) return empty;
    const projected = projectPart3Conversation(data, userId, week);
    const lastPaths = lastPart3Turns(data, userId, week).map((row) => String(row.recording_path));
    if (!lastPaths.length) return { ...projected, finished: false, shownFinished: false };
    const rowById = new Map((data as { id: string; recording_path: string; created_at: string }[]).map((row) => [String(row.id), row]));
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
 * The per-week Part 3 turn slots used by this learner in the Labs. The Labs discussion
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
    const { data, error } = await readPart3TurnsWithSource((sourceColumn) => client.from('speaking_part3_turns')
      .select(`week_number,created_at${sourceColumn}`)
      .eq('user_id', userId)
      .in('week_number', unlocked)
      .gte('created_at', retentionCutoff().toISOString()));
    if (error || !data) return counts;
    // From Week 5 the turns of the week page do not use the Labs limit.
    const rows = (data as unknown as { week_number: number; created_at: string; source?: string | null }[])
      .filter((row) => [undefined, 'labs'].includes(part3TurnSource(row) as undefined | 'labs'));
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
      await readPart3Conversation(client, userId, week, { source: 'labs' }),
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
