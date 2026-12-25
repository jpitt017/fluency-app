import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { createServerSupabase } from '@/utils/supabase/server';
import { weeklyWritingState } from './week-done.mjs';

type Skill = 'speaking' | 'writing';

const MIN_WRITING_WORDS = 120;

/** The lowest number of words the weekly writing task asks for. */
export function weeklyWritingMinimum(weekNumber: number): number {
  return Number(details.weeks.find((entry) => entry.number === weekNumber)?.writing.words?.[0]) || MIN_WRITING_WORDS;
}

export function modelFor(weekNumber: number, skill: Skill): string | null {
  const week = details.weeks.find((entry) => entry.number === weekNumber);
  return (skill === 'speaking' ? week?.speaking.model : week?.writing.modelAnswer) || null;
}

/**
 * Is a saved text of this week long enough to count? The text is read back from
 * the learner's own saved rows, so the browser cannot say how long it was.
 */
async function writingCounts(admin: NonNullable<ReturnType<typeof createAdminSupabase>>, userId: string, week: number): Promise<boolean> {
  const [texts, marker] = await Promise.all([
    admin.from('writing_submissions').select('body,week_number')
      .eq('user_id', userId).eq('week_number', week).eq('status', 'evaluated')
      .order('created_at', { ascending: false }).limit(50),
    admin.from('week_output_submissions').select('skill')
      .eq('user_id', userId).eq('week_number', week).eq('skill', 'writing').limit(1),
  ]);
  if (texts.error || marker.error) throw texts.error ?? marker.error;
  return weeklyWritingState(texts.data ?? [], week, {
    minWords: weeklyWritingMinimum(week), marked: (marker.data ?? []).length > 0,
  }).done;
}

/**
 * Called only after an authenticated, successfully evaluated submission. Null
 * when the task was not recorded: a weekly text counts from half of the
 * minimum number of words.
 */
export async function recordWeekSubmission(userId: string, weekNumber: unknown, skill: Skill): Promise<string | null> {
  if (!Number.isInteger(weekNumber)) return null;
  const week = weekNumber as number;
  const model = modelFor(week, skill);
  if (!model) return null;
  try {
    const admin = createAdminSupabase();
    if (!admin) {
      console.error('[week] Could not record submission: admin client is not configured');
      return null;
    }
    if (skill === 'writing' && !await writingCounts(admin, userId, week)) return null;
    const { error } = await admin.from('week_output_submissions').upsert(
      { user_id: userId, week_number: week, skill },
      { onConflict: 'user_id,week_number,skill', ignoreDuplicates: true },
    );
    if (error) {
      console.error('[week] Failed to record submission:', error);
      return null;
    }
  } catch (error) {
    console.error('[week] Failed to record submission:', error);
    return null;
  }
  // Progress is recomputed by the next explicit page visit, never on task POSTs.
  return model;
}

/** Read models only for the authenticated learner's previously submitted tasks. */
export async function loadUnlockedModels(week: number): Promise<{ speaking: string | null; writing: string | null }> {
  const locked = { speaking: null, writing: null };
  const client = await createServerSupabase();
  if (!client) return locked;
  const { data: { user } } = await client.auth.getUser();
  if (!user) return locked;
  const { data, error } = await client.from('week_output_submissions').select('skill').eq('user_id', user.id).eq('week_number', week);
  if (error || !data) return locked;
  return {
    speaking: data.some((row) => row.skill === 'speaking') ? modelFor(week, 'speaking') : null,
    writing: data.some((row) => row.skill === 'writing') ? modelFor(week, 'writing') : null,
  };
}

/**
 * Which output skills have a saved submission for this week. This is the
 * week overview's "done" signal for the writing task (the speaking task reads
 * its own saved recordings), so it reports the saved rows themselves and does
 * not depend on a model answer being authored.
 */
export async function loadWeekOutputSubmissions(week: number): Promise<{ speaking: boolean; writing: boolean }> {
  const done = { speaking: false, writing: false };
  const client = await createServerSupabase();
  if (!client) return done;
  const { data: { user } } = await client.auth.getUser();
  if (!user) return done;
  const { data, error } = await client.from('week_output_submissions').select('skill').eq('user_id', user.id).eq('week_number', week);
  if (error || !data) return done;
  return {
    speaking: data.some((row) => row.skill === 'speaking'),
    writing: data.some((row) => row.skill === 'writing'),
  };
}
