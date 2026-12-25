import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { sentenceSupport } from '@/lib/curriculum/week-sentence-support';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Teaching examples are revealed one at a time; marking criteria never leave the
 * server. Week 1 is open to everyone, visitors too. A later week needs a learner
 * who has reached it: the same rule as the weekly exercises.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const week = params.get('week');
  const id = params.get('id');
  const number = params.get('number');
  if (!week || !/^[1-4]$/.test(week) || !id || !/^[12]$/.test(number ?? '')) {
    return NextResponse.json({ error: 'This example is not available.' }, { status: 404 });
  }
  const support = sentenceSupport(Number(week), id);
  const example = support?.examples[Number(number) - 1];
  if (!example) return NextResponse.json({ error: 'This example is not available.' }, { status: 404 });
  if (Number(week) > 1) {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    const currentWeek = client && user ? await readStoredCurrentWeek(client, user.id) : 1;
    if (currentWeek === null) {
      return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503, headers: NO_STORE });
    }
    if (Number(week) > currentWeek) {
      return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403, headers: NO_STORE });
    }
  }
  return NextResponse.json({ example }, { headers: NO_STORE });
}
