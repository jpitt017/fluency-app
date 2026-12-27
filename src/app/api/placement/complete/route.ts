import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { createServerSupabase } from '@/utils/supabase/server';

const BANDS = new Set(['Foundation', 'Stage 1', 'Stage 2']);

/** Persist placement and reset the computed start week through the server role. */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const { data: { user }, error: authError } = client
    ? await client.auth.getUser()
    : { data: { user: null }, error: null };
  if (!client || authError || !user) {
    return NextResponse.json({ error: 'Sign in to save your level test result.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }

  const body = await request.json().catch(() => null) as {
    score?: unknown;
    total?: unknown;
    writing_score?: unknown;
    band?: unknown;
  } | null;
  if (
    !body
    || !Number.isInteger(body.score)
    || Number(body.score) < 0
    || Number(body.score) > 24
    || body.total !== 24
    || (body.writing_score !== null && (typeof body.writing_score !== 'number' || !Number.isFinite(body.writing_score)))
    || typeof body.band !== 'string'
    || !BANDS.has(body.band)
  ) {
    return NextResponse.json({ error: 'We could not read your level test result. Please try again.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  const admin = createAdminSupabase();
  if (!admin) {
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const { error } = await admin.from('profiles').update({
    onboarding_completed: true,
    placement_result: {
      score: body.score,
      total: 24,
      writing_score: body.writing_score,
      band: body.band,
      completed_at: new Date().toISOString(),
    },
    // The placement UI resolves the learner's first accessible course week.
    // Service role is required because the database protects this computed field.
    current_week: 1,
  }).eq('id', user.id);

  if (error) {
    console.error('[placement] Could not save result:', error.message);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.json({ saved: true, currentWeek: 1 }, { headers: { 'Cache-Control': 'no-store' } });
}
