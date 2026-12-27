import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { sentenceSupport } from '@/lib/curriculum/week-sentence-support';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Teaching examples are revealed one at a time; marking criteria never leave the
 * server. Week 1 is open to everyone, visitors too, and needs no database. A
 * later week needs a learner who has reached it: the same rule as the weekly
 * exercises.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const week = params.get('week');
  const id = params.get('id');
  const number = params.get('number');
  if (!week || !/^(?:[1-9]|[12][0-9]|3[0-2])$/.test(week) || !id || !/^[12]$/.test(number ?? '')) {
    return NextResponse.json({ error: 'This example is not available.' }, { status: 404 });
  }
  const weekNumber = Number(week);
  const client = weekNumber > 1 ? await createServerSupabase() : null;
  const user = client ? (await client.auth.getUser()).data.user : null;
  const access = await checkWeekOpen({ client, userId: user?.id, week: weekNumber });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  const support = sentenceSupport(weekNumber, id);
  const example = support?.examples[Number(number) - 1];
  if (!example) return NextResponse.json({ error: 'This example is not available.' }, { status: 404 });
  return NextResponse.json({ example }, { headers: NO_STORE });
}
