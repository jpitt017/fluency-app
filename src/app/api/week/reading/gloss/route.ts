import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import content from '@/supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json';
import { markReadingGloss } from '@/lib/curriculum/reading-support.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { currentInputRows, isFinalInputAttempt } from '@/lib/curriculum/input-attempts.mjs';

/** Optional reading gloss practice, available only after all checked reading answers are saved. */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to check your answer.' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as
    | { week?: unknown; itemId?: unknown; answer?: unknown }
    | null;
  if (!body || !Number.isInteger(body.week) || typeof body.itemId !== 'string' || typeof body.answer !== 'string') {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const week = body.week as number;
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });

  // The page shows and marks the bundled questions (learner-week.ts), so the
  // gate uses the same list. The seeded syllabus_input_items rows keep the
  // pre-Task-49 question IDs, which a learner can no longer answer.
  const bankQuestions = details.reading.weeks.find((entry) => entry.week === week)?.questions ?? [];
  const questionIds = bankQuestions.map((question) => question.id);
  if (questionIds.length === 0) return NextResponse.json({ error: 'This check is not available.' }, { status: 404 });
  const saved = await client
    .from('week_input_answers')
    .select('item_id,correct,created_at,updated_at')
    .eq('user_id', user.id)
    .eq('week_number', week)
    .eq('skill', 'reading');
  if (saved.error) return NextResponse.json({ error: 'Could not check your reading progress.' }, { status: 503 });
  const typed = new Set(bankQuestions
    .filter((question) => question.options.length === 0)
    .map((question) => question.id));
  // Saved rows use each question's answer key; an answer to an older version
  // of a rewritten question does not open the check.
  const savedIds = new Set(currentInputRows(bankQuestions, saved.data ?? [])
    .filter((row) => typeof row.item_id === 'string' && isFinalInputAttempt(row, typed.has(row.item_id)))
    .map((row) => row.item_id as string));
  if (!questionIds.every((id) => savedIds.has(id))) {
    return NextResponse.json({ error: 'Answer the reading questions first.' }, { status: 403 });
  }

  let marked: { correct: boolean; answer: string; feedback: string };
  try {
    marked = markReadingGloss(content, week, body.itemId, body.answer);
  } catch {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  const { error } = await admin.from('week_input_answers').upsert(
    {
      user_id: user.id,
      week_number: week,
      skill: 'reading',
      item_id: body.itemId,
      answer: body.answer.slice(0, 500),
      correct: marked.correct,
    },
    { onConflict: 'user_id,week_number,skill,item_id' },
  );
  if (error) {
    console.error('[reading-gloss] Failed to save attempt:', error.message);
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }
  return NextResponse.json(
    { correct: marked.correct, answer: marked.answer, feedback: marked.feedback },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
