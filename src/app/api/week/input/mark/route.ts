import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import reasons from '@/lib/curriculum/input-reasons.json';
import { markInputAnswer } from '@/lib/curriculum/input-marking.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { inputReviewCard } from '@/lib/curriculum/week-practice-review.mjs';
import { currentInputRows, inputAnswerKey, isFinalInputAttempt } from '@/lib/curriculum/input-attempts.mjs';
import { inputFeedback } from '@/lib/curriculum/input-feedback.mjs';

type Skill = 'reading' | 'listening';
type Item = {
  id: string;
  step: string;
  question: string;
  options: string[];
  key: string;
  reason?: string;
  hint?: string;
  whyNot?: Record<string, string>;
};
type AttemptRow = {
  answer?: string;
  correct?: boolean;
  created_at?: string;
  updated_at?: string;
};

const MAX_TRIES = 2;

/**
 * A wrong final try, or a first wrong typed try that becomes right with help,
 * leaves something to practise. A duplicate card is success too: it is already
 * in Review. This must never fail the learner's checked answer.
 */
async function addInputReviewCard({
  admin,
  userId,
  question,
  sourceLine,
  reason,
  skill,
  week,
}: {
  admin: ReturnType<typeof createAdminSupabase>;
  userId: string;
  question: Item;
  sourceLine: string | null;
  reason: string | null;
  skill: Skill;
  week: number;
}): Promise<boolean> {
  try {
    if (!admin) return false;
    const card = inputReviewCard({
      userId,
      question,
      sourceSentence: sourceLine,
      reason,
      skill,
      week,
    });
    if (!card) return false;
    const table = admin.from('error_review_cards');
    if (!table || typeof table.insert !== 'function') return false;
    const { error } = await table.insert(card);
    if (error && error.code !== '23505') {
      console.error('[input] Could not add Review card:', error.message);
      return false;
    }
    return !error;
  } catch (error) {
    console.error('[input] Could not add Review card:', error instanceof Error ? error.message : error);
    return false;
  }
}

