import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { readStoredProgress } from './stored-current-week';
import { canViewWeek, isLearnerVisibleWeek } from './week-content-status.mjs';

export const WEEK_NOT_OPEN = 'This week is not open yet.';

export type WeekAccess =
  | { ok: true; currentWeek: number | null }
  | { ok: false; status: 403 | 503; error: string };

const closed: WeekAccess = { ok: false, status: 403, error: WEEK_NOT_OPEN };

/**
 * May this person use this week? The one check for every API route that takes a
 * week or returns a week's content. Call it before any content lookup, AI
 * check or save, so that a refusal costs and changes nothing.
 *
 * - The learner has reached the week, and the week is published (pilot or
 *   ready). Teachers and admins also need to have reached it, but
 *   canViewWeek() lets them use a draft week, as it does on the pages.
 * - A visitor who is not signed in counts as a Week 1 learner.
 * - `practice` is for places that are open to everyone for every published
 *   week, such as the topics in Practice: there the week only has to be
 *   published. A published week is then allowed without reading the database.
 *
 * tests/unit/week-access-routes.test.mjs fails if a route is added without it.
 */
export async function checkWeekOpen({ client, userId, week, practice = false }: {
  client: SupabaseClient | null;
  userId: string | null | undefined;
  week: number;
  practice?: boolean;
}): Promise<WeekAccess> {
  if (!Number.isInteger(week) || week < 1 || week > 32) return closed;
  if (practice && isLearnerVisibleWeek(week)) return { ok: true, currentWeek: null };
  const progress = client && userId
    ? await readStoredProgress(client, userId)
    : { currentWeek: 1, role: null };
  if (!progress) return { ok: false, status: 503, error: 'Could not check your progress.' };
  const reached = practice || week <= progress.currentWeek;
  return reached && canViewWeek(progress.role, week) ? { ok: true, currentWeek: progress.currentWeek } : closed;
}
