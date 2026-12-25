import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { finalTypedVocabularyAttempts, markVocabularyAnswer } from './vocabulary-marking.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { learnerGrammar } from './learner-grammar';
import { learnerVocabularyExercises } from './learner-vocabulary-exercises';
import { learnerGrammarPraise, learnerGrammarReason } from './learner-grammar-reasons.mjs';
import { verdictSentence } from './learner-messages.mjs';
import { practicePlan, type PracticePlan } from './week-practice-plan';
import { readPracticeAttempts, type PracticeAttempt } from './week-practice-attempts';
import { effectiveGrammarMark } from './week-grammar-saved-mark';
import { finalRewriteAttempts } from './rewrite-feedback.mjs';
import { grammarFixHint, grammarGapHint, grammarLearnerSentence, isTwoTryGrammarItem } from './grammar-marking.mjs';
import { canBeWithoutMark, isOpenAnswerItem, openAnswerRow, savedOpenAnswerNotice, type OpenAnswerNotice } from './open-answer.mjs';
import { grammarReveal, vocabularyReveal, type FixedReveal } from './fixed-answer-feedback';
import type { PerfectFormBox } from './form-box';
import {
  UNSCORED,
  canFinish,
  completionCounts,
  practiceCounts,
  resumeStep,
  summarySentence,
  unmarkedRequired,
} from './week-practice.mjs';

/**
 * The saved grammar and vocabulary answers for one week, read on the server so
 * the page can be rendered from them rather than from the browser's memory.
 *
 * Two things this deliberately does not send:
 *
 *   - answer keys. Every item keeps the projection the first render already
 *     uses: no `key` or `accepted`. A reason is attached only to a row this
 *     learner already has, so a reloaded page repeats the feedback they already
 *     saw rather than handing over every answer for the week;
 *   - trust in the browser's count. `canFinish` is computed here from the saved
 *     rows, and the finish route computes it again from the same rows.
 */

/** One saved answer, in the shape `marked` already had in the components. */
export type SavedAnswer = {
  answer: string;
  correct: boolean;
  reason: string | null;
  /** Server-side try counter, capped at two. */
  tries?: number;
  /** True when a typed recall/gap-fill first wrong try is waiting for retry. */
  retry?: boolean;
  /** A second-try success after a first wrong answer. */
  withHelp?: boolean;
  /** Only present once the answer/explanation may be revealed. */
  correctAnswer?: string | null;
  correctSentence?: string | null;
  answerSentence?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  /** A small spelling slip counted as correct with help. */
  spelling?: boolean;
  /** The first typed try ends in an unfinished word, not a spelling slip. */
  unfinished?: boolean;
  word?: string | null;
  collocation?: string | null;
  /** The latest answer has no mark: it was not checked, or it is good English for another task. */
  notice?: OpenAnswerNotice | null;
  hint?: string | null;
  letterHint?: string | null;
  formBox?: PerfectFormBox | null;
};

export type FixSavedAnswer = {
  answer: string;
  /** Null when the answer has no mark; then `notice` says why. */
  correct: boolean | null;
  notice?: OpenAnswerNotice | null;
  message?: string;
  reason?: string | null;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  answerSentence?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  word?: string | null;
  formBox?: PerfectFormBox | null;
};

export type CompletionSummary = {
  answered: number;
  correct: number;
  wrong: number;
  total: number;
  reviewMistakes: number;
  /** The B1 sentence for this saved finish, repeated after a reload. */
  sentence: string;
  /** The last saved score may not reflect the most recent checked answers. */
  scoreNeedsRefresh?: boolean;
  /** Which task the finishing button points at. */
  next: 'vocabulary' | 'reading';
};

export type PracticeProgress = {
  /** itemId -> the saved answer and mark. */
  answers: Record<string, SavedAnswer>;
  /** The step the page opens on: the first required gap, or the last step. */
  step: number;
  /** At least one counted question is checked. The route decides again. */
  canFinish: boolean;
  /** How many required questions are still unanswered. */
  remaining: number;
  /** Null unless a completion record exists for this learner and week. */
  summary: CompletionSummary | null;
  /** Mistakes that have already been through "Fix your mistakes". */
  fixAnswers?: Record<string, FixSavedAnswer>;
};

