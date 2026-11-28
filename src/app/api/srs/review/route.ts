import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { scheduleFsrsReview, type ReviewGrade } from '@/lib/b1b2/fsrs';

/**
 * Grade one Review card.
 *
 * The schedule itself is decided in `lib/b1b2/fsrs.ts` (Good = one more check
 * in a week, Easy = finished, Again/Hard = tomorrow) and the card is written
 * through `apply_review_grade()`, which reuses `apply_fsrs_review()` so the XP,
 * the history row and the daily-cap stamp keep one implementation.
 *
 * `seconds` is how long the card took, as measured by the page. It is stored on
 * the card row, so "Delete my data" removes it with the card.
 */
const ReviewRequestSchema = z.object({
  cardId: z.string().uuid(),
  cardType: z.enum(['vocab', 'error']).default('vocab'),
  grade: z.enum(['again', 'hard', 'good', 'easy']),
  /** Wall-clock seconds on this card. Bounded here and again in the function. */
  seconds: z.number().finite().min(0).max(3600).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabase();
    if (!supabase) {
      console.error('[review] database client is not configured');
      return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 503 });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Sign in to save your review.' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = ReviewRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 400 });
    }

    const { cardId, cardType, grade, seconds } = parsed.data;
    const table = cardType === 'error' ? 'error_review_cards' : 'vocab_cards';

    const { data: cardRow, error: fetchError } = await supabase
      .from(table)
      .select('id, due_at, interval_days, stability, difficulty, fsrs_state, learning_steps, reps, lapses, last_review_at, check_due_at, finished_at')
      .eq('id', cardId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchError || !cardRow) {
      if (fetchError) console.error('[review] could not read card:', fetchError.message);
      return NextResponse.json({ error: 'We could not find your card. Please try again.' }, { status: 404 });
    }

    const nextFsrs = scheduleFsrsReview(cardRow, grade as ReviewGrade);

    const { data: applied, error: rpcError } = await supabase.rpc('apply_review_grade', {
      p_card_type: cardType,
      p_card_id: cardId,
      p_grade: grade,
      p_due_at: nextFsrs.due_at,
      p_interval_days: nextFsrs.interval_days,
      p_stability: nextFsrs.stability,
      p_difficulty: nextFsrs.difficulty,
      p_fsrs_state: nextFsrs.fsrs_state,
      p_learning_steps: nextFsrs.learning_steps,
      p_reps: nextFsrs.reps,
      p_lapses: nextFsrs.lapses,
      p_check_due_at: nextFsrs.check_due_at,
      p_finished: nextFsrs.finished,
      p_seconds: seconds ?? null,
    });

    if (rpcError) {
      console.error('[review] could not save:', rpcError.message);
      return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 500 });
    }

    return NextResponse.json({
      ...(applied as Record<string, unknown>),
      fsrs: nextFsrs,
      // The page uses these to decide whether to drop the card or bring it
      // back later in the same sitting.
      finished: nextFsrs.finished,
      repeatInSession: nextFsrs.repeat_in_session,
    });
  } catch (err: unknown) {
    console.error('[review] could not save:', err);
    return NextResponse.json(
      { error: 'We could not check your answer. Please try again.' },
      { status: 500 },
    );
  }
}
