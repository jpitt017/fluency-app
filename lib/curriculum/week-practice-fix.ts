import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { isTwoTryGrammarItem } from './grammar-marking.mjs';
import { effectiveGrammarMark } from './week-grammar-saved-mark';
import { readPracticeAttempts } from './week-practice-attempts';
import { markLearnerGrammarAnswer } from './learner-grammar-marking.mjs';
import { learnerGrammarReason } from './learner-grammar-reasons.mjs';
import { needsOpenCheck, type OpenAnswerNotice } from './open-answer.mjs';
import { decideOpenAnswer, readOpenAnswers } from './open-answer-check';
import { markVocabularyAnswer } from './vocabulary-marking.mjs';
import { grammarReveal, vocabularyReveal } from './fixed-answer-feedback';
import { verdictSentence } from './learner-messages.mjs';
import { LEARNER_MESSAGES } from './learner-messages.mjs';
import { practicePlan } from './week-practice-plan';
import type { FinishSkill } from './week-practice-finish';
import { readStoredCurrentWeek } from './stored-current-week';
import type { PerfectFormBox } from './form-box';

export type FixMistakeResponse = {
  correct: boolean;
  message?: string;
  spelling?: boolean;
  answer: string;
  answerSentence?: string | null;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  reason?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  word?: string | null;
  formBox?: PerfectFormBox | null;
};

export type FixMistakeResult =
  | { ok: true; result: FixMistakeResponse | { notice: OpenAnswerNotice } }
  | { ok: false; status: number; error: string }
  /** Too many checks in one minute: send this as it is. */
  | { ok: false; response: Response };

/**
 * One-more-try check inside "Fix your mistakes". Choices, gaps and words are
 * marked with no AI; a whole sentence that is not proven right or wrong goes to
 * the same shared AI check as the exercise itself. Records a `fix:<id>`
 * attempt so original score and Review cards remain intact while completion (✓)
 * knows every mistake has been through "Fix your mistakes".
 */
