import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { createServerSupabase } from '@/utils/supabase/server';
import { checkWeekOpen } from '@/lib/curriculum/week-access';

/**
 * Mark one Say it quick check. It is optional listening practice: nothing is
 * saved and it never counts for the week. The answer stays on the server until
 * the learner has chosen.
 */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to check your answer.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { week?: unknown; id?: unknown; answer?: unknown } | null;
  if (!Number.isInteger(body?.week)) return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  const access = await checkWeekOpen({ client, userId: user.id, week: body?.week as number });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const week = details.weeks.find((entry) => entry.number === body?.week);
  const check = week?.grammar.sayItChecks.find((entry) => entry.id === body?.id);
  if (!week || !check || typeof body?.answer !== 'string' || !check.options.includes(body.answer)) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  return NextResponse.json(
    { correct: body.answer === check.answer, correctAnswer: check.answer },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
