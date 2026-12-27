import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { fixPracticeAttempt } from '@/lib/curriculum/week-practice-fix';
import type { FinishSkill } from '@/lib/curriculum/week-practice-finish';

export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) {
    return NextResponse.json({ error: 'Sign in to check your answer.' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    week?: unknown;
    skill?: unknown;
    id?: unknown;
    answer?: unknown;
  } | null;

  if (
    !body ||
    !Number.isInteger(body.week) ||
    (body.skill !== 'grammar' && body.skill !== 'vocabulary') ||
    typeof body.id !== 'string'
  ) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }

  const admin = createAdminSupabase();
  if (!admin) {
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  const outcome = await fixPracticeAttempt({
    admin,
    client,
    userId: user.id,
    week: body.week as number,
    skill: body.skill as FinishSkill,
    id: body.id,
    answer: body.answer,
  });

  if (!outcome.ok) {
    if ('response' in outcome) return outcome.response;
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }

  return NextResponse.json(outcome.result, { headers: { 'Cache-Control': 'no-store' } });
}
