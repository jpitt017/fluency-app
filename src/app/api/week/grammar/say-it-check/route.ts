import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';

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
  const week = details.weeks.find((entry) => entry.number === body?.week);
  const check = week?.grammar.sayItChecks.find((entry) => entry.id === body?.id);
  if (!week || !check || typeof body?.answer !== 'string' || !check.options.includes(body.answer)) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week.number > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });
  return NextResponse.json(
    { correct: body.answer === check.answer, correctAnswer: check.answer },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