export async function fixPracticeAttempt({
  admin,
  client,
  userId,
  week,
  skill,
  id,
  answer,
}: {
  admin: SupabaseClient;
  client: SupabaseClient;
  userId: string;
  week: number;
  skill: FinishSkill;
  id: string;
  answer: unknown;
}): Promise<FixMistakeResult> {
  const plan = practicePlan(skill, week);
  const planned = plan?.items.find((entry) => entry.id === id && entry.counted);
  if (!planned) {
    return { ok: false, status: 404, error: 'This question is not available.' };
  }

  const currentWeek = await readStoredCurrentWeek(client, userId);
  if (currentWeek === null) return { ok: false, status: 503, error: 'Could not check your progress.' };
  if (week > currentWeek) return { ok: false, status: 403, error: 'This week is not open yet.' };

  // This answer shows the key, so the question itself must be finished first:
  // one check for a choice, a correct or a second check for a typed item.
  const table = skill === 'grammar' ? 'week_grammar_attempts' : 'week_vocabulary_attempts';
  const { rows, error: readError } = await readPracticeAttempts(admin, table, userId, week);
  if (readError) return { ok: false, status: 503, error: 'Could not read your answers.' };
  const tried = rows.filter((row) => row.item_id === id);
  const twoTry = skill === 'grammar'
    ? isTwoTryGrammarItem(planned)
    : Boolean(planned.typedRecall || vocabularyBank.weeks
      .find((entry) => entry.week === week)?.text.items.some((entry) => entry.id === id));
  const finished = tried.length >= (twoTry ? 2 : 1) || tried.some((row) => row.correct
    || (skill === 'grammar' && effectiveGrammarMark(week, id, row.answer, row.correct)));
  if (!finished) return { ok: false, status: 409, error: 'Finish this question first, then fix it here.' };

  if (skill === 'grammar') {
    const item = details.weeks
      .find((entry) => entry.number === week)
      ?.grammar.practice.items.find((entry) => entry.id === id);
    if (!item || item.step === 'Use it' || item.step === 'Rewrite') {
      return { ok: false, status: 404, error: 'This question is not available.' };
    }
    const validAnswer = typeof answer === 'string'
      ? answer.trim().length > 0 && answer.length <= 500
      : Array.isArray(answer) && answer.length > 0 && answer.length <= 5
        && answer.every((part) => typeof part === 'string' && part.trim().length > 0 && part.length <= 500);
    if (!validAnswer) return { ok: false, status: 400, error: 'Please check your answer.' };

    let correct: boolean;
    try {
      correct = markLearnerGrammarAnswer(item, answer);
    } catch {
      return { ok: false, status: 400, error: 'Please check your answer.' };
    }

    const text = Array.isArray(answer) ? answer.join(' ... ') : (answer as string);
    const matched = correct;
    let checkReason: string | null = null;
    if (!correct && needsOpenCheck(item, text)) {
      const rowId = `fix:${id}`;
      const saved = await readOpenAnswers(admin, { userId, week, id: rowId });
      if (!saved) return { ok: false, status: 503, error: LEARNER_MESSAGES.saveFailed };
      const decision = await decideOpenAnswer({
        client, admin, endpoint: '/api/week/practice/fix', userId, week, item, answer: text, saved, rowId,
      });
      if (decision.kind === 'response') return { ok: false, response: decision.response };
      if (decision.kind === 'save-failed') return { ok: false, status: 503, error: LEARNER_MESSAGES.saveFailed };
      if (decision.kind === 'notice') return { ok: true, result: { notice: decision.notice } };
      correct = decision.kind === 'right';
      checkReason = decision.kind === 'wrong' ? decision.reason : null;
    }

    const { error } = await admin.from('week_grammar_attempts').insert({
      user_id: userId,
      week_number: week,
      item_id: `fix:${id}`,
      answer,
      correct,
    });
    if (error) {
      return { ok: false, status: 503, error: LEARNER_MESSAGES.saveFailed };
    }

    const reveal = grammarReveal(week, id, text);
    const reason = learnerGrammarReason(item) ?? reveal?.reason ?? null;

    if (correct) {
      return {
        ok: true,
        result: {
          correct: true,
          message: verdictSentence('correct'),
          answer: text,
          // Right in other words: never show our sentence as if it were theirs.
          correctAnswer: matched ? reveal?.correctAnswer ?? null : null,
          correctSentence: matched ? reveal?.correctSentence ?? null : text,
          reason: matched ? reason : null,
          whyNot: null,
          formBox: reveal?.formBox ?? null,
        },
      };
    }

    return {
      ok: true,
      result: {
        correct: false,
        answer: text,
        answerSentence: reveal?.answerSentence ?? null,
        correctAnswer: reveal?.correctAnswer ?? null,
        correctSentence: reveal?.correctSentence ?? null,
        reason,
        whyNot: reveal?.whyNot ?? checkReason,
        formBox: reveal?.formBox ?? null,
      },
    };
  }

  // Vocabulary
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 500) {
    return { ok: false, status: 400, error: 'Please check your answer.' };
  }
  const bankWeek = vocabularyBank.weeks.find((entry) => entry.week === week);
  if (!bankWeek) return { ok: false, status: 404, error: 'This activity is not available.' };

  let marked: { correct: boolean; feedback: string; nearly?: boolean; spelling?: boolean };
  try {
    marked = markVocabularyAnswer(bankWeek, id, answer);
  } catch {
    return { ok: false, status: 400, error: 'Please check your answer.' };
  }

  const { error } = await admin.from('week_vocabulary_attempts').insert({
    user_id: userId,
    week_number: week,
    item_id: `fix:${id}`,
    answer: answer.trim(),
    correct: marked.correct,
  });
  if (error) {
    return { ok: false, status: 503, error: LEARNER_MESSAGES.saveFailed };
  }

  const reveal = vocabularyReveal(week, id, answer);
  if (marked.correct) {
    return {
      ok: true,
      result: {
        correct: true,
        message: verdictSentence('correct'),
        spelling: Boolean(marked.spelling),
        answer: answer.trim(),
        correctAnswer: reveal?.correctAnswer ?? null,
        correctSentence: reveal?.correctSentence ?? null,
        reason: marked.spelling ? marked.feedback : reveal?.reason ?? null,
        whyNot: null,
        meaning: reveal?.meaning ?? null,
        example: reveal?.example ?? null,
        pattern: reveal?.pattern ?? null,
        word: reveal?.word ?? null,
      },
    };
  }

  return {
    ok: true,
    result: {
      correct: false,
      answer: answer.trim(),
      answerSentence: reveal?.answerSentence ?? null,
      correctAnswer: reveal?.correctAnswer ?? null,
      correctSentence: reveal?.correctSentence ?? null,
      reason: reveal?.reason ?? null,
      whyNot: reveal?.whyNot ?? null,
      meaning: reveal?.meaning ?? null,
      example: reveal?.example ?? null,
      pattern: reveal?.pattern ?? null,
      word: reveal?.word ?? null,
    },
  };
}
