import { NextResponse } from 'next/server';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { saveInputReflection, type InputReflectionSkill } from '@/lib/curriculum/work-storage';

type Body = { week?: unknown; skill?: unknown; response?: unknown };

/** Save one unmarked reading/listening reflection to the signed-in learner's account. */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to save this reflection.' }, { status: 401 });

  const body = await request.json().catch(() => null) as Body | null;
  if (!body || !Number.isInteger(body.week) || (body.skill !== 'reading' && body.skill !== 'listening') || typeof body.response !== 'string') {
    return NextResponse.json({ error: 'Please check your reflection.' }, { status: 400 });
  }
  const week = body.week as number;
  const skill = body.skill as InputReflectionSkill;
  const response = body.response;
  if (week < 1 || week > 32 || Array.from(response).length > 2000) {
    return NextResponse.json({ error: 'This reflection is outside the allowed length or week range.' }, { status: 400 });
  }

  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });

  const saved = await saveInputReflection(client, user.id, { week, skill, response });
  if (!saved.supported) {
    // The app can roll out before additive migration 0107. Do not claim the
    // reflection was saved; the client displays a clear compatibility status.
    return NextResponse.json({ supported: false, saved: false });
  }
  if (!saved.ok) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  return NextResponse.json({
    supported: true,
    saved: true,
    cleared: !response.trim(),
    updatedAt: saved.updatedAt,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
