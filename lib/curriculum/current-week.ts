import 'server-only';
import { cookies } from 'next/headers';
import { createServerSupabase } from '@/utils/supabase/server';
import { learnerWeekFromParam } from './syllabus';
import { readStoredProgress } from './stored-current-week';
import { placementStartWeek } from './placement-start.mjs';
import { clampToLearnerVisibleWeek, isStaffRole } from './week-content-status.mjs';

/** Signed-in progress is authoritative; the browser cookie is only for visitors. */
export async function currentLearnerWeek(): Promise<number> {
  const client = await createServerSupabase();
  if (client) {
    const { data: { user }, error: authError } = await client.auth.getUser();
    if (authError && authError.name !== 'AuthSessionMissingError') {
      console.error('[week] Could not verify user:', authError.message);
      return 1;
    }
    if (user) {
      const stored = await readStoredProgress(client, user.id);
      const week = stored?.currentWeek ?? 1;
      if (isStaffRole(stored?.role)) return learnerWeekFromParam(String(week));
      // Old Stage 2 profiles may still contain Week 17 from the former
      // placement rule. Keep them at Week 1 until that recommended week is
      // actually ready; other stale values are clamped to learner-visible content.
      if (stored?.band === 'Stage 2' && placementStartWeek('stage2') === 1 && week >= 17) return 1;
      return clampToLearnerVisibleWeek(learnerWeekFromParam(String(week)));
    }
  }
  return clampToLearnerVisibleWeek(learnerWeekFromParam((await cookies()).get('learner_week')?.value));
}
