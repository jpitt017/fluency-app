import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { checkReviewPracticeItem, reviewPracticeItemWeek } from '@/lib/curriculum/review-enrichment';
import { reviewPracticeAnswer } from '@/lib/curriculum/review-practice-answer';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';

const NO_STORE = { 'Cache-Control': 'no-store' };

/**
 * Checker for extra practice items shown inside Review ("Practise this rule"
 * and "Practise this"). Choices and gaps use no AI; a whole sentence that is
 * not proven right or wrong goes to the same AI check as the card. Never changes card scheduling or
 * writes to the database.
 */
export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 503, headers: NO_STORE });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Sign in to practise.' }, { status: 401, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => null)) as { itemId?: unknown; answer?: unknown; again?: unknown } | null;
  if (
    !body ||
    typeof body.itemId !== 'string' ||
    !body.itemId.trim() ||
    typeof body.answer !== 'string' ||
    !body.answer.trim() ||
    body.answer.length > 500
  ) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400, headers: NO_STORE });
  }

  const itemWeek = reviewPracticeItemWeek(body.itemId);
  if (itemWeek === null) {
    return NextResponse.json({ error: 'This practice item is not available.' }, { status: 404, headers: NO_STORE });
  }
  // The reply shows the correct sentence, so the week must be open: the same rule
  // as the weekly exercises. A Review card is no proof, because a learner's own
  // account may add cards to the table.
  const currentWeek = await readStoredCurrentWeek(supabase, user.id);
  if (currentWeek === null) {
    return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503, headers: NO_STORE });
  }
  if (itemWeek > currentWeek) {
    return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403, headers: NO_STORE });
  }

  const result = checkReviewPracticeItem(body.itemId, body.answer);
  if (!result) {
    return NextResponse.json({ error: 'This practice item is not available.' }, { status: 404, headers: NO_STORE });
  }
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 400, headers: NO_STORE });
  }

  const checked = await reviewPracticeAnswer({
    client: supabase,
    itemId: body.itemId.trim(),
    answer: body.answer.trim(),
    marked: result,
    again: body.again === true,
  });
  if ('response' in checked) return checked.response;
  return NextResponse.json(checked.result, { headers: { ...checked.headers, ...NO_STORE } });
}
