import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { scheduleFsrsReview, type ReviewGrade } from '@/lib/b1b2/fsrs';
import { recordReviewTime } from '@/lib/curriculum/extra-words.mjs';
import { isMissingFunction, reviewSchemaSupports0070 } from '@/lib/b1b2/schema-compat.mjs';

/**
 * Grade one Review card.
 *
 * The schedule itself is decided in `lib/b1b2/fsrs.ts` and the card is written
 * through `apply_review_grade()`, which reuses `apply_fsrs_review()` so the XP,
 * the history row and the daily-cap stamp keep one implementation.
 *
 * `seconds` is how long the card took, as measured by the page. It is stored on
 * the card row, so "Delete my data" removes it with the card.
 */
const ReviewRequestSchema = z.object({
  cardId: z.string().uuid(),
  cardType: z.enum(['vocab', 'error', 'extra']).default('vocab'),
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
    const table = cardType === 'error' ? 'error_review_cards' : cardType === 'extra' ? 'learner_extra_words' : 'vocab_cards';

    // 0080 has apply_fsrs_review but neither apply_review_grade nor the new
    // columns. A rolling deployment can serve this app against that schema, so
    // the grade has to keep working there: the same FSRS state is written, only
    // the one-more check, "finished" and the per-card seconds are unavailable.
    // Extra words (0109) came later, so their table always has these columns.
    const hasReviewSchedule = cardType === 'extra' || await reviewSchemaSupports0070(supabase);
    const { data: cardRow, error: fetchError } = await supabase
      .from(table)
      // The cast is type-only: the select string depends on the schema at
      // runtime, and the client's generated types need a literal.
      .select(
        ('id, due_at, interval_days, stability, difficulty, fsrs_state, learning_steps, reps, lapses, last_review_at'
          + (hasReviewSchedule ? ', check_due_at, finished_at' : '')) as '*',
      )
      .eq('id', cardId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchError || !cardRow) {
      if (fetchError) console.error('[review] could not read card:', fetchError.message);
      return NextResponse.json({ error: 'We could not find your card. Please try again.' }, { status: 404 });
    }

    const nextFsrs = scheduleFsrsReview(cardRow, grade as ReviewGrade);

    /**
     * The old schema's own function. It stamps the history row, the XP and the
     * daily-cap date exactly as before; 0070's additions simply do not exist,
     * so nothing can be finished and nothing is on a one-more check.
     */
    const applyOnOldSchema = async () => {
      const { error } = await supabase.rpc('apply_fsrs_review', {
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
      });
      if (error) {
        console.error('[review] could not save on the old schema:', error.message);
        return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 500 });
      }
      await recordReviewTime(supabase, seconds);
      return NextResponse.json({ fsrs: nextFsrs, finished: false, repeatInSession: nextFsrs.repeat_in_session });
    };

    if (cardType === 'extra') {
      const { data: saved, error } = await supabase.rpc('apply_extra_word_review', {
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
      });
      if (error) {
        console.error('[review] could not save an extra word:', error.message);
        return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 500 });
      }
      await recordReviewTime(supabase, seconds);
      return NextResponse.json({
        ...(saved as Record<string, unknown>), fsrs: nextFsrs, finished: nextFsrs.finished, repeatInSession: nextFsrs.repeat_in_session,
      });
    }

    if (!hasReviewSchedule) return applyOnOldSchema();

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
      // The columns exist but the wrapper does not: an odd but possible order of
      // a rolling migration. The old function still schedules the card.
      if (isMissingFunction(rpcError)) return applyOnOldSchema();
      console.error('[review] could not save:', rpcError.message);
      return NextResponse.json({ error: 'We could not check your answer. Please try again.' }, { status: 500 });
    }

    await recordReviewTime(supabase, seconds);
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