export type WeekPracticeProgress = {
  signedIn: boolean;
  grammar: PracticeProgress | null;
  vocabulary: PracticeProgress | null;
};

const SIGNED_OUT: WeekPracticeProgress = { signedIn: false, grammar: null, vocabulary: null };

type Client = Awaited<ReturnType<typeof createServerSupabase>>;

type CompletionRow = {
  skill: string;
  answered: number;
  correct: number;
  total: number;
  review_count: number;
  completed_at: string;
};

/**
 * The authored reason for each grammar item, so an item restored from the
 * server shows the same sentence it showed when the learner checked it.
 *
 * Read here, on the server, and sent only for rows the learner already has.
 */
function grammarReasons(week: number): Map<string, string | null> {
  const items = details.weeks.find((entry) => entry.number === week)?.grammar.practice.items ?? [];
  return new Map(items.map((item) => [item.id, learnerGrammarReason(item)]));
}

function grammarItemFor(week: number, id: string) {
  return details.weeks.find((entry) => entry.number === week)?.grammar.practice.items.find((entry) => entry.id === id) ?? null;
}

export async function loadWeekPracticeProgress(week: number): Promise<WeekPracticeProgress> {
  let client: Client = null;
  try {
    client = await createServerSupabase();
  } catch {
    // Signed out, or no Supabase configured: the page still renders.
    return SIGNED_OUT;
  }
  if (!client) return SIGNED_OUT;
  const { data: auth } = await client.auth.getUser();
  const user = auth?.user;
  if (!user) return SIGNED_OUT;

  const grammar = learnerGrammar(week) ? practicePlan('grammar', week) : null;
  const vocabulary = learnerVocabularyExercises(week) ? practicePlan('vocabulary', week) : null;

  const [grammarAttempts, vocabularyAttempts, completions] = await Promise.all([
    grammar ? readPracticeAttempts(client, 'week_grammar_attempts', user.id, week) : Promise.resolve({ rows: [], error: null }),
    vocabulary ? readPracticeAttempts(client, 'week_vocabulary_attempts', user.id, week) : Promise.resolve({ rows: [], error: null }),
    client
      .from('week_skill_completions')
      .select('skill, answered, correct, total, review_count, completed_at')
      .eq('user_id', user.id)
      .eq('week_number', week),
  ]);

  const completionRows = (completions.error ? [] : (completions.data ?? [])) as CompletionRow[];
  const hasVocabulary = Boolean(vocabulary);

  return {
    signedIn: true,
    grammar: grammar
      ? progressFor({
          plan: grammar,
          rows: grammarAttempts.rows,
          attemptsAvailable: !grammarAttempts.error,
          skill: 'grammar',
          week,
          reasons: grammarReasons(week),
          revealFor: (id, answer) => grammarReveal(week, id, answer),
          completion: completionRows.find((row) => row.skill === 'grammar'),
          next: hasVocabulary ? 'vocabulary' : 'reading',
        })
      : null,
    vocabulary: vocabulary
      ? progressFor({
          plan: vocabulary,
          rows: vocabularyAttempts.rows,
          attemptsAvailable: !vocabularyAttempts.error,
          skill: 'vocabulary',
          week,
          completion: completionRows.find((row) => row.skill === 'vocabulary'),
          next: 'reading',
          // The authored feedback for a fixed item, so a restored answer shows
          // the line it showed when it was checked. Only rows this learner
          // already has are sent with it.
          feedback: new Map(
            vocabulary.items
              .filter((item) => typeof item.feedback === 'string')
              .map((item) => [item.id, item.feedback as string]),
          ),
          revealFor: (id, answer) => vocabularyReveal(week, id, answer),
        })
      : null,
  };
}

