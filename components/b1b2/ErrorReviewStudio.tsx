'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Clock, RotateCcw, Sparkles } from 'lucide-react';
import { computeWordDiff, hasRealChanges, type DiffToken } from '@/lib/b1b2/diff';
import { gradeLabel, type ReviewGrade } from '@/lib/b1b2/fsrs';
import {
  SESSION_END_MESSAGE,
  SESSION_SECONDS,
  canUpgradeToEasy,
  finishedLabel,
  gradeForTypedAnswer,
  requeueAfterAgain,
  timeLeftLabel,
  type planQueue,
} from '@/lib/b1b2/review-queue.mjs';
import { cardSeconds as clockCardSeconds, hasSessionEnded, nowMs, secondsSince } from '@/lib/b1b2/review-clock.mjs';
import { REVIEW_QUESTION_PREFIX } from '@/lib/b1b2/review-card-format.mjs';
import type { ReviewQueueCard } from '@/lib/b1b2/types';
import ReviewExtraPractice, { HighlightedCollocation } from './ReviewExtraPractice';
import { FormBox } from './FeedbackBits';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';

const SELF_GRADES: ReviewGrade[] = ['again', 'hard', 'good', 'easy'];

type Plan = ReturnType<typeof planQueue>;

interface CheckRewriteResponse {
  fixed: boolean;
  nearly?: boolean;
  sameAsOriginal?: boolean;
  blockedByRecentReveal?: boolean;
  mastered: boolean;
  xpAwarded: number;
  reason?: string;
  diffFromOriginal: DiffToken[];
  diffToTarget: DiffToken[];
  correctedSentence: string;
  explanation: string;
  formBox?: PerfectFormBox | null;
  error?: string;
}

interface GradeResponse {
  finished?: boolean;
  repeatInSession?: boolean;
  error?: string;
}

/**
 * The Review page.
 *
 * Grading follows the marking, not the learner's opinion, wherever there is
 * something to mark:
 *
 * - a wrong typed answer is Again, and there is no way to upgrade it;
 * - a right typed answer is Good ("one more check in a week"), and Easy
 *   ("finished") is offered as a deliberate choice;
 * - a card with no typed answer keeps all four buttons.
 *
 * The sitting has three limits, all decided on the server and passed in as
 * `plan`: 20 cards a day, 10 new cards a day, and 15 minutes. The 15 minutes are
 * real elapsed time: at the mark the learner finishes the card in front of them
 * and then the sitting ends, whatever the estimate said. Cards not reached keep
 * their due date, so nothing is penalised.
 */
