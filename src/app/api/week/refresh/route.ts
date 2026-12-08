import { NextResponse } from 'next/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { createServerSupabase } from '@/utils/supabase/server';
import { currentWeekFromSubmissions, placementStartWeek } from '@/lib/curriculum/placement-start.mjs';
import { clampToLearnerVisibleWeek, isStaffRole, lastLearnerVisibleWeek } from '@/lib/curriculum/week-content-status.mjs';

/** Explicit page-visit refresh. It is never invoked during an RSC prefetch. */
export async function POST() {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) {
    return NextResponse.json({ error: 'Sign in to refresh progress.' }, {
      status: 401,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  // The existing database RPC starts Stage 2 placements at Week 17. While that
  // week is not ready, compute the sequential pilot progress from saved work
  // instead; calling the RPC would move learners into draft content.
  const { data: profile, error: profileError } = await client.from('profiles')
    .select('current_week,placement_result,role').eq('id', user.id).maybeSingle();
  if (profileError) {
    console.error('[week] Could not read placement before refresh:', profileError.message);
    return NextResponse.json({ currentWeek: 1 }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const placementResult = profile?.placement_result as { band?: string } | null;
  const currentWeek = Number.isInteger(profile?.current_week) ? Number(profile?.current_week) : 1;
  const pilotStart = placementStartWeek(placementResult?.band === 'Stage 2' ? 'stage2' : 'stage1');
  const staff = isStaffRole(typeof profile?.role === 'string' ? profile.role : null);

  if (!staff && placementResult?.band === 'Stage 2' && pilotStart === 1) {
    const admin = createAdminSupabase();
    if (!admin) {
      const safeCurrentWeek = currentWeek >= 17 ? 1 : clampToLearnerVisibleWeek(currentWeek);
      return NextResponse.json({ currentWeek: safeCurrentWeek }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [outputs, inputs] = await Promise.all([
      admin.from('week_output_submissions').select('week_number,skill').eq('user_id', user.id),
      admin.from('week_input_submissions').select('week_number,skill').eq('user_id', user.id),
    ]);
    if (outputs.error || inputs.error) {
      console.error('[week] Could not read pilot progress:', outputs.error?.message ?? inputs.error?.message);
      const safeCurrentWeek = currentWeek >= 17 ? 1 : clampToLearnerVisibleWeek(currentWeek);
      return NextResponse.json({ currentWeek: safeCurrentWeek }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const calculatedWeek = currentWeekFromSubmissions(
      outputs.data ?? [], inputs.data ?? [], lastLearnerVisibleWeek(),
    );
    const { error } = await admin.from('profiles').update({ current_week: calculatedWeek }).eq('id', user.id);
    if (error) console.error('[week] Could not save pilot progress:', error.message);
    return NextResponse.json({ currentWeek: calculatedWeek }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const { data, error } = await client.rpc('refresh_current_week');
  if (error || !Number.isInteger(data)) {
    console.error('[week] Could not refresh visit progress:', error?.message ?? 'invalid response');
    return NextResponse.json({ error: 'Could not refresh progress.' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  const learnerSafeWeek = staff ? Number(data) : clampToLearnerVisibleWeek(Number(data));
  return NextResponse.json({ currentWeek: learnerSafeWeek }, { headers: { 'Cache-Control': 'no-store' } });
}