function progressFor({
  plan,
  rows,
  attemptsAvailable,
  skill,
  week,
  reasons,
  feedback,
  revealFor,
  completion,
  next,
}: {
  plan: PracticePlan;
  rows: PracticeAttempt[];
  attemptsAvailable: boolean;
  skill: 'grammar' | 'vocabulary';
  week: number;
  reasons?: Map<string, string | null>;
  feedback?: Map<string, string>;
  revealFor?: (id: string, answer: unknown) => FixedReveal | null;
  completion: CompletionRow | undefined;
  next: CompletionSummary['next'];
}): PracticeProgress {
  const known = new Set(plan.items.map((item) => item.id));
  const byItem = new Map<string, PracticeAttempt[]>();
  const fixByItem = new Map<string, PracticeAttempt>();
  const helpByItem = new Set<string>();
  // Answers without a mark, by item or by "fix:<item>" (see open-answer.mjs).
  const openByItem = new Map<string, PracticeAttempt[]>();
  for (const row of rows) {
    if (typeof row.correct !== 'boolean') continue;
    const open = openAnswerRow(row.item_id);
    if (open) {
      openByItem.set(open.id, [...(openByItem.get(open.id) ?? []), row]);
      continue;
    }
    if (row.item_id.startsWith('fix:')) {
      const targetId = row.item_id.slice(4);
      if (known.has(targetId)) fixByItem.set(targetId, row);
      continue;
    }
    if (row.item_id.startsWith('help:')) {
      const targetId = row.item_id.slice(5);
      if (known.has(targetId) && row.answer === 'word_list') helpByItem.add(targetId);
      continue;
    }
    if (!known.has(row.item_id)) continue;
    const list = byItem.get(row.item_id) ?? [];
    list.push(row);
    byItem.set(row.item_id, list);
  }
  const answers: Record<string, SavedAnswer> = {};
  const fixAnswers: Record<string, FixSavedAnswer> = {};
  for (const [id, history] of byItem) {
    // Choices and ordinary fixed grammar answers show feedback immediately.
    // Typed vocabulary recall, typed grammar and AI-marked grammar use two
    // tries so their keys/corrections stay hidden after the first wrong check.
    const weekBank = skill === 'vocabulary'
      ? vocabularyBank.weeks.find((entry) => entry.week === week)
      : null;
    const typedRecall = Boolean(weekBank?.typeTheWord.items.some((entry) => entry.id === id));
    // The "Complete the text" gaps are typed items too: two tries each.
    const gapText = Boolean(weekBank?.text.items.some((entry) => entry.id === id));
    const vocabularyTwoTry = typedRecall || gapText;
    const planItem = plan.items.find((entry) => entry.id === id);
    const authoredGrammarItem = skill === 'grammar'
      ? details.weeks.find((entry) => entry.number === week)?.grammar.practice.items.find((entry) => entry.id === id)
      : null;
    const grammarFeedbackItem = authoredGrammarItem
      ? { ...authoredGrammarItem, rule: planItem?.rule, reason: planItem?.reason }
      : planItem;
    const aiGrammarStep = skill === 'grammar' && (planItem?.step === 'Rewrite' || planItem?.step === 'Use it');
    const typedGrammar = skill === 'grammar' && !aiGrammarStep && isTwoTryGrammarItem(planItem);
    const twoTry = vocabularyTwoTry || aiGrammarStep || typedGrammar;
    // A single-check item shows its first saved answer after a reload, the
    // same answer it is locked to. Typed two-try items (including the gap
    // text) keep their full history, sliced to the final state.
    const attempts = vocabularyTwoTry ? finalTypedVocabularyAttempts(history)
      : skill === 'grammar' && planItem?.step === 'Rewrite'
        ? finalRewriteAttempts(history, (attempt: PracticeAttempt) => effectiveGrammarMark(week, id, attempt.answer, attempt.correct))
        : twoTry
          ? history
          : history.slice(0, 1);
    const row: PracticeAttempt = attempts[attempts.length - 1];
    const answer = Array.isArray(row.answer)
      ? row.answer.filter((part): part is string => typeof part === 'string').join(' ... ')
      : typeof row.answer === 'string' ? row.answer : '';
    const correct = skill === 'grammar'
      ? effectiveGrammarMark(week, id, row.answer, row.correct)
      : row.correct;
    // The AI can accept a sentence that is not our model answer: show the
    // learner's own words, and do not name a form they may not have used.
    const ownWording = correct && Boolean(authoredGrammarItem && isOpenAnswerItem(authoredGrammarItem))
      && !effectiveGrammarMark(week, id, row.answer, false);
    const retry = twoTry && !correct && attempts.length < 2;
    const tries = (skill === 'vocabulary' || aiGrammarStep || typedGrammar) ? Math.min(attempts.length, 2) : undefined;
    // A small spelling slip is stored as correct, so reconstruct its
    // "with help" state rather than losing it on reload.
    const typedMark = typedRecall && weekBank ? (() => {
      try {
        return markVocabularyAnswer(weekBank, id, answer);
      } catch {
        return null;
      }
    })() : null;
    const spelling = Boolean(correct && typedMark?.spelling);
    const unfinished = Boolean(retry && typedMark?.unfinished);
    const usedWordList = typedRecall && helpByItem.has(id);
    const withHelp = twoTry && correct
      && (spelling || (attempts.length >= 2 && attempts[0]?.correct === false) || usedWordList);
    const mayReveal = !retry;
    // The hint belongs to the first retry, so it is the one piece of feedback
    // that is available before the answer itself may be revealed.
    const hintReveal = revealFor?.(id, row.answer) ?? null;
    const hint = hintReveal?.hint ?? (!retry || !typedGrammar ? null : planItem?.step === 'Fix' ? grammarFixHint(planItem, row.answer) : grammarGapHint(planItem, row.answer));
    const letterHint = retry ? (hintReveal?.letterHint ?? null) : null;
    const reveal = mayReveal ? hintReveal : null;
    const authoredReason = reasons?.get(id) ?? feedback?.get(id) ?? null;
    const spellingReason = spelling ? typedMark?.feedback ?? null : null;
    answers[id] = {
      answer,
      correct,
      // Never send an explanation or the key while a typed retry is pending.
      reason: mayReveal
        ? spellingReason ?? (skill === 'grammar' && correct
          ? (ownWording ? null : learnerGrammarPraise(grammarFeedbackItem, answer))
          : reveal?.reason ?? authoredReason)
        : null,
      tries,
      retry,
      withHelp,
      spelling,
      unfinished,
      correctAnswer: mayReveal && !correct ? reveal?.correctAnswer ?? null : null,
      // A correct typed answer can still show the learner's full sentence;
      // keys and explanations for a wrong answer wait for the final check.
      correctSentence: mayReveal
        ? (correct
          ? grammarLearnerSentence(authoredGrammarItem ?? planItem, row.answer) ?? (ownWording ? null : reveal?.correctSentence) ?? null
          : reveal?.correctSentence ?? null)
        : null,
      answerSentence: reveal?.answerSentence ?? null,
      whyNot: mayReveal && !correct ? reveal?.whyNot ?? null : null,
      meaning: reveal?.meaning ?? null,
      example: reveal?.example ?? null,
      pattern: reveal?.pattern ?? null,
      word: reveal?.word ?? null,
      collocation: reveal?.collocation ?? null,
      hint,
      letterHint,
      formBox: reveal?.formBox ?? null,
    };

    if (!retry && !correct) {
      const fixRow = fixByItem.get(id);
      if (fixRow && Date.parse(fixRow.created_at) >= Date.parse(row.created_at)) {
        const fixAnswer = Array.isArray(fixRow.answer)
          ? fixRow.answer.filter((part): part is string => typeof part === 'string').join(' ... ')
          : typeof fixRow.answer === 'string' ? fixRow.answer : '';
        const fixCorrect = skill === 'grammar'
          ? effectiveGrammarMark(week, id, fixRow.answer, fixRow.correct)
          : fixRow.correct;
        const fixReveal = revealFor?.(id, fixAnswer) ?? null;
        fixAnswers[id] = {
          answer: fixAnswer,
          correct: fixCorrect,
          message: fixCorrect ? verdictSentence('correct') : undefined,
          reason: reasons?.get(id) ?? feedback?.get(id) ?? fixReveal?.reason ?? null,
          correctAnswer: fixCorrect ? null : fixReveal?.correctAnswer ?? null,
          correctSentence: fixCorrect && grammarItemFor(week, id) && isOpenAnswerItem(grammarItemFor(week, id))
            ? fixAnswer
            : fixReveal?.correctSentence ?? null,
          answerSentence: fixReveal?.answerSentence ?? null,
          whyNot: fixCorrect ? null : fixReveal?.whyNot ?? null,
          meaning: fixReveal?.meaning ?? null,
          example: fixReveal?.example ?? null,
          pattern: fixReveal?.pattern ?? null,
          word: fixReveal?.word ?? null,
          formBox: fixReveal?.formBox ?? null,
        };
      }
    }
  }
  for (const [rowId, openRows] of openByItem) {
    const fixing = rowId.startsWith('fix:');
    const id = fixing ? rowId.slice(4) : rowId;
    const item = grammarItemFor(week, id);
    const saved = answers[id];
    if (skill !== 'grammar' || !known.has(id) || !item || !canBeWithoutMark(item)) continue;
    const notice = savedOpenAnswerNotice(item, openRows);
    if (!notice) continue;
    if (fixing) {
      // A later real check of the same mistake wins.
      const fixRow = fixByItem.get(id);
      const later = fixRow && Date.parse(fixRow.created_at) >= Date.parse(openRows[openRows.length - 1].created_at);
      if (notice.done && !later) fixAnswers[id] = { answer: notice.answer, correct: null, notice };
      continue;
    }
    const final = saved && !saved.retry;
    if (final) {
      // One correct answer was on the page before this one: right, with help.
      if (saved.correct && notice.done) saved.withHelp = true;
      continue;
    }
    // `retry` keeps the question open: the learner can still change the answer.
    const openTries = saved?.tries ?? 0;
    const lastTry = byItem.get(id)?.at(-1);
    if (lastTry && Date.parse(lastTry.created_at) > Date.parse(openRows[openRows.length - 1].created_at) && !notice.done) continue;
    answers[id] = { answer: notice.answer, correct: false, reason: null, retry: true, tries: openTries, notice };
  }
  // A checked non-typed answer counts even when it is wrong. Only a typed
  // recall first try is waiting for its retry before it becomes an answer.
  const results = Object.fromEntries(
    Object.entries(answers)
      .filter(([, saved]) => !saved.retry || saved.notice?.done)
      .map(([id, saved]) => [id, saved.notice?.done ? UNSCORED : saved.correct]),
  ) as Record<string, boolean | typeof UNSCORED>;
  const remaining = unmarkedRequired(plan.items, results).length;
  const currentCounts = practiceCounts(plan.items, results);
  const counts = completion ? completionCounts(completion, currentCounts.total) : null;
  const countedIds = new Set(plan.items.filter((item) => item.counted).map((item) => item.id));
  const checkedSinceFinish = completion && rows.some((row) =>
    countedIds.has(row.item_id) && Date.parse(row.created_at) > Date.parse(completion.completed_at),
  );
  // Keep the historical snapshot, but don't suggest it matches later answers
  // or marks that the improved grammar checker can now recognise as correct.
  const scoreNeedsRefresh = Boolean(completion && counts && attemptsAvailable && (
    checkedSinceFinish || counts.answered !== currentCounts.answered
    || counts.correct !== currentCounts.correct || counts.total !== currentCounts.total
  ));

  return {
    answers,
    step: resumeStep(plan.steps, results),
    canFinish: canFinish(plan.items, results),
    remaining,
    fixAnswers,
    summary: completion && counts
      ? {
          ...counts,
          reviewMistakes: completion.review_count,
          sentence: summarySentence({ ...counts, skill, reviewReady: completion.review_count >= counts.wrong }),
          scoreNeedsRefresh,
          next,
        }
      : null,
  };
}