/**
 * Mark one reading or listening answer.
 *
 * Typed gaps have two tries: the first wrong check returns only a retry
 * instruction, and the second returns the answer and teaching. Choice
 * questions keep their one-check feedback, so a saved choice is a finished
 * answer straight away. Every check is still saved.
 */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to check your answers.' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { week?: unknown; skill?: unknown; id?: unknown; answer?: unknown } | null;
  if (
    !body ||
    !Number.isInteger(body.week) ||
    (body.skill !== 'reading' && body.skill !== 'listening') ||
    typeof body.id !== 'string' ||
    typeof body.answer !== 'string'
  ) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }

  const skill = body.skill as Skill;
  const weekNumber = body.week as number;
  const weekQuestions = details[skill].weeks.find((week) => week.week === weekNumber)?.questions as Item[] | undefined;
  const item = weekQuestions?.find((entry) => entry.id === body.id);
  if (!weekQuestions || !item) return NextResponse.json({ error: 'This question is not available.' }, { status: 404 });

  // A question only opens with its week.
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (weekNumber > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });

  const admin = createAdminSupabase();
  if (!admin) {
    console.error('[input] Could not save attempt: admin client is not configured');
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  const completionFailure = 'Your answer was saved, but task completion could not be saved. Check this answer again to retry.';
  const completionAdmin = admin;
  const completionUserId = user.id;
  const completionQuestions = weekQuestions;
  async function saveCompletionIfReady(): Promise<boolean> {
    try {
      const { data: savedAnswers, error: readError } = await completionAdmin.from('week_input_answers')
        .select('item_id, correct, created_at, updated_at').eq('user_id', completionUserId).eq('week_number', weekNumber).eq('skill', skill);
      if (readError || !Array.isArray(savedAnswers)) {
        console.error('[input] Could not verify saved answers for completion:', readError ?? 'invalid result');
        return false;
      }
      const typedIds = new Set(completionQuestions.filter((question) => question.options.length === 0).map((question) => question.id));
      const savedIds = new Set(currentInputRows(completionQuestions, savedAnswers)
        .filter((row: { item_id: string; correct?: boolean; created_at?: string; updated_at?: string }) => (
          isFinalInputAttempt(row, typedIds.has(row.item_id))
        ))
        .map((row: { item_id: string }) => row.item_id));
      if (completionQuestions.every((question) => savedIds.has(question.id))) {
        const { error } = await completionAdmin.from('week_input_submissions').upsert(
          { user_id: completionUserId, week_number: weekNumber, skill },
          { onConflict: 'user_id,week_number,skill', ignoreDuplicates: true },
        );
        if (error) {
          console.error('[input] Could not save task completion:', error);
          return false;
        }
      }
      return true;
    } catch (error) {
      console.error('[input] Could not save task completion:', error);
      return false;
    }
  }

  let previous: AttemptRow | null = null;
  try {
    const { data, error: readError } = await admin.from('week_input_answers')
      .select('answer, correct, created_at, updated_at')
      .eq('user_id', user.id)
      .eq('week_number', weekNumber)
      .eq('skill', skill)
      // A rewritten question is saved under its own answer key, so a stale
      // answer to the older question never locks or marks the new one.
      .eq('item_id', inputAnswerKey(item));
    if (readError || !Array.isArray(data)) {
      console.error('[input] Could not read the previous answer:', readError ?? 'invalid result');
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    }
    if (data.length) previous = data[0] as AttemptRow;
  } catch (error) {
    // Treating an unavailable history as try one could overwrite a final
    // answer or expose feedback on the wrong try. Fail closed instead.
    console.error('[input] Could not read the previous answer:', error);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  const typed = item.options.length === 0;
  // A choice has one check. A typed gap uses the saved row as its try counter.
  const tries = typed ? (previous ? MAX_TRIES : 1) : 1;
  const previousFinal = previous ? isFinalInputAttempt(previous, typed) : false;
  const reviewed = (reasons.items as { week: number; skill: Skill; id: string; reason?: string; sourceLine?: string }[])
    .find((entry) => entry.week === weekNumber && entry.skill === skill && entry.id === item.id);
  const authoredReason = reviewed?.reason ?? null;
  const sourceLine = (reviewed?.sourceLine as string | undefined) ?? null;

  // Every choice is final after its first check; a typed gap locks after its
  // second check. Never replace a finished answer with a stale tab's answer.
  // Timestamp-less rows are legacy/fixture data: they still count as answered,
  // but they must not block the second check this rule is meant to allow.
  const previousHasClock = Boolean(previous?.created_at && previous?.updated_at);
  if (previous && (!typed || previous.correct === true || (previousHasClock && previousFinal))) {
    // The answer may have been saved even though its completion marker failed.
    // Retry that idempotent write before returning the existing final feedback.
    if (!(await saveCompletionIfReady())) return NextResponse.json({ error: completionFailure }, { status: 503 });
    const savedAnswer = typeof previous.answer === 'string' ? previous.answer : '';
    let savedMarked: { correct: boolean; nearly?: boolean; reason: string | null };
    try {
      savedMarked = markInputAnswer(item, savedAnswer);
    } catch {
      savedMarked = { correct: previous.correct === true, reason: null };
    }
    const created = previous.created_at ? Date.parse(previous.created_at) : NaN;
    const updated = previous.updated_at ? Date.parse(previous.updated_at) : NaN;
    const savedWithHelp = typed && previous.correct === true
      && Number.isFinite(created) && Number.isFinite(updated) && updated > created;
    return NextResponse.json(
      inputFeedback({
        item, marked: savedMarked, answer: savedAnswer,
        tries: typed && (savedWithHelp || !previous.correct) ? MAX_TRIES : 1,
        withHelp: savedWithHelp, authoredReason, sourceLine,
      }),
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let marked: { correct: boolean; nearly?: boolean; reason: string | null };
  try {
    marked = markInputAnswer(item, body.answer);
  } catch {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }

  const withHelp = typed && tries === 2 && previous?.correct === false;

  try {
    // The row's created_at/updated_at are the try counter: the insert gets the
    // same default for both, and the touch trigger moves updated_at on the
    // second check. isFinalInputAttempt reads that pair; this route must not
    // write timestamps itself, or a failed read could reset the counter.
    const { error } = await admin.from('week_input_answers').upsert(
      {
        user_id: user.id,
        week_number: weekNumber,
        skill,
        item_id: inputAnswerKey(item),
        answer: body.answer,
        correct: marked.correct,
      },
      { onConflict: 'user_id,week_number,skill,item_id' },
    );
    if (error) {
      console.error('[input] Failed to save attempt:', error);
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    }

    // A first wrong typed check cannot finish the task, so don't report a
    // completion outage as a failed check and accidentally consume its retry.
    // Final answers run the idempotent check here and again on a replay.
    if ((!typed || marked.correct || tries === MAX_TRIES) && !(await saveCompletionIfReady())) {
      return NextResponse.json({ error: completionFailure }, { status: 503 });
    }
  } catch (error) {
    console.error('[input] Failed to save attempt:', error);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  let addedToReview = false;
  const finalWrong = !marked.correct && (!typed || tries === 2);
  if (finalWrong || withHelp) {
    addedToReview = await addInputReviewCard({
      admin,
      userId: user.id,
      question: item,
      sourceLine,
      reason: marked.reason ?? authoredReason,
      skill,
      week: weekNumber,
    });
  }

  return NextResponse.json(
    inputFeedback({
      item, marked, answer: body.answer, tries, withHelp, addedToReview, authoredReason, sourceLine,
    }),
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
