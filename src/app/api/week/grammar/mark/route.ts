import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { markLearnerGrammarAnswer, nearlyRightGrammarFeedback } from '@/lib/curriculum/learner-grammar-marking.mjs';
import { grammarReveal } from '@/lib/curriculum/fixed-answer-feedback';
import { learnerGrammarReason } from '@/lib/curriculum/learner-grammar-reasons.mjs';
import { fullSentenceFor, missingOrExtraWord } from '@/lib/curriculum/answer-feedback.mjs';
import {
  partialFixFeedback,
  participleErrorFeedback,
  participleGroupHint,
  wrongPhraseFeedback,
} from '@/lib/curriculum/fix-feedback.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import type { SupabaseClient } from '@supabase/supabase-js';

const MAX_TRIES = 2;
type AttemptRow = { answer: unknown; correct: boolean };

function answerText(answer: unknown): string {
  return Array.isArray(answer) ? answer.join(' ... ') : typeof answer === 'string' ? answer : '';
}

/** The learner's own answer in the full sentence, for word-level highlighting. */
function answerSentenceFor(item: { prompt: string }, answer: unknown): string | null {
  const full = fullSentenceFor(item.prompt, answer);
  return full && !/_{2,}/.test(full) ? full : null;
}

/** Server-side try counter; a missing history is treated as the first try. */
async function readAttempts(admin: SupabaseClient, userId: string, week: number, id: string): Promise<AttemptRow[]> {
  try {
    const table = admin.from('week_grammar_attempts');
    if (!table || typeof table.select !== 'function') return [];
    const { data, error } = await table
      .select('answer, correct, created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .eq('item_id', id)
      .order('created_at', { ascending: true });
    return error || !Array.isArray(data) ? [] : (data as AttemptRow[]);
  } catch {
    return [];
  }
}

function payload({
  item,
  answer,
  correct,
  tries,
  withHelp,
  verdict,
  reveal,
  missingWord,
  extraWord,
  nearlyMessage,
  formBox,
  answerSentence,
}: {
  item: { id: string; reason?: string; whyNot?: Record<string, string | undefined>; hint?: string };
  answer: string;
  correct: boolean;
  tries: number;
  withHelp: boolean;
  verdict: 'correct' | 'nearly' | 'wrong';
  reveal: ReturnType<typeof grammarReveal>;
  missingWord?: string;
  extraWord?: string;
  nearlyMessage?: string | null;
  formBox?: PerfectFormBox | null;
  answerSentence?: string | null;
}) {
  return {
    correct,
    nearly: verdict === 'nearly',
    verdict,
    retry: false,
    tries,
    maxTries: MAX_TRIES,
    withHelp,
    answer,
    answerSentence: answerSentence ?? null,
    correctAnswer: correct ? null : reveal?.correctAnswer ?? null,
    // A correct typed answer can be shown as a full sentence too; this is the
    // learner's own sentence, not a revealed key.
    correctSentence: reveal?.correctSentence ?? null,
    reason: correct
      ? learnerGrammarReason(item)
      : nearlyMessage ?? reveal?.reason ?? learnerGrammarReason(item),
    whyNot: correct ? null : reveal?.whyNot ?? null,
    missingWord: missingWord ?? null,
    extraWord: extraWord ?? null,
    hint: item.hint ?? null,
    formBox: formBox ?? null,
  };
}

export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to check your answer.' }, { status: 401 });
  const body = await request.json().catch(() => null) as { week?: unknown; id?: unknown; answer?: unknown } | null;
  const answer = body?.answer;
  const validAnswer = typeof answer === 'string' ? answer.length <= 500 : Array.isArray(answer) && answer.length > 0 && answer.length <= 5 && answer.every(part => typeof part === 'string' && part.length <= 500);
  if (!body || !Number.isInteger(body.week) || typeof body.id !== 'string' || !validAnswer) return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  const week = details.weeks.find(entry => entry.number === body.week);
  const item = week?.grammar.practice.items.find(entry => entry.id === body.id);
  if (!week || !item || item.step === 'Use it') return NextResponse.json({ error: 'This question is not available.' }, { status: 404 });
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week.number > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Could not save your answer.' }, { status: 503 });

  const text = answerText(answer);
  const attempts = await readAttempts(admin, user.id, week.number, item.id);
  const tries = Math.min(attempts.length + 1, MAX_TRIES);
  const firstWasWrong = attempts[0]?.correct === false;
  const withHelp = tries === 2 && firstWasWrong;

  if (attempts.length >= MAX_TRIES) {
    const last = attempts[attempts.length - 1];
    const lastAnswer = answerText(last?.answer);
    const correct = last?.correct === true;
    const reveal = grammarReveal(week.number, item.id, lastAnswer);
    const near = correct ? null : missingOrExtraWord(lastAnswer, [reveal?.correctAnswer ?? '', reveal?.correctSentence ?? '']);
    return NextResponse.json(payload({
      item,
      answer: lastAnswer,
      correct,
      tries: MAX_TRIES,
      withHelp: correct && firstWasWrong,
      verdict: correct ? 'correct' : near ? 'nearly' : 'wrong',
      reveal,
      missingWord: near?.kind === 'missing' ? near.word : undefined,
      extraWord: near?.kind === 'extra' ? near.word : undefined,
      formBox: reveal?.formBox ?? null,
      answerSentence: answerSentenceFor(item, last?.answer),
    }), { headers: { 'Cache-Control': 'no-store' } });
  }

  let correct: boolean;
  try { correct = markLearnerGrammarAnswer(item, answer); }
  catch { return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 }); }
  const { error } = await admin.from('week_grammar_attempts').insert({
    user_id: user.id, week_number: week.number, item_id: item.id, answer, correct,
  });
  if (error) return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });

  if (correct) {
    return NextResponse.json(payload({
      item,
      answer: text,
      correct: true,
      tries,
      withHelp,
      verdict: 'correct',
      reveal: grammarReveal(week.number, item.id, text),
      formBox: grammarReveal(week.number, item.id, text)?.formBox ?? null,
      answerSentence: answerSentenceFor(item, answer),
    }), { headers: { 'Cache-Control': 'no-store' } });
  }

  const nearlyFeedback = nearlyRightGrammarFeedback(item, answer);
  if (tries === 1) {
    return NextResponse.json({
      correct: false,
      nearly: false,
      verdict: 'retry',
      retry: true,
      tries: 1,
      maxTries: MAX_TRIES,
      withHelp: false,
      answer: text,
      correctAnswer: null,
      correctSentence: null,
      reason: null,
      whyNot: null,
      hint: (item as { hint?: string }).hint
        ?? ((item as { formBox?: PerfectFormBox }).formBox
          ? participleGroupHint((item as { formBox: PerfectFormBox }).formBox.verb)
          : null),
    }, { headers: { 'Cache-Control': 'no-store' } });
  }

  const reveal = grammarReveal(week.number, item.id, text);
  const near = missingOrExtraWord(text, [reveal?.correctAnswer ?? '', reveal?.correctSentence ?? '']);
  const formBox = reveal?.formBox ?? null;
  const participle = formBox
    ? participleErrorFeedback({ verb: formBox.verb, tense: formBox.tense, attempt: text })
    : null;
  const wrongPhrase = item.step === 'Fix' && reveal?.correctSentence
    ? wrongPhraseFeedback(
      item.prompt,
      reveal.correctSentence,
      text,
      formBox?.verb,
      learnerGrammarReason(item) ?? item.reason,
    )
    : null;
  const partial = item.step === 'Fix' && reveal?.correctSentence
    ? partialFixFeedback(item.prompt, reveal.correctSentence, text)
    : null;
  const feedbackMessage = participle
    ?? wrongPhrase
    ?? partial
    ?? (nearlyFeedback ? nearlyFeedback.replace(/^Good English!\s*/i, '') : null);
  return NextResponse.json(payload({
    item,
    answer: text,
    correct: false,
    tries,
    withHelp: false,
    verdict: participle || partial || nearlyFeedback || near ? 'nearly' : 'wrong',
    reveal,
    missingWord: near?.kind === 'missing' ? near.word : undefined,
    extraWord: near?.kind === 'extra' ? near.word : undefined,
    nearlyMessage: feedbackMessage,
    formBox,
    answerSentence: answerSentenceFor(item, answer),
  }), { headers: { 'Cache-Control': 'no-store' } });
}
