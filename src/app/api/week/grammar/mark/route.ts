import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { markLearnerGrammarAnswer, nearlyRightGrammarFeedback } from '@/lib/curriculum/learner-grammar-marking.mjs';
import { grammarAnswerSentence, grammarApostropheReason, grammarFixHint, grammarGapHint, grammarLearnerSentence, isTwoTryGrammarItem } from '@/lib/curriculum/grammar-marking.mjs';
import { grammarReveal } from '@/lib/curriculum/fixed-answer-feedback';
import { learnerGrammarPraise, learnerGrammarReason } from '@/lib/curriculum/learner-grammar-reasons.mjs';
import { missingOrExtraWord } from '@/lib/curriculum/answer-feedback.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import {
  participleErrorFeedback,
  provenMistakeFeedback,
  wrongPhraseFeedback,
} from '@/lib/curriculum/fix-feedback.mjs';
import { canBeWithoutMark, needsOpenCheck, savedOpenAnswerNotice } from '@/lib/curriculum/open-answer.mjs';
import { decideOpenAnswer, readOpenAnswers } from '@/lib/curriculum/open-answer-check';
import { effectiveGrammarMark } from '@/lib/curriculum/week-grammar-saved-mark';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';

function answerText(answer: unknown): string {
  return Array.isArray(answer) ? answer.join(' ... ') : typeof answer === 'string' ? answer : '';
}

