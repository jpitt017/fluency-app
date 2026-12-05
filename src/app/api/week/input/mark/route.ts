import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import reasons from '@/lib/curriculum/input-reasons.json';
import { markInputAnswer } from '@/lib/curriculum/input-marking.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { inputReviewCard } from '@/lib/curriculum/week-practice-review.mjs';
import { isFinalInputAttempt } from '@/lib/curriculum/input-attempts.mjs';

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

function answerKey(key: string): string {
  const annotated = /^(True|False)\s*\((.+)\)$/i.exec(key);
  return annotated ? annotated[1] : key;
}

/** The one revealed answer, read only after the learner's second check. */
function revealedAnswer(item: Item): string {
  return answerKey(item.key);
}

/**
 * A wrong second try, or a first wrong try that becomes right with help, leaves
 * something to practise. A duplicate card is success too: it is already in
 * Review. This must never fail the learner's checked answer.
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
    return NextResponse.json({ error: 'We could not save your answer. Please try again.' }, { status: 503 });
  }

  let previous: AttemptRow | null = null;
  try {
    const { data, error: readError } = await admin.from('week_input_answers')
      .select('answer, correct, created_at, updated_at')
      .eq('user_id', user.id)
      .eq('week_number', weekNumber)
      .eq('skill', skill)
      .eq('item_id', item.id);
    if (!readError && Array.isArray(data) && data.length) previous = data[0] as AttemptRow;
  } catch {
    // A read failure must not block saving this check; treat it as try one.
  }

  const typed = item.options.length === 0;
  // A choice has one check. A typed gap uses the saved row as its try counter.
  const tries = typed ? (previous ? MAX_TRIES : 1) : 1;
  const previousFinal = previous ? isFinalInputAttempt(previous, typed) : false;
  const reviewed = (reasons.items as { week: number; skill: Skill; id: string; reason?: string; sourceLine?: string }[])
    .find((entry) => entry.week === weekNumber && entry.skill === skill && entry.id === item.id);
  const authoredReason = reviewed?.reason ?? null;
  const sourceLine = (reviewed?.sourceLine as string | undefined) ?? null;
  const hint = item.hint ?? null;

  const feedbackFor = (
    marked: { correct: boolean; nearly?: boolean; reason: string | null },
    shownAnswer: string,
    finalTries: number,
    withHelp: boolean,
    addedToReview: boolean,
  ) => {
    const reason = marked.reason ?? authoredReason;
    if (marked.correct) {
      return {
        correct: true,
        nearly: Boolean(marked.nearly),
        verdict: 'correct',
        retry: false,
        tries: finalTries,
        maxTries: typed ? MAX_TRIES : 1,
        withHelp,
        answer: shownAnswer,
        reason,
        sourceLine,
        addedToReview,
      };
    }
    if (finalTries === 1 && item.options.length === 0) {
      return {
        correct: false,
        nearly: false,
        verdict: 'retry',
        retry: true,
        tries: 1,
        maxTries: typed ? MAX_TRIES : 1,
        withHelp: false,
        answer: shownAnswer,
        reason: null,
        correctAnswer: null,
        correctSentence: null,
        sourceLine: null,
        hint,
        whyNot: null,
        addedToReview: false,
      };
    }
    return {
      correct: false,
      nearly: Boolean(marked.nearly),
      verdict: marked.nearly ? 'nearly' : 'wrong',
      retry: false,
      tries: finalTries,
      maxTries: typed ? MAX_TRIES : 1,
      withHelp: false,
      answer: shownAnswer,
      correctAnswer: revealedAnswer(item),
      // The source line is a full sentence from the text or recording.
      correctSentence: sourceLine,
      reason,
      sourceLine,
      hint,
      whyNot: item.whyNot?.[shownAnswer] ?? null,
      addedToReview,
    };
  };

  // A correct answer is locked, and a typed gap locks after its second check.
  // A wrong choice stays open so the learner can change it and check again.
  // Never replace a finished answer with a different one from a stale tab.
  // Timestamp-less rows are legacy/fixture data: they still count as answered,
  // but they must not block the second check this rule is meant to allow.
  const previousHasClock = Boolean(previous?.created_at && previous?.updated_at);
  if (previous && (previous.correct === true || (typed && previousHasClock && previousFinal))) {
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
      feedbackFor(savedMarked, savedAnswer, typed ? MAX_TRIES : 1, savedWithHelp, false),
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
        item_id: item.id,
        answer: body.answer,
        correct: marked.correct,
      },
      { onConflict: 'user_id,week_number,skill,item_id' },
    );
    if (error) {
      console.error('[input] Failed to save attempt:', error);
      return NextResponse.json({ error: 'We could not save your answer. Please try again.' }, { status: 503 });
    }

    // Complete the task as soon as the final checked answer is persisted. This
    // avoids leaving all ten listening answers saved but no task completion if
    // the learner misses (or the browser loses) the separate Finish request.
    const completionFailure = 'Your answer was saved, but task completion could not be saved. Check this answer again to retry.';
    try {
      const { data: savedAnswers, error: readError } = await admin.from('week_input_answers')
        .select('item_id, correct, created_at, updated_at').eq('user_id', user.id).eq('week_number', weekNumber).eq('skill', skill);
      if (readError) {
        console.error('[input] Could not verify saved answers for completion:', readError);
        return NextResponse.json({ error: completionFailure }, { status: 503 });
      }
      const typedIds = new Set(weekQuestions
        .filter((question) => question.options.length === 0)
        .map((question) => question.id));
      const savedIds = new Set((savedAnswers ?? [])
        .filter((row: { item_id: string; correct?: boolean; created_at?: string; updated_at?: string }) => (
          isFinalInputAttempt(row, typedIds.has(row.item_id))
        ))
        .map((row: { item_id: string }) => row.item_id));
      if (weekQuestions.every((question) => savedIds.has(question.id))) {
        const { error: completionError } = await admin.from('week_input_submissions').upsert(
          { user_id: user.id, week_number: weekNumber, skill },
          { onConflict: 'user_id,week_number,skill', ignoreDuplicates: true },
        );
        if (completionError) {
          console.error('[input] Could not save task completion:', completionError);
          return NextResponse.json({ error: completionFailure }, { status: 503 });
        }
      }
    } catch (error) {
      console.error('[input] Could not save task completion:', error);
      return NextResponse.json({ error: completionFailure }, { status: 503 });
    }
  } catch (error) {
    console.error('[input] Failed to save attempt:', error);
    return NextResponse.json({ error: 'We could not save your answer. Please try again.' }, { status: 503 });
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
    feedbackFor(marked, body.answer, tries, withHelp, addedToReview),
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
