import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { practicePlan, type PracticePlan } from './week-practice-plan';
import { readPracticeAttempts, type PracticeAttemptTable } from './week-practice-attempts';
import { readStoredCurrentWeek } from './stored-current-week';
import { effectiveGrammarMark } from './week-grammar-saved-mark';
import { finalTypedVocabularyAttempts } from './vocabulary-marking.mjs';
import { finalRewriteAttempts } from './rewrite-feedback.mjs';
import { isGrammarGapFill } from './grammar-marking.mjs';
import { LEARNER_MESSAGES } from './learner-messages.mjs';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { updateReviewFromWeeklyPractice } from '@/lib/b1b2/week-vocab-review';
import { practiceErrorCard } from './week-practice-review.mjs';
import { participleMistakeEntry } from './participle-practice.mjs';
import { ensureParticipleReviewCard } from './participle-review-card.mjs';
import { canFinish, practiceCounts, summarySentence, unmarkedRequired } from './week-practice.mjs';

/**
 * Finish from saved server marks, never from numbers supplied by the browser.
 * A partial practice is a valid finish once at least one fixed question has
 * been checked. The completion is a snapshot; finishing again replaces it.
 */
export type FinishSkill = 'grammar' | 'vocabulary';

export type FinishResult =
  | {
      ok: true;
      summary: {
        answered: number;
        correct: number;
        wrong: number;
        total: number;
        reviewMistakes: number;
        sentence: string;
      };
    }
  | { ok: false; status: number; error: string; remaining?: number };

const TABLES: Record<FinishSkill, PracticeAttemptTable> = {
  grammar: 'week_grammar_attempts',
  vocabulary: 'week_vocabulary_attempts',
};

/**
 * Ensure each checked fixed-answer mistake has a Review card. Unanswered and
 * optional items never get cards here. A duplicate already exists in Review;
 * it is not another mistake or another new card. Vocabulary questions tied to
 * an authored word use that word's card. Verb/word-form questions have no such
 * term, so they get sentence-repair cards rather than guessed vocabulary aliases.
 *
 * A grammar mistake that is a participle slip for a shared-list verb (the
 * base or past simple after have/had, a regularised form, "gotten") gets
 * that verb's one participle Review card instead of a one-off sentence
 * card, so the same verb practised in any week or surface is the same
 * card. New participle cards are capped at three per Finish, like every
 * other new-card task.
 */
async function addMistakesToReview({
  admin,
  userId,
  skill,
  plan,
  results,
  answers,
  reviewAnswers,
  helped,
}: {
  admin: SupabaseClient;
  userId: string;
  skill: FinishSkill;
  plan: PracticePlan;
  results: Record<string, boolean>;
  answers: Record<string, unknown>;
  /** First wrong answer for items that were later correct with help. */
  reviewAnswers: Record<string, unknown>;
  helped: ReadonlySet<string>;
}): Promise<boolean> {
  // A second-try success is counted right, but the first wrong answer still
  // deserves a Review card, exactly like a final wrong answer.
  const wrong = plan.items.filter((item) => item.counted && results[item.id] === false);
  const helpedItems = plan.items.filter((item) => item.counted && results[item.id] !== false && helped.has(item.id));
  const mistakes = [...wrong, ...helpedItems];
  const updatedTerms = new Set<string>();
  let newParticipleCards = 0;

  for (const item of mistakes) {
    if (skill === 'vocabulary' && item.term) {
      const term = item.term.trim().toLocaleLowerCase('en-GB');
      if (!updatedTerms.has(term)) {
        const { updated } = await updateReviewFromWeeklyPractice(admin, userId, item.term, false, new Date(), { ensureOnly: true });
        if (!updated) return false;
        updatedTerms.add(term);
      }
      continue;
    }

    const card = practiceErrorCard({
      userId,
      item,
      answer: reviewAnswers[item.id] ?? answers[item.id],
      category: skill === 'grammar' ? 'tense' : 'collocation',
    });
    if (!card) {
      // Concept-check questions and other items that cannot build a full sentence
      // do not become one-word Review cards; log and skip cleanly.
      console.error('[week-finish] Skipped Review card (no full sentence):', item.id);
      continue;
    }
    if (skill === 'grammar') {
      const slipAnswer = reviewAnswers[item.id] ?? answers[item.id];
      const entry = participleMistakeEntry(slipAnswer, card.corrected_sentence);
      if (entry) {
        const outcome = await ensureParticipleReviewCard(admin, userId, entry, {
          newCardsInSession: newParticipleCards,
          answer: slipAnswer,
        });
        if (outcome.error) {
          console.error('[week-finish] Could not add the participle to Review:', outcome.error.message);
          return false;
        }
        if (outcome.created) newParticipleCards += 1;
        continue;
      }
    }
    const { error } = await admin.from('error_review_cards').insert(card);
    if (error && error.code !== '23505') {
      console.error('[week-finish] Could not add a mistake to Review:', error.message);
      return false;
    }
  }
  return true;
}

