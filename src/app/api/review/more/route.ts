import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { loadReviewQueue, loadTomorrowCount } from '@/lib/b1b2/data';
import { PRACTISE_ANYWAY_CARDS } from '@/lib/b1b2/review-queue.mjs';

/**
 * "Review more": the cards the daily cap held back.
 *
 * The cap is a server decision, so lifting it cannot be a browser flag. This
 * route returns the rest of today's queue and changes nothing in the database:
 * it is the learner choosing to keep going, not a change to their schedule.
 * Tomorrow's allowance is unaffected, because the count only moves when a card
 * is actually graded.
 *
 * With `{ "ahead": true }` it returns the next few cards that are not due yet
 * ("Practise anyway", 7.64). GET returns how many cards are waiting tomorrow.
 */
export async function GET() {
  const count = await loadTomorrowCount();
  if (count === null) return NextResponse.json({ error: 'We could not load your cards. Please try again.' }, { status: 503 });
  return NextResponse.json({ tomorrow: count }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { ahead?: unknown } | null;
  const supabase = await createServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Review is not available right now.' }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to review.' }, { status: 401 });
  }

  const { signedIn, queue, totalDue } = await loadReviewQueue(
    body?.ahead === true ? { ahead: PRACTISE_ANYWAY_CARDS } : { ignoreCap: true },
  );
  if (!signedIn) {
    return NextResponse.json({ error: 'Sign in to review.' }, { status: 401 });
  }

  // Everything still due, not just the capped slice.
  return NextResponse.json(
    { cards: queue.cards, total: totalDue },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
