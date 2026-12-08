import type { SupabaseClient } from '@supabase/supabase-js';

/** Read the last visit's computed progress without locking or recomputing it. */
export async function readStoredProgress(
  client: SupabaseClient,
  userId: string,
): Promise<{ currentWeek: number; band: string | null; role: string | null } | null> {
  try {
    const { data, error } = await client.from('profiles')
      .select('current_week,placement_result,role').eq('id', userId).maybeSingle();
    if (error || !data || !Number.isInteger(data.current_week)) return null;
    const week = Number(data.current_week);
    if (week < 1 || week > 32) return null;
    const placement = data.placement_result as { band?: unknown } | null;
    return {
      currentWeek: week,
      band: typeof placement?.band === 'string' ? placement.band : null,
      role: typeof data.role === 'string' ? data.role : null,
    };
  } catch {
    return null;
  }
}

/** Read only the computed week for server routes that do not need placement details. */
export async function readStoredCurrentWeek(client: SupabaseClient, userId: string): Promise<number | null> {
  return (await readStoredProgress(client, userId))?.currentWeek ?? null;
}