export async function finishPractice({
  admin,
  userId,
  skill,
  week,
  client,
}: {
  admin: SupabaseClient;
  userId: string;
  skill: FinishSkill;
  week: number;
  /** The learner's own client, used only to check the week is open. */
  client: SupabaseClient;
}): Promise<FinishResult> {
  const plan = practicePlan(skill, week);
  if (!plan || !plan.items.length) {
    return { ok: false, status: 404, error: 'This practice is not available.' };
  }

  const current = await readStoredCurrentWeek(client, userId);
  if (current === null) return { ok: false, status: 503, error: 'Could not check your progress.' };
  if (week > current) return { ok: false, status: 403, error: 'This week is not open yet.' };

  const { rows, error } = await readPracticeAttempts(admin, TABLES[skill], userId, week);
  if (error) return { ok: false, status: 503, error: 'Could not read your answers.' };

  const known = new Set(plan.items.map((item) => item.id));
  const results: Record<string, boolean> = {};
  const answers: Record<string, unknown> = {};
  const reviewAnswers: Record<string, unknown> = {};
  const helped = new Set<string>();
  const byItem = new Map<string, typeof rows>();
  for (const row of rows) {
    if (!known.has(row.item_id) || typeof row.correct !== 'boolean') continue;
    const list = byItem.get(row.item_id) ?? [];
    list.push(row);
    byItem.set(row.item_id, list);
  }
  const typedRecall = new Set(
    skill === 'vocabulary'
      ? plan.items.filter((item) => item.typedRecall).map((item) => item.id)
      : [],
  );
  const grammarGapFills = new Set(
    skill === 'grammar' ? plan.items.filter(isGrammarGapFill).map((item) => item.id) : [],
  );
  // Fix-it repairs written by hand get the same two quiet checks as typed
  // gap fills in the mark route, so they are scored the same way here.
  const grammarFixes = new Set(
    skill === 'grammar'
      ? plan.items.filter((item) => item.step === 'Fix' && (item.options?.length ?? 0) === 0).map((item) => item.id)
      : [],
  );
  // The "Complete the text" gaps are typed items too: two tries each, the
  // same rule and the same scoring as typed recall.
  const vocabTwoTry = new Set(
    skill === 'vocabulary'
      ? [
          ...typedRecall,
          ...(vocabularyBank.weeks.find((entry) => entry.week === week)?.text.items.map((item) => item.id) ?? []),
        ]
      : [],
  );
  const rewrites = new Set(
    skill === 'grammar' ? plan.items.filter((item) => item.step === 'Rewrite').map((item) => item.id) : [],
  );
  for (const [id, history] of byItem) {
    const attempts = vocabTwoTry.has(id) ? finalTypedVocabularyAttempts(history)
      : rewrites.has(id)
        ? finalRewriteAttempts(history, (attempt: typeof history[number]) => effectiveGrammarMark(week, id, attempt.answer, attempt.correct))
        // Typed gap fills, hand-written Fix repairs and the two-try gap text
        // keep their full history, sliced to the final state; a single-check
        // item is scored on its first check, the same answer the UI shows
        // after a reload.
        : grammarGapFills.has(id) || grammarFixes.has(id)
          ? history
          : history.slice(0, 1);
    const row = attempts[attempts.length - 1];
    const correct = skill === 'grammar'
      ? effectiveGrammarMark(week, id, row.answer, row.correct)
      : row.correct;
    // Typed recall, the two-try gap text, grammar gap fills, hand-written
    // Fix repairs and Rewrites wait for a second try before a wrong answer is
    // final. A correct first answer is final.
    if ((vocabTwoTry.has(id) || grammarGapFills.has(id) || grammarFixes.has(id) || rewrites.has(id)) && !correct && attempts.length < 2) continue;
    results[id] = correct;
    answers[id] = row.answer;
    const first = attempts[0];
    const firstCorrect = skill === 'grammar'
      ? effectiveGrammarMark(week, id, first.answer, first.correct)
      : first.correct;
    if (vocabTwoTry.has(id) && correct && attempts.length >= 2 && firstCorrect === false) {
      helped.add(id);
      reviewAnswers[id] = first.answer;
    }
  }

  if (!canFinish(plan.items, results)) {
    return {
      ok: false,
      status: 400,
      error: 'Answer and check at least 1 question to finish.',
      remaining: unmarkedRequired(plan.items, results).length,
    };
  }

  const counts = practiceCounts(plan.items, results);
  const reviewReady = await addMistakesToReview({ admin, userId, skill, plan, results, answers, reviewAnswers, helped });
  if (!reviewReady) {
    return {
      ok: false,
      status: 503,
      error: 'Your answers are saved, but we could not add your mistakes to Review. Please try again.',
    };
  }
  const sentence = summarySentence({ ...counts, skill });

  const { error: saveError } = await admin.from('week_skill_completions').upsert(
    {
      user_id: userId,
      week_number: week,
      skill,
      answered: counts.answered,
      correct: counts.correct,
      total: counts.total,
      // Number of answered mistakes represented in Review, not new card inserts.
      review_count: counts.wrong,
      completed_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,week_number,skill' },
  );
  if (saveError) {
    console.error('[week-finish] Could not save the completion:', saveError.message);
    return { ok: false, status: 503, error: LEARNER_MESSAGES.saveFailed };
  }

  return { ok: true, summary: { ...counts, reviewMistakes: counts.wrong, sentence } };
}
