import { NextResponse } from 'next/server';
import { markParticipleAnswer, PARTICIPLE_CARD_TYPES } from '@/lib/curriculum/participle-practice.mjs';
import type { ParticipleCardType } from '@/lib/curriculum/participle-practice.mjs';
import { ensureParticipleReviewCard } from '@/lib/curriculum/participle-review-card.mjs';
import { markParticipleFix } from '@/lib/curriculum/participle-open-answer';
import { participleFor } from '@/lib/curriculum/past-participles.mjs';
import { isCourseWeek } from '@/lib/curriculum/course-weeks.mjs';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';

/**
 * Mark one participle answer on the server, for the grammar "Participle
 * check" and Labs "Verb forms" alike.
 *
 * The browser sends only the verb, the card type and the learner's answer;
 * the accepted forms, the feedback templates and the reveal all stay here.
 * Choose is final on the first check; gap fill and fix it get two tries
 * (see markParticipleAnswer). A fix has more than one right answer, so one
 * the word rules cannot decide goes to the shared AI check (markParticipleFix).
 *
 * Signed-in learners get each check saved like any other grammar attempt
 * (the existing table — no new schema), and a final wrong answer
 * creates the verb's one Review card, capped at three new cards per
 * session. Signed-out learners can still practise in Labs: the mark is
 * returned but nothing is saved.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    base?: unknown;
    type?: unknown;
    answer?: unknown;
    attempt?: unknown;
    week?: unknown;
    source?: unknown;
    sessionNewCards?: unknown;
    again?: unknown;
  } | null;

  const entry = typeof body?.base === 'string' ? participleFor(body.base) : null;
  const type: ParticipleCardType | null = typeof body?.type === 'string'
    && (PARTICIPLE_CARD_TYPES as readonly string[]).includes(body.type)
    ? (body.type as ParticipleCardType)
    : null;
  const answer = typeof body?.answer === 'string' ? body.answer.trim() : '';
  if (!body || !entry || !type || !answer || answer.length > 500) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const attempt = Number.isInteger(body.attempt) ? Math.min(3, Math.max(1, Number(body.attempt))) : 1;
  const week = Number.isInteger(body.week) ? Number(body.week) : null;
  const sessionNewCards = Number.isInteger(body.sessionNewCards)
    ? Math.max(0, Number(body.sessionNewCards))
    : 0;

  let client: Awaited<ReturnType<typeof createServerSupabase>> = null;
  let user: { id: string } | null = null;
  try {
    client = await createServerSupabase();
    user = client ? (await client.auth.getUser()).data.user : null;
  } catch (err) {
    // Labs works signed out too: the mark does not need an account.
    console.error('[participle] could not read the sign-in:', err);
  }

  // The answer is saved with its week, so the week has to be open. Practice
  // ("labs") is for everyone, and only needs a published week.
  if (week !== null) {
    const access = await checkWeekOpen({ client, userId: user?.id, week, practice: body.source === 'labs' });
    if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  }

  let result = markParticipleAnswer(entry, type, answer, attempt);
  let headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (type === 'fix' && !result.correct) {
    const checked = await markParticipleFix({ client: user ? client : null, entry, answer, attempt, again: body.again === true });
    if ('response' in checked) return checked.response;
    headers = { ...checked.headers, ...headers };
    // Not a mark and not a try: nothing to save, and no Review card.
    if ('notice' in checked) return NextResponse.json({ notice: checked.notice }, { headers });
    result = checked.mark;
  }

  let saved = false;
  let cardCreated = false;
  let cardExisting = false;
  try {
    const admin = user ? createAdminSupabase() : null;
    if (user && admin) {
      // Labs practice without a week is marked, but not stored here. A week has
      // passed checkWeekOpen() above, so a closed week never gets this far.
      if (isCourseWeek(week)) {
        const { error } = await admin.from('week_grammar_attempts').insert({
          user_id: user.id,
          week_number: week,
          item_id: `pp-${entry.base}-${type[0]}`,
          answer,
          correct: result.correct,
        });
        saved = !error;
        if (error) console.error('[participle] could not save the attempt:', error.message);
      }
      if (!result.correct && result.final) {
        const outcome = await ensureParticipleReviewCard(admin, user.id, entry, {
          newCardsInSession: sessionNewCards,
          answer,
        });
        cardCreated = outcome.created;
        cardExisting = outcome.existing;
        if (outcome.error) {
          console.error('[participle] could not add the verb to Review:', outcome.error.message);
        }
      }
    }
  } catch (err) {
    // Marking is deterministic and already done; a save failure must not
    // turn a correct mark into an error the learner has to retry.
    console.error('[participle] save failed:', err);
  }

  return NextResponse.json(
    { ...result, saved, cardCreated, cardExisting },
    { headers },
  );
}
