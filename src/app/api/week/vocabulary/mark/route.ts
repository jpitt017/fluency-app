import { NextResponse } from 'next/server';
import bank from '@/supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { effectiveVocabularyMark, markVocabularyAnswer } from '@/lib/curriculum/vocabulary-marking.mjs';
import { termForExercise } from '@/lib/curriculum/vocabulary-review-link.mjs';
import { updateReviewFromWeeklyPractice } from '@/lib/b1b2/week-vocab-review';
import { vocabularyReveal } from '@/lib/curriculum/fixed-answer-feedback';
import { revealOneLetterHint } from '@/lib/curriculum/vocabulary-hint.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import type { SupabaseClient } from '@supabase/supabase-js';

const MAX_TRIES = 2;
type AttemptRow = { answer: unknown; correct: boolean };

async function readAttempts(admin: SupabaseClient, userId: string, week: number, id: string): Promise<AttemptRow[] | null> {
  try {
    const table = admin.from('week_vocabulary_attempts');
    if (!table || typeof table.select !== 'function') return null;
    const { data, error } = await table
      .select('answer, correct, created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .eq('item_id', id)
      // Match the reload/Finish order even when historical timestamps tie.
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    return error || !Array.isArray(data) ? null : (data as AttemptRow[]);
  } catch {
    return null;
  }
}

function hintFor(week: (typeof bank.weeks)[number], id: string): string | null {
  const typed = week.typeTheWord.items.find((entry) => entry.id === id);
  return typed?.hint ?? null;
}

function letterHintFor(week: (typeof bank.weeks)[number], id: string): string | null {
  const typed = week.typeTheWord.items.find((entry) => entry.id === id);
  return typed ? revealOneLetterHint(typed) : null;
}

/** The answer bank remains server-side; only the checked item's feedback is returned. */
export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to check your answer.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { week?: unknown; id?: unknown; answer?: unknown; usedWordList?: unknown } | null;
  if (!body || !Number.isInteger(body.week) || typeof body.id !== 'string' || typeof body.answer !== 'string' || body.answer.length > 500) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const usedWordList = body.usedWordList === true;
  const week = bank.weeks.find(entry => entry.week === body.week);
  if (!week) return NextResponse.json({ error: 'This activity is not available.' }, { status: 404 });
  // Typed recall is the one exercise where the first wrong try waits for a
  // second attempt. Choices are final on the first check, on the server as
  // well as in the UI. The "Complete the text" gaps stay re-checkable by
  // design (change a word and check again), so they keep latest-wins.
  const typedRecall = week.typeTheWord.items.some((entry) => entry.id === body.id);
  const gapText = week.text.items.some((entry) => entry.id === body.id);
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week.week > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });
  let result: { correct: boolean; feedback: string; nearly?: boolean; spelling?: boolean; unfinished?: boolean };
  try { result = markVocabularyAnswer(week, body.id, body.answer); }
  catch { return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 }); }
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Could not save your answer.' }, { status: 503 });

  const history = await readAttempts(admin, user.id, week.week, body.id);
  if (!history) return NextResponse.json({ error: 'Could not load your saved answer. Please try again.' }, { status: 503 });
  const attempts = history.map((attempt) => ({
    ...attempt,
    correct: effectiveVocabularyMark(week, body.id, attempt.answer, attempt.correct),
  }));
  const tries = typedRecall ? Math.min(attempts.length + 1, MAX_TRIES) : 1;
  const maxTries = typedRecall ? MAX_TRIES : 1;
  const firstWasWrong = attempts[0]?.correct === false;
  // A spelling slip or opening the Word list counts as "with help".
  const withHelp = typedRecall && (Boolean(result.spelling) || (tries === 2 && firstWasWrong) || usedWordList);
  const hint = hintFor(week, body.id);
  const letterHint = typedRecall ? letterHintFor(week, body.id) : null;

  // A correct typed answer is final immediately; otherwise the second check is
  // final. A stale tab must not overwrite that result with another answer.
  // A single-check item replays its first saved answer the same way: the
  // first check is what was saved and scored. Gap-text items are excluded on
  // purpose: they are re-checkable, so the latest check is what counts.
  const finalIndex = typedRecall
    ? attempts.findIndex((attempt, index) => attempt.correct || index === MAX_TRIES - 1)
    : !gapText && attempts.length > 0 ? 0 : -1;
  if (finalIndex >= 0) {
    const last = attempts[finalIndex];
    const lastAnswer = typeof last?.answer === 'string' ? last.answer : '';
    const correct = last?.correct === true;
    const reveal = vocabularyReveal(week.week, body.id, lastAnswer);
    let lastResult = result;
    if (lastAnswer !== body.answer) {
      try { lastResult = markVocabularyAnswer(week, body.id, lastAnswer); } catch { /* keep the current mark */ }
    }
    const spelling = Boolean(correct && lastResult.spelling);
    const helpHistory = correct ? await readAttempts(admin, user.id, week.week, `help:${body.id}`) : [];
    if (!helpHistory) return NextResponse.json({ error: 'Could not load your saved answer. Please try again.' }, { status: 503 });
    const savedHelp = correct && helpHistory.some((attempt) => attempt.answer === 'word_list');
    return NextResponse.json({
      correct,
      nearly: false,
      spelling,
      verdict: correct ? 'correct' : 'wrong',
      retry: false,
      tries: Math.min(finalIndex + 1, MAX_TRIES),
      maxTries,
      withHelp: correct && (spelling || savedHelp || (finalIndex > 0 && firstWasWrong)),
      answer: lastAnswer,
      feedback: correct ? lastResult.feedback : reveal?.reason ?? 'Not quite.',
      reason: spelling ? lastResult.feedback : correct ? null : reveal?.reason ?? null,
      correctAnswer: correct ? null : reveal?.correctAnswer ?? null,
      correctSentence: correct ? null : reveal?.correctSentence ?? null,
      answerSentence: reveal?.answerSentence ?? null,
      whyNot: null,
      meaning: reveal?.meaning ?? null,
      example: reveal?.example ?? null,
      pattern: reveal?.pattern ?? null,
      word: reveal?.word ?? null,
      collocation: reveal?.collocation ?? null,
      hint,
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const { error } = await admin.from('week_vocabulary_attempts').insert({
    user_id: user.id, week_number: week.week, item_id: body.id, answer: body.answer.trim(), correct: result.correct,
  });
  if (error) {
    console.error('[vocabulary] Failed to save attempt:', error.message);
    return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });
  }
  if (typedRecall && usedWordList) {
    const helpInsert = await admin.from('week_vocabulary_attempts').insert({
      user_id: user.id, week_number: week.week, item_id: `help:${body.id}`, answer: 'word_list', correct: true,
    });
    if (helpInsert.error) {
      console.error('[vocabulary] Failed to save word list help:', helpInsert.error.message);
    }
  }

  // Weekly practice feeds Review: a wrong answer makes the word due again soon,
  // a right answer moves it on. Never allowed to fail the learner's answer --
  // the attempt is saved and the feedback is correct either way.
  const term = termForExercise(week, body.id);
  if (term) await updateReviewFromWeeklyPractice(admin, user.id, term, result.correct);

  if (result.correct) {
    const reveal = vocabularyReveal(week.week, body.id, body.answer);
    const spelling = Boolean(result.spelling);
    return NextResponse.json({
      ...result,
      verdict: 'correct',
      retry: false,
      tries,
      maxTries,
      withHelp,
      spelling,
      answer: body.answer,
      // A spelling slip is correct with help and says exactly what to check.
      reason: spelling ? result.feedback : null,
      correctAnswer: null,
      correctSentence: null,
      answerSentence: null,
      whyNot: null,
      meaning: reveal?.meaning ?? null,
      example: reveal?.example ?? null,
      pattern: reveal?.pattern ?? null,
      word: reveal?.word ?? null,
      collocation: reveal?.collocation ?? null,
      hint,
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  if (typedRecall && tries === 1) {
    return NextResponse.json({
      correct: false,
      nearly: Boolean(result.unfinished),
      unfinished: Boolean(result.unfinished),
      verdict: result.unfinished ? 'nearly' : 'retry',
      retry: true,
      tries: 1,
      maxTries,
      withHelp: false,
      answer: body.answer,
      feedback: result.unfinished ? 'Nearly — finish the last word. Try again.' : 'Not quite. Try again.',
      reason: null,
      correctAnswer: null,
      correctSentence: null,
      answerSentence: null,
      whyNot: null,
      meaning: null,
      example: null,
      pattern: null,
      word: null,
      collocation: null,
      hint,
      letterHint,
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const reveal = vocabularyReveal(week.week, body.id, body.answer);
  return NextResponse.json({
    correct: false,
    nearly: false,
    spelling: false,
    verdict: 'wrong',
    retry: false,
    tries,
    maxTries,
    withHelp: false,
    answer: body.answer,
    feedback: result.feedback,
    // The component adds the "Not quite." prefix; never repeat it here.
    reason: reveal?.reason ?? null,
    correctAnswer: reveal?.correctAnswer ?? null,
    correctSentence: reveal?.correctSentence ?? null,
    answerSentence: reveal?.answerSentence ?? null,
    whyNot: reveal?.whyNot ?? null,
    meaning: reveal?.meaning ?? null,
    example: reveal?.example ?? null,
    pattern: reveal?.pattern ?? null,
    word: reveal?.word ?? null,
    collocation: reveal?.collocation ?? null,
    hint,
  }, { headers: { 'Cache-Control': 'no-store' } });
}
