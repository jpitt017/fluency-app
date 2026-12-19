import 'server-only';
import { createServerSupabase } from '@/utils/supabase/server';
import { parseDeletionEpoch } from './deletion-epoch.mjs';

export type PageDeletionEpoch = {
  /** The learner's current data generation, read from `profiles` for this render. */
  generation: string;
  /** When the learner's latest deletion finished, or null if they never deleted. */
  completedAt: string | null;
} | null;

/**
 * Read the learner's deletion generation straight from the database for this
 * page render. The week, Practice and Review pages pass it to the browser, so
 * a recording or saved draft always carries the epoch the server knows now —
 * never one remembered in a cookie or in storage from before a deletion on
 * another device. Null when signed out, on the pre-0081 schema, or on error;
 * the browser then falls back to the proxy-refreshed cookie.
 */
export async function loadPageDeletionEpoch(): Promise<PageDeletionEpoch> {
  try {
    const client = await createServerSupabase();
    if (!client) return null;
    const { data: { user } } = await client.auth.getUser();
    if (!user) return null;
    const marker = await client
      .from('profiles')
      .select('data_deletion_generation,data_deletion_completed_at')
      .eq('id', user.id)
      .maybeSingle();
    if (marker.error || !marker.data) return null;
    const epoch = parseDeletionEpoch(`${user.id}.${marker.data.data_deletion_generation}`);
    if (!epoch) return null;
    const completedAt = marker.data.data_deletion_completed_at;
    return { generation: epoch.generation, completedAt: typeof completedAt === 'string' ? completedAt : null };
  } catch {
    return null;
  }
}