function payload({
  item,
  answer,
  correct,
  verdict,
  reveal,
  retry = false,
  tries = 1,
  maxTries = 1,
  withHelp = false,
  missingWord,
  extraWord,
  nearlyMessage,
  formBox,
  answerSentence,
  otherWording = false,
  checkReason = null,
}: {
  item: { id: string; reason?: string; whyNot?: Record<string, string | undefined>; hint?: string };
  answer: string;
  correct: boolean;
  verdict: 'correct' | 'nearly' | 'wrong' | 'retry';
  reveal: ReturnType<typeof grammarReveal>;
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  withHelp?: boolean;
  missingWord?: string;
  extraWord?: string;
  nearlyMessage?: string | null;
  formBox?: PerfectFormBox | null;
  answerSentence?: string | null;
  /** Right, but not our model answer: never show ours as if it were theirs. */
  otherWording?: boolean;
  /** What the AI found wrong in this learner's own sentence. */
  checkReason?: string | null;
}) {
  return {
    correct,
    nearly: verdict === 'nearly',
    verdict,
    retry,
    // Every typed item gets two checks before the answer is shown.
    tries,
    maxTries,
    withHelp,
    answer,
    answerSentence: answerSentence ?? null,
    correctAnswer: correct ? null : reveal?.correctAnswer ?? null,
    correctSentence: correct ? (grammarLearnerSentence(item, answer) ?? (otherWording ? null : reveal?.correctSentence) ?? null) : (reveal?.correctSentence ?? null),
    reason: correct
      ? (otherWording ? null : learnerGrammarPraise(item, answer))
      : nearlyMessage ?? reveal?.reason ?? learnerGrammarReason(item),
    whyNot: correct ? null : reveal?.whyNot ?? checkReason,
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
  let answer = body?.answer;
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
  if (!admin) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });

  const twoTry = isTwoTryGrammarItem(item);
  let tryNumber = 1;
  let alreadyFinal = false;
  let previousFirstTryWasWrong = false;
  let savedCorrect = false;
  if (!twoTry) {
    // A choice (or any other single-check) item is final on the first check,
    // on the server as well as in the UI. A later request replays the first
    // saved answer instead of inserting another one.
    let previous: { answer: unknown; correct: boolean }[];
    try {
      const { data, error } = await admin.from('week_grammar_attempts')
        .select('answer,correct')
        .eq('user_id', user.id)
        .eq('week_number', week.number)
        .eq('item_id', item.id)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .limit(1);
      if (error) throw error;
      previous = (data ?? []) as { answer: unknown; correct: boolean }[];
    } catch (error) {
      console.error('[grammar] Could not read saved attempts:', error);
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    }
    if (previous.length) {
      alreadyFinal = true;
      tryNumber = 1;
      answer = previous[0].answer;
      savedCorrect = previous[0].correct;
    }
  } else {
    let previous: { answer: unknown; correct: boolean }[];
    try {
      const { data, error } = await admin.from('week_grammar_attempts')
        .select('answer,correct')
        .eq('user_id', user.id)
        .eq('week_number', week.number)
        .eq('item_id', item.id)
        .order('created_at', { ascending: false })
        .limit(2);
      if (error) throw error;
      previous = (data ?? []) as { answer: unknown; correct: boolean }[];
    } catch (error) {
      console.error('[grammar] Could not read saved typed attempts:', error);
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    }
    tryNumber = Math.min(previous.length + 1, 2);
    alreadyFinal = previous.length >= 2 || previous[0]?.correct === true;
    previousFirstTryWasWrong = alreadyFinal
      ? previous.length >= 2 && previous[previous.length - 1]?.correct === false
      : previous[0]?.correct === false;
    if (alreadyFinal) {
      tryNumber = Math.min(previous.length, 2);
      answer = previous[0].answer;
      savedCorrect = previous[0].correct;
    }
  }

  let matched: boolean;
  try {
    matched = markLearnerGrammarAnswer(item, answer);
  } catch {
    return NextResponse.json({ error: 'Please check your answer.' }, { status: 400 });
  }
  // A saved right answer stays right: the AI may have accepted other wording.
  let correct = alreadyFinal ? effectiveGrammarMark(week.number, item.id, answer, savedCorrect) : matched;
  let checkReason: string | null = null;
  let sawAnswer = false;
  let headers: Record<string, string> = { 'Cache-Control': 'no-store' };

  // Fix and word-order questions have more than one correct answer. The word
  // rules refuse only a proven mistake; the shared AI check decides the rest.
  // In two permission gaps, the other modal is good English: never wrong, no AI.
  if (canBeWithoutMark(item)) {
    const saved = await readOpenAnswers(admin, { userId: user.id, week: week.number, id: item.id });
    if (!saved) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    sawAnswer = savedOpenAnswerNotice(item, saved)?.done === true;
    if (!alreadyFinal && !correct && needsOpenCheck(item, answerText(answer))) {
      const decision = await decideOpenAnswer({
        client, admin, endpoint: '/api/week/grammar/mark', userId: user.id, week: week.number, item, answer: answerText(answer), saved,
      });
      if (decision.kind === 'response') return decision.response;
      if (decision.kind === 'save-failed') return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
      headers = { ...decision.headers, ...headers };
      if (decision.kind === 'notice') return NextResponse.json({ notice: decision.notice }, { headers });
      correct = decision.kind === 'right';
      checkReason = decision.kind === 'wrong' ? decision.reason : null;
    }
  }

  // The first miss of a typed item is saved but withholds all answer feedback. Its
  // second check is the final answer; any later request replays that result.
  if (!alreadyFinal) {
    const { error } = await admin.from('week_grammar_attempts').insert({
      user_id: user.id, week_number: week.number, item_id: item.id, answer, correct,
    });
    if (error) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }

  const text = answerText(answer);
  const reveal = grammarReveal(week.number, item.id, answer);
  const formBox = reveal?.formBox ?? null;
  const answerSentence = grammarAnswerSentence(item, answer);
  if (twoTry && !correct && tryNumber === 1 && !alreadyFinal) {
    const fixHint = item.step === 'Fix' ? grammarFixHint(item, answer) : null;
    return NextResponse.json({
      correct: false,
      nearly: false,
      verdict: 'retry',
      retry: true,
      tries: 1,
      maxTries: 2,
      withHelp: false,
      answer: text,
      answerSentence: null,
      correctAnswer: null,
      correctSentence: null,
      reason: null,
      whyNot: null,
      hint: fixHint ?? grammarGapHint(item, answer),
    }, { headers });
  }
  if (correct) {
    return NextResponse.json(payload({
      item,
      answer: text,
      correct: true,
      verdict: 'correct',
      reveal,
      tries: twoTry ? tryNumber : 1,
      maxTries: twoTry ? 2 : 1,
      withHelp: sawAnswer || (twoTry && tryNumber === 2 && previousFirstTryWasWrong),
      formBox,
      answerSentence,
      otherWording: !matched,
    }), { headers });
  }

  const nearlyFeedback = nearlyRightGrammarFeedback(item, answer);
  // Choice questions keep the simple right/wrong feedback they have always
  // had. The extra diagnostics belong to typed repairs, where they describe
  // what the learner actually wrote.
  const typed = item.options.length === 0;
  // Only the apostrophe is wrong: say that, not something about the tense.
  const apostrophe = grammarApostropheReason(item, answer);
  const near = typed && !apostrophe
    ? missingOrExtraWord(text, [reveal?.correctAnswer ?? '', reveal?.correctSentence ?? ''])
    : null;
  const participle = typed && formBox
    ? participleErrorFeedback({ verb: formBox.verb, tense: formBox.tense, attempt: text, corrected: reveal?.correctSentence ?? '' })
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
  const proven = typed && item.step === 'Fix' && reveal?.correctSentence
    ? provenMistakeFeedback(item.prompt, reveal.correctSentence, text, learnerGrammarReason(item) ?? item.reason)
    : null;
  const feedbackMessage = apostrophe
    ?? participle
    ?? wrongPhrase
    ?? proven?.message
    ?? nearlyFeedback;
  const nearly = Boolean(apostrophe || participle || proven?.nearly || nearlyFeedback || near);
  return NextResponse.json(payload({
    item,
    answer: text,
    correct: false,
    verdict: nearly ? 'nearly' : 'wrong',
    reveal,
    missingWord: near?.kind === 'missing' ? near.word : undefined,
    extraWord: near?.kind === 'extra' ? near.word : undefined,
    nearlyMessage: feedbackMessage,
    tries: twoTry ? tryNumber : 1,
    maxTries: twoTry ? 2 : 1,
    formBox,
    answerSentence,
    checkReason: feedbackMessage ? null : checkReason,
  }), { headers });
}