export default function ErrorReviewStudio({
  initialCards,
  plan,
}: {
  initialCards: ReviewQueueCard[];
  plan: Plan;
}) {
  const router = useRouter();
  const [cards, setCards] = useState(initialCards);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckRewriteResponse | null>(null);
  const [checking, setChecking] = useState(false);
  // Cards graded today, from the server's count plus this sitting.
  const [finishedCount, setFinishedCount] = useState(plan.reviewedToday);
  // Cards that will not come back: Easy, or Good at the one-more check.
  const [doneForGood, setDoneForGood] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reviewMore, setReviewMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [endedByTime, setEndedByTime] = useState(false);

  // The sitting starts when the first card is on screen. The refs are filled in
  // by the effect below, never during render: reading the wall clock while
  // rendering is what makes a component's output unstable.
  const startedAt = useRef<number>(0);
  const cardShownAt = useRef<number>(0);
  const completed = index >= cards.length;

  useEffect(() => {
    if (completed || endedByTime) return;
    if (startedAt.current === 0) {
      startedAt.current = nowMs();
      cardShownAt.current = startedAt.current;
    }
    const timer = setInterval(() => {
      setElapsed(secondsSince(startedAt.current));
    }, 1000);
    return () => clearInterval(timer);
  }, [completed, endedByTime]);

  const secondsLeft = Math.max(0, SESSION_SECONDS - elapsed);
  const timeUp = elapsed >= SESSION_SECONDS;

  /** Lift the daily cap for this sitting. The 15 minutes still apply. */
  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    setError('');
    try {
      const response = await fetch('/api/review/more', { method: 'POST' });
      const data = (await response.json().catch(() => null)) as { cards?: ReviewQueueCard[]; error?: string } | null;
      if (!response.ok || !data) {
        // Technical detail stays in the log; the learner reads a B1 line.
        console.error('[review] load more failed:', data?.error ?? response.status);
        setError(data?.error || 'We could not load your cards. Please try again.');
        return;
      }
      const extra = data.cards ?? [];
      setReviewMore(true);
      if (extra.length === 0) {
        router.refresh();
        return;
      }
      setCards(extra);
      setIndex(0);
      startedAt.current = nowMs();
      cardShownAt.current = startedAt.current;
      setElapsed(0);
      setEndedByTime(false);
    } catch (err) {
      console.error('[review] load more failed:', err);
      setError('We could not load your cards. Please try again.');
    } finally {
      setLoadingMore(false);
    }
  }, [router]);

  // Done: the cards are used up, the 15 minutes are gone, or there was nothing
  // to do in the first place.
  if (completed || endedByTime) {
    const moreWaiting = plan.remaining > 0;
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
        <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-700" />
        <h3 className="mt-2 font-serif text-lg font-bold text-emerald-950">
          {endedByTime ? 'Good work!' : 'Well done! That\u2019s today\u2019s review.'}
        </h3>
        <p className="mt-1 text-sm text-emerald-800">
          {endedByTime
            ? SESSION_END_MESSAGE
            : finishedCount > 0
              ? `You finished ${finishedCount} card${finishedCount === 1 ? '' : 's'} today${doneForGood > 0 ? `, and ${doneForGood} ${doneForGood === 1 ? 'is' : 'are'} done for good` : ''}. The rest will come back another day.`
              : moreWaiting
                ? 'You have already done your cards today. Anything still due will be waiting tomorrow.'
                : 'Nothing to practise today. Come back tomorrow!'}
        </p>
        <p className="mt-2 text-xs font-semibold text-emerald-900">{finishedLabel(finishedCount)}</p>
        {plan.canReviewMore && !reviewMore && !timeUp && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore()}
            className="mt-4 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
          >
            {loadingMore ? 'Loading…' : 'Review more'}
          </button>
        )}
        {error && <p className="mt-2 text-xs font-medium text-rose-700">{error}</p>}
      </section>
    );
  }

  const card = cards[index];
  const atCheck = Boolean(card.check_due_at);
  // A reveal has no mark to report; a real attempt does. `fixed` is the field the
  // route actually sends, so it is what decides whether marking sets the rating.
  const typedResult = Boolean(checkResult && 'fixed' in checkResult);

  /** Seconds spent on the card in front of the learner. */
  function elapsedOnCard() {
    return clockCardSeconds(cardShownAt.current);
  }

  function resetCardClock() {
    cardShownAt.current = nowMs();
  }

  /**
   * The learner always finishes the card in front of them; then the clock wins.
   * Returns true when the sitting is over, so the caller can stop advancing.
   */
  function endIfTimeUp() {
    if (startedAt.current > 0 && hasSessionEnded(startedAt.current)) {
      setEndedByTime(true);
      return true;
    }
    return false;
  }

  async function revealWithoutTrying() {
    setError('');
    setChecking(true);
    try {
      await fetch('/api/review/check-rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: card.id, revealOnly: true }),
      });
    } catch {
      /* Ignore network failure on reveal tracking */
    } finally {
      setCheckResult(null);
      setRevealed(true);
      setChecking(false);
    }
  }

  async function checkAndReveal() {
    setError('');
    if (!attempt.trim()) {
      await revealWithoutTrying();
      return;
    }

    setChecking(true);
    try {
      const res = await fetch('/api/review/check-rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: card.id, rewrite: attempt.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as CheckRewriteResponse;
      if (!res.ok) {
        // The server's message is written for a B1 learner; the rest is logged.
        console.error('[review] check failed:', data.error ?? res.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        setRevealed(true);
        return;
      }

      if (data.sameAsOriginal) {
        setError(data.reason || "That's the same as the original. Change the mistake first.");
        return;
      }

      setCheckResult(data);
      setRevealed(true);
    } catch (err) {
      console.error('[review] check failed:', err);
      setError('We could not check your answer. Please try again.');
      setRevealed(true);
    } finally {
      setChecking(false);
    }
  }

  function clearCardState() {
    setAttempt('');
    setRevealed(false);
    setCheckResult(null);
    setError('');
    resetCardClock();
  }

  /** Move to the next card, ending the sitting if the 15 minutes are up. */
  function advanceNext() {
    // The card just answered is done; the next one only appears if there is
    // time left, which is what "finish the current card, then stop" means.
    const over = endIfTimeUp();
    clearCardState();
    if (!over) setIndex((i) => i + 1);
  }

  async function gradeCard(grade: ReviewGrade) {
    setBusy(true);
    setError('');
    const seconds = elapsedOnCard();
    try {
      const res = await fetch('/api/srs/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardId: card.id, cardType: card.type, grade, seconds }),
      });
      const data = (await res.json().catch(() => ({}))) as GradeResponse;
      if (!res.ok) {
        console.error('[review] save failed:', data.error ?? res.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }

      setFinishedCount((n) => n + 1);

      // A finished card leaves the sitting for good; it does not come back.
      if (data.finished) {
        setDoneForGood((n) => n + 1);
        setCards((current) => current.filter((_, position) => position !== index));
        clearCardState();
        // The next card slides into this index; if there is none, the sitting
        // ends and the completed branch renders.
        endIfTimeUp();
        return;
      }

      // Again brings the same card back later in this sitting, a few cards on.
      if (data.repeatInSession) {
        setCards((current) => requeueAfterAgain(current, index) as ReviewQueueCard[]);
        clearCardState();
        return;
      }

      advanceNext();
    } catch (err) {
      console.error('[review] save failed:', err);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  /** The typed answer decides the grade; the learner only chooses Easy or not. */
  async function gradeFromMarking(easy: boolean) {
    const correct = typedResult ? Boolean(checkResult?.fixed) : false;
    const grade: ReviewGrade = correct ? (easy ? 'easy' : gradeForTypedAnswer(true)) : gradeForTypedAnswer(false);
    await gradeCard(grade);
  }

  const isVocab = card.type === 'vocab';
  const isQuestion = card.type === 'error' && card.prompt_sentence.startsWith(REVIEW_QUESTION_PREFIX);
  const errorMeta = card.type === 'error' ? card.reviewMeta : undefined;
  const vocabMeta = card.type === 'vocab' ? card.vocabMeta : undefined;
  const formBox = checkResult?.formBox ?? errorMeta?.formBox ?? null;
  const hasChoices = Boolean(errorMeta && errorMeta.options.length >= 2);
  const isGapCard = Boolean(errorMeta?.kind === 'gap' || (card.type === 'error' && /_{2,}/.test(card.prompt_sentence)));
  const fallbackDiff =
    card.type === 'error' ? computeWordDiff(card.prompt_sentence, card.corrected_sentence) : [];

  const checkedTarget = checkResult ? checkResult.correctedSentence : '';
  const displayTargetSentence = card.type === 'error' ? (checkedTarget || card.corrected_sentence) : '';
  const displayExplanation =
    card.type === 'error' ? (errorMeta?.rule?.reason || checkResult?.explanation || card.explanation) : '';
  const ruleExamples = errorMeta?.rule?.examples ?? [];

  const diffTokens =
    checkResult && !checkResult.fixed
      ? checkResult.diffToTarget
      : checkResult
        ? checkResult.diffFromOriginal
        : fallbackDiff;
  const diffLabel =
    checkResult && !checkResult.fixed
      ? 'The changes (your answer → correct answer)'
      : `The changes (original → ${checkResult ? 'your answer' : 'correct answer'})`;

  const errorPromptHeading = isQuestion
    ? 'Answer this question without hints:'
    : hasChoices
      ? 'Choose the missing word(s):'
      : isGapCard
        ? 'Complete the sentence without hints:'
        : 'Fix this sentence without hints:';

  const buttonLabel = (grade: ReviewGrade) => gradeLabel(grade, { atCheck });

  return (
    <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-indigo-800">
            <RotateCcw className="h-3 w-3" />
            <span>{isVocab ? 'Word review' : `Practise your mistakes · ${card.category.replace(/_/g, ' ')}`}</span>
          </span>
          {card.type === 'error' && card.card_format && (
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-stone-600">
              {isQuestion ? 'Question' : hasChoices ? 'Choose the right form' : card.card_format === 'cloze' ? 'Complete the sentence' : 'Sentence fix'}
            </span>
          )}
          {atCheck && (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-900">
              One more check
            </span>
          )}
          <span className="text-xs text-stone-500">
            Card {index + 1} / {cards.length}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
          <span className="inline-flex items-center gap-1 font-semibold text-stone-700">
            <Clock className="h-3.5 w-3.5" />
            {timeLeftLabel(secondsLeft)}
          </span>
          <span aria-hidden>·</span>
          <span>{finishedLabel(finishedCount)}</span>
        </div>
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
        {isVocab ? (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-rose-800">Do you remember this word?</p>
            <p className="text-base font-semibold text-stone-900">
              {vocabMeta?.collocation || card.term}
            </p>
            {card.example && (
              <p className="text-sm italic text-stone-700">
                <HighlightedCollocation sentence={card.example} target={vocabMeta?.collocation || card.term} />
              </p>
            )}
            {!revealed && (
              <p className="text-xs text-stone-600">
                Say or write what it means, then check yourself.
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-wide text-rose-800">
              {errorPromptHeading}
            </p>
            <p className="text-base font-medium text-stone-900">
              &ldquo;{isQuestion ? card.prompt_sentence.slice(REVIEW_QUESTION_PREFIX.length) : card.prompt_sentence}&rdquo;
            </p>
            {card.context_sentence && card.context_sentence !== card.prompt_sentence && (
              <p className="text-xs text-stone-600">
                Context: <span className="italic">{card.context_sentence}</span>
              </p>
            )}
          </>
        )}

        {!revealed ? (
          card.hasTypedAnswer ? (
            hasChoices && errorMeta ? (
              <div className="space-y-3 pt-1">
                <div role="radiogroup" aria-label="Choose the missing word or phrase" className="flex flex-wrap gap-2">
                  {errorMeta.options.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={attempt === option}
                      disabled={checking}
                      onClick={() => setAttempt(option)}
                      className={`min-h-12 rounded-xl border-2 px-4 py-2 text-sm font-semibold transition ${
                        attempt === option
                          ? 'border-indigo-700 bg-indigo-700 text-white'
                          : 'border-stone-300 bg-white text-stone-900 hover:border-indigo-400'
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void checkAndReveal()}
                    className="min-h-11 rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
                  >
                    {checking ? 'Checking…' : attempt.trim() ? 'Check my answer' : 'Reveal answer'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 pt-1">
                <input
                  type="text"
                  value={attempt}
                  aria-label={isQuestion ? 'Your answer' : 'Your corrected sentence'}
                  onChange={(e) => setAttempt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void checkAndReveal();
                    }
                  }}
                  placeholder={
                    isQuestion
                      ? 'Type your answer…'
                      : isGapCard
                        ? 'Type the missing word(s) or full sentence…'
                        : 'Type your corrected version…'
                  }
                  className="flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void checkAndReveal()}
                  className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
                >
                  {checking ? 'Checking…' : attempt.trim() ? 'Check my answer' : 'Reveal answer'}
                </button>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800"
            >
              Show the meaning
            </button>
          )
        ) : (
          <div className="space-y-3 pt-1">
            {isVocab && (
              <>
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Meaning</p>
                    <p className="mt-0.5 font-semibold text-emerald-950">
                      {vocabMeta?.meaning || card.definition}
                    </p>
                  </div>
                  {card.example && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Example</p>
                      <p className="mt-0.5 text-xs italic text-stone-800">
                        <HighlightedCollocation sentence={card.example} target={vocabMeta?.collocation || card.term} />
                      </p>
                    </div>
                  )}
                  {vocabMeta?.extraExample && (
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Another example</p>
                      <p className="mt-0.5 text-xs italic text-stone-800">
                        <HighlightedCollocation sentence={vocabMeta.extraExample} target={vocabMeta.collocation || card.term} />
                      </p>
                    </div>
                  )}
                  {card.translation_es && (
                    <p lang="es" className="text-xs text-stone-700">
                      <span className="font-semibold text-stone-600">In Spanish: </span>
                      {card.translation_es}
                    </p>
                  )}
                </div>

                {vocabMeta && vocabMeta.practiceItems.length > 0 && (
                  <ReviewExtraPractice
                    key={card.id}
                    label="Practise this"
                    items={vocabMeta.practiceItems}
                  />
                )}
              </>
            )}

            {card.type === 'error' && checkResult?.fixed && (
              <>
                <div className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
                  <p className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                    <span>
                      {isQuestion
                        ? 'Well done! You answered without help.'
                        : 'Well done! You fixed it without help.'}
                    </span>
                  </p>
                  {!isQuestion && <p>Full sentence: {displayTargetSentence}</p>}
                  {isQuestion && <p>Answer: {displayTargetSentence}</p>}
                  {checkResult.reason && <p className="font-normal">{checkResult.reason}</p>}
                </div>
                {!isQuestion && hasRealChanges(diffTokens) && (
                  <div className="rounded-lg border border-stone-200 bg-white p-3 text-xs">
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                      The changes (original → correct answer)
                    </p>
                    <div className="leading-7">
                      {diffTokens.map((tok, i) => (
                        <span key={i}>
                          {i > 0 && ' '}
                          <span
                            className={
                              tok.type === 'removed'
                                ? 'rounded bg-rose-100 px-1 text-rose-800 line-through'
                                : tok.type === 'added'
                                  ? 'rounded bg-emerald-100 px-1 font-semibold text-emerald-900'
                                  : 'text-stone-800'
                            }
                          >
                            {tok.text}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {formBox && <FormBox formBox={formBox} />}
              </>
            )}

            {card.type === 'error' && !checkResult?.fixed && (
              <>
                {attempt.trim() && (
                  <p className="text-xs font-semibold text-amber-800">
                    Your answer: &ldquo;{attempt.trim()}&rdquo;
                    {checkResult?.reason ? ` — ${checkResult.reason}` : ' — compare your answer below.'}
                  </p>
                )}
                {!isQuestion && hasRealChanges(diffTokens) && (
                  <div className="rounded-lg border border-stone-200 bg-white p-3 text-xs">
                    <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                      {diffLabel}
                    </p>
                    <div className="leading-7">
                      {diffTokens.map((tok, i) => (
                        <span key={i}>
                          {i > 0 && ' '}
                          <span
                            className={
                              tok.type === 'removed'
                                ? 'rounded bg-rose-100 px-1 text-rose-800 line-through'
                                : tok.type === 'added'
                                  ? 'rounded bg-emerald-100 px-1 font-semibold text-emerald-900'
                                  : 'text-stone-800'
                            }
                          >
                            {tok.text}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Correct answer</p>
                    <p className="mt-0.5 font-semibold text-emerald-950">
                      {errorMeta?.collocation ? (
                        <HighlightedCollocation sentence={displayTargetSentence} target={errorMeta.collocation} />
                      ) : (
                        displayTargetSentence
                      )}
                    </p>
                  </div>
                  {displayExplanation && (
                    <p className="text-xs text-stone-800">{displayExplanation}</p>
                  )}
                  {ruleExamples.length > 0 && (
                    <div className="border-t border-emerald-200/70 pt-2">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Examples</p>
                      <ul className="mt-1 space-y-1 text-xs text-stone-700">
                        {ruleExamples.slice(0, 2).map((example) => (
                          <li key={example} className="italic">• {example}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {errorMeta?.meaning && (
                    <p className="text-xs text-stone-700">
                      <span className="font-semibold text-stone-800">Meaning: </span>
                      {errorMeta.meaning}
                    </p>
                  )}
                  {errorMeta?.extraExample && (
                    <p className="text-xs italic text-stone-700">
                      <span className="font-semibold not-italic text-stone-800">Another example: </span>
                      <HighlightedCollocation sentence={errorMeta.extraExample} target={errorMeta.collocation} />
                    </p>
                  )}
                  {errorMeta?.es && (
                    <p lang="es" className="text-xs text-stone-700">
                      <span className="font-semibold text-stone-600">In Spanish: </span>
                      {errorMeta.es}
                    </p>
                  )}
                </div>

                {formBox && <FormBox formBox={formBox} />}

                {errorMeta && errorMeta.practiceItems.length > 0 && (
                  <ReviewExtraPractice
                    key={card.id}
                    label={errorMeta.collocation ? 'Practise this' : 'Practise this rule'}
                    items={errorMeta.practiceItems}
                  />
                )}
              </>
            )}

            {/*
              The grading buttons.
              - typed and marked: Again (wrong) or Good/Easy (right). No Hard,
                and no way up from a wrong answer.
              - not typed, or answered only by recall: the four self-ratings.
              Each button says what happens next, in plain words.
            */}
            {card.type === 'error' && typedResult ? (
              <div>
                {checkResult?.fixed ? (
                  <>
                    <p className="mb-2 text-sm font-semibold text-emerald-900">
                      That is right.{' '}
                      {atCheck
                        ? 'This was your one more check, so the card is finished.'
                        : 'This card comes back once more in about a week.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void gradeFromMarking(false)}
                        className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                      >
                        {buttonLabel('good')}
                      </button>
                      {canUpgradeToEasy({ correct: true }) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void gradeFromMarking(true)}
                          className="rounded-xl border border-indigo-300 bg-white px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50"
                        >
                          {buttonLabel('easy')}
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mb-2 text-sm font-semibold text-amber-900">
                      Not this time. This card comes back later today.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void gradeFromMarking(false)}
                      className="rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                    >
                      {buttonLabel('again')}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div>
                <p className="mb-2 text-sm font-semibold">
                  How well did you remember it? Again = I forgot. Easy = I knew it at once.
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {SELF_GRADES.map((grade) => (
                    <button
                      key={grade}
                      type="button"
                      disabled={busy}
                      onClick={() => void gradeCard(grade)}
                      className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-xs font-semibold text-stone-800 transition hover:border-indigo-500 hover:bg-indigo-50 disabled:opacity-50"
                    >
                      {buttonLabel(grade)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {timeUp && !busy && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          That&rsquo;s the 15 minutes. Finish this card and the rest will wait for tomorrow.
        </p>
      )}
      {error && <p className="mt-3 text-xs font-medium text-rose-700">{error}</p>}
    </section>
  );
}
