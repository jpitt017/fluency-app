import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { markLearnerGrammarAnswer, nearlyRightGrammarFeedback } from '@/lib/curriculum/learner-grammar-marking.mjs';
import { grammarReveal } from '@/lib/curriculum/fixed-answer-feedback';
import { learnerGrammarReason } from '@/lib/curriculum/learner-grammar-reasons.mjs';
import { fullSentenceFor, missingOrExtraWord } from '@/lib/curriculum/answer-feedback.mjs';
import {
  partialFixFeedback,
  participleErrorFeedback,
  wrongPhraseFeedback,
} from '@/lib/curriculum/fix-feedback.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';

function answerText(answer: unknown): string {
  return Array.isArray(answer) ? answer.join(' ... ') : typeof answer === 'string' ? answer : '';
}

/** The learner's own answer in the full sentence, for word-level highlighting. */
function answerSentenceFor(item: { prompt: string }, answer: unknown): string | null {
  const full = fullSentenceFor(item.prompt, answer);
  return full && !/_{2,}/.test(full) ? full : null;
}

function payload({
  item,
  answer,
  correct,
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
    // Grammar is checked one answer at a time: the reason and any correction
    // are available immediately, and changing the answer checks it again.
    tries: 1,
    maxTries: 1,
    withHelp: false,
    answer,
    answerSentence: answerSentence ?? null,
    correctAnswer: correct ? null : reveal?.correctAnswer ?? null,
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
  const validAnswer = typeof answer === 'string'
    ? answer.length <= 500
    : Array.isArray(answer) && answer.length > 0 && answer.length <= 5
      && answer.every((part) => typeof part === 'string' && part.length <= 500);
  if (!body || !Number.isInteger(body.week) || typeof body.id !== 'string' || !validAnswer) {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  const week = details.weeks.find((entry) => entry.number === body.week);
  const item = week?.grammar.practice.items.find((entry) => entry.id === body.id);
  if (!week || !item || item.step === 'Use it') {
    return NextResponse.json({ error: 'This question is not available.' }, { status: 404 });
  }
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week.number > currentWeek) return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });

  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Could not save your answer.' }, { status: 503 });

  let correct: boolean;
  try {
    correct = markLearnerGrammarAnswer(item, answer);
  } catch {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }

  // Keep every check: a learner can change a choice or repair a typed answer
  // and check again. The latest saved attempt is the one progress uses.
  const { error } = await admin.from('week_grammar_attempts').insert({
    user_id: user.id, week_number: week.number, item_id: item.id, answer, correct,
  });
  if (error) return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });

  const text = answerText(answer);
  const reveal = grammarReveal(week.number, item.id, text);
  const formBox = reveal?.formBox ?? null;
  if (correct) {
    return NextResponse.json(payload({
      item,
      answer: text,
      correct: true,
      verdict: 'correct',
      reveal,
      formBox,
      answerSentence: answerSentenceFor(item, answer),
    }), { headers: { 'Cache-Control': 'no-store' } });
  }

  const nearlyFeedback = nearlyRightGrammarFeedback(item, answer);
  // Choice questions keep the simple right/wrong feedback they have always
  // had. The extra diagnostics belong to typed repairs, where they describe
  // what the learner actually wrote.
  const typed = item.options.length === 0;
  const near = typed
    ? missingOrExtraWord(text, [reveal?.correctAnswer ?? '', reveal?.correctSentence ?? ''])
    : null;
  const participle = typed && formBox
    ? participleErrorFeedback({ verb: formBox.verb, tense: formBox.tense, attempt: text })
    : null;
  const wrongPhrase = typed && item.step === 'Fix' && reveal?.correctSentence
    ? wrongPhraseFeedback(
      item.prompt,
      reveal.correctSentence,
      text,
      formBox?.verb,
      learnerGrammarReason(item) ?? item.reason,
    )
    : null;
  const partial = typed && item.step === 'Fix' && reveal?.correctSentence
    ? partialFixFeedback(item.prompt, reveal.correctSentence, text)
    : null;
  const feedbackMessage = participle
    ?? wrongPhrase
    ?? partial
    ?? (nearlyFeedback ? nearlyFeedback.replace(/^Good English!\s*/i, '') : null);
  const nearly = Boolean(participle || partial || nearlyFeedback || near);
  return NextResponse.json(payload({
    item,
    answer: text,
    correct: false,
    verdict: nearly ? 'nearly' : 'wrong',
    reveal,
    missingWord: near?.kind === 'missing' ? near.word : undefined,
    extraWord: near?.kind === 'extra' ? near.word : undefined,
    nearlyMessage: feedbackMessage,
    formBox,
    answerSentence: answerSentenceFor(item, answer),
  }), { headers: { 'Cache-Control': 'no-store' } });
}
