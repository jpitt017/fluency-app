'use client';

import { distinctLines } from '@/lib/curriculum/feedback-lines.mjs';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Clock, RotateCcw, Sparkles } from 'lucide-react';
import {
  computeWordDiff,
  hasRealChanges,
  normalizeSentenceForCompare,
  type DiffToken,
} from '@/lib/b1b2/diff';
import { gradeLabel, nextReviewText, type ReviewGrade } from '@/lib/b1b2/fsrs';
import {
  PRACTISE_ANYWAY_CARDS,
  SESSION_END_MESSAGE,
  SESSION_SECONDS,
  canUpgradeToEasy,
  estimateSeconds,
  gradeForTypedAnswer,
  minutesLabel,
  requeueAfterAgain,
  tomorrowLabel,
  type planQueue,
  reviewCountLine,
} from '@/lib/b1b2/review-queue.mjs';
import { cardSeconds as clockCardSeconds, hasSessionEnded, nowMs, secondsSince } from '@/lib/b1b2/review-clock.mjs';
import { isRewritePrompt, REWRITE_INSTRUCTION } from '@/lib/curriculum/learner-instructions.mjs';
import { REVIEW_QUESTION_PREFIX, isTrueFalseCard, reviewCardLabel, typedOnlyPart } from '@/lib/b1b2/review-card-format.mjs';
import type { ReviewQueueCard } from '@/lib/b1b2/types';
import ReviewExtraPractice, { HighlightedCollocation } from './ReviewExtraPractice';
import { FormBox } from './FeedbackBits';
import RecordedClipButton from './RecordedClipButton';
import { verdictSentence } from '@/lib/curriculum/learner-messages.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';

const SELF_GRADES: ReviewGrade[] = ['again', 'hard', 'good', 'easy'];

type Plan = ReturnType<typeof planQueue>;

interface CheckRewriteResponse {
  /** Missing when nobody could check the answer: see `unchecked`. */
  fixed?: boolean;
  /** The check did not work. This is not a wrong answer, and it sets no grade. */
  unchecked?: boolean;
  nearly?: boolean;
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  hint?: string | null;
  sameAsOriginal?: boolean;
  blockedByRecentReveal?: boolean;
  mastered?: boolean;
  xpAwarded?: number;
  reason?: string | null;
  diffFromOriginal: DiffToken[];
  diffToTarget: DiffToken[];
  correctedSentence: string | null;
  explanation: string;
  formBox?: PerfectFormBox | null;
  error?: string;
}

/** No verdict came back, for any reason: the learner compares and decides. */
const UNCHECKED: CheckRewriteResponse = {
  unchecked: true, diffFromOriginal: [], diffToTarget: [], correctedSentence: null, explanation: '',
};

interface GradeResponse {
  finished?: boolean;
  fsrs?: { interval_days?: number };
  repeatInSession?: boolean;
  error?: string;
}

function groupDiffRuns(tokens: DiffToken[]): { type: DiffToken['type']; text: string }[] {
  const runs: { type: DiffToken['type']; text: string }[] = [];
  for (const token of tokens) {
    const prev = runs[runs.length - 1];
    if (prev && prev.type === token.type) {
      prev.text = `${prev.text} ${token.text}`;
    } else {
      runs.push({ type: token.type, text: token.text });
    }
  }
  return runs;
}

function WordDiffLine({ tokens }: { tokens: DiffToken[] }) {
  const runs = groupDiffRuns(tokens);

  return (
    <div className="leading-7">
      {runs.map((run, i) => (
        <span key={`${run.type}-${i}`}>
          {i > 0 && ' '}
          {run.type === 'removed' ? (
            <del className="rounded bg-stone-200 px-1.5 py-0.5 text-stone-700 line-through">
              {run.text}
            </del>
          ) : run.type === 'added' ? (
            <mark className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-900">{run.text}</mark>
          ) : (
            <span className="text-stone-800">{run.text}</span>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * The Review page.
 *
 * Grading follows the marking, not the learner's opinion, wherever there is
 * something to mark:
 *
 * - typed cards get 2 tries: 1st wrong try shows "Not quite. Try again." + a
 *   hint without the answer; 2nd wrong try shows "Your answer → Better", the
 *   reason, the form box (if any), and sets Again;
 * - a right typed answer shows "✓ Correct" and offers Good or Easy with the
 *   real date FSRS gives the card, followed by a short confirmation;
 * - a card with no typed answer keeps all four buttons.
 *
 * The sitting has three limits, all decided on the server and passed in as
 * `plan`: 20 cards a day, 10 new cards a day, and 15 minutes.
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
  const [sessionTotal, setSessionTotal] = useState(initialCards.length);
  const [sessionEstimatedSeconds, setSessionEstimatedSeconds] = useState(
    Math.min(SESSION_SECONDS, estimateSeconds(initialCards)),
  );
  const [attempt, setAttempt] = useState('');
  const [tries, setTries] = useState(0);
  const [retryActive, setRetryActive] = useState(false);
  const [retryHint, setRetryHint] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckRewriteResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [gradeConfirmation, setGradeConfirmation] = useState<string | null>(null);
  // Cards graded in this sitting (drives the completion summary).
  const [sessionDone, setSessionDone] = useState(0);
  // Cards graded today overall (including prior sittings today).
  const [finishedCount, setFinishedCount] = useState(plan.reviewedToday);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [error, setError] = useState('');
  const [reviewMore, setReviewMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [endedByTime, setEndedByTime] = useState(false);
  const [tomorrow, setTomorrow] = useState<number | null>(null);
  const [practisedAhead, setPractisedAhead] = useState(false);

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

  // The count is read when the sitting ends, so today's grades are in it.
  const sittingOver = completed || endedByTime;
  useEffect(() => {
    if (!sittingOver) return;
    let active = true;
    fetch('/api/review/more', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { tomorrow?: number } | null) => { if (active) setTomorrow(typeof data?.tomorrow === 'number' ? data.tomorrow : null); })
      .catch(() => { /* The line is left out when the count cannot be read. */ });
    return () => { active = false; };
  }, [sittingOver]);

  const secondsLeft = Math.max(0, SESSION_SECONDS - elapsed);
  const timeUp = elapsed >= SESSION_SECONDS;

  /** Lift the daily cap, or bring forward cards that are not due yet (`ahead`). */
  const loadMore = useCallback(async (ahead = false) => {
    setLoadingMore(true);
    setError('');
    try {
      const response = await fetch('/api/review/more', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ahead }),
      });
      const data = (await response.json().catch(() => null)) as { cards?: ReviewQueueCard[]; error?: string } | null;
      if (!response.ok || !data) {
        console.error('[review] load more failed:', data?.error ?? response.status);
        setError(data?.error || 'We could not load your cards. Please try again.');
        return;
      }
      const extra = data.cards ?? [];
      if (ahead) setPractisedAhead(true);
      else setReviewMore(true);
      if (extra.length === 0) {
        if (ahead) setError('You have no cards to practise yet.');
        router.refresh();
        return;
      }
      setCards(extra);
      setIndex(0);
      setSessionTotal(extra.length);
      setSessionEstimatedSeconds(Math.min(SESSION_SECONDS, estimateSeconds(extra)));
      setSessionDone(0);
      setTries(0);
      setRetryActive(false);
      setRetryHint(null);
      setGradeConfirmation(null);
      setAttempt('');
      setRevealed(false);
      setCheckResult(null);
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
    const doneCount = sessionDone > 0 ? sessionDone : finishedCount;
    const emptyWithoutWork = sessionDone === 0 && finishedCount === 0 && !endedByTime;
    return (
      <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 text-center">
        <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-700" />
        <h3 className="mt-2 font-serif text-lg font-bold text-emerald-950">
          {emptyWithoutWork ? 'Nothing to practise today' : 'Done for today ✓'}
        </h3>
        {gradeConfirmation && (
          <p role="status" className="mt-1 text-xs font-semibold text-emerald-800">
            {gradeConfirmation}
          </p>
        )}
        <p className="mt-1 text-sm text-emerald-900">
          {endedByTime && `${SESSION_END_MESSAGE} `}
          {doneCount > 0
            ? `You reviewed ${doneCount} ${doneCount === 1 ? 'card' : 'cards'}.`
            : moreWaiting
              ? 'You have already done your cards today.'
              : 'Come back tomorrow!'}
          {tomorrow !== null && ` ${tomorrowLabel(tomorrow)}`}
        </p>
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
        {!moreWaiting && !practisedAhead && !timeUp && !endedByTime && (
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadMore(true)}
            className="mt-4 min-h-11 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
          >
            {loadingMore ? 'Loading…' : `Practise anyway (${PRACTISE_ANYWAY_CARDS} cards)`}
          </button>
        )}
        {error && <p className="mt-2 text-xs font-medium text-rose-700">{error}</p>}
      </section>
    );
  }

  const card = cards[index];
  const unchecked = Boolean(checkResult?.unchecked);
  const typedResult = Boolean(checkResult && 'fixed' in checkResult && !checkResult.retry);
  // Extra words are word cards too: they are answered by recall.
  const isVocab = card.type !== 'error';
  const isQuestion = card.type === 'error' && card.prompt_sentence.startsWith(REVIEW_QUESTION_PREFIX);
  const isTrueFalse = isQuestion && isTrueFalseCard(card.corrected_sentence);
  const isRewrite = card.type === 'error' && !isQuestion && isRewritePrompt(card.prompt_sentence);
  const errorMeta = card.type === 'error' ? card.reviewMeta : undefined;
  const vocabMeta = card.type === 'vocab' ? card.vocabMeta : undefined;
  const formBox = checkResult?.formBox ?? errorMeta?.formBox ?? null;
  const hasChoices = Boolean(errorMeta && errorMeta.options.length >= 2);
  // Nobody checked this typed answer, so ours is one of the correct ones. A
  // card with choices has only one, so it keeps the normal label.
  const compareOnly = unchecked && !hasChoices;
  const isGapCard = Boolean(errorMeta?.kind === 'gap' || (card.type === 'error' && /_{2,}/.test(card.prompt_sentence)));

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
      setRetryActive(false);
      setRetryHint(null);
      setRevealed(true);
      setChecking(false);
    }
  }

  async function checkAndReveal() {
    setError('');
    setGradeConfirmation(null);
    if (!attempt.trim()) {
      await revealWithoutTrying();
      return;
    }

    setChecking(true);
    try {
      const nextAttempt = hasChoices ? 1 : tries + 1;
      const res = await fetch('/api/review/check-rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: card.id,
          rewrite: attempt.trim(),
          attempt: nextAttempt,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as CheckRewriteResponse;
      if (!res.ok) {
        console.error('[review] check failed:', data.error ?? res.status);
        // A limit has its own reason, and that reason helps. The rest is one message.
        if (res.status === 429 && data.error) setError(data.error);
        setRetryActive(false);
        setCheckResult(UNCHECKED);
        setRevealed(true);
        return;
      }

      if (data.sameAsOriginal) {
        setError(data.reason || "That's the same as the original. Change the mistake first.");
        return;
      }

      if (data.retry && !data.fixed) {
        setTries(nextAttempt);
        setRetryActive(true);
        setRetryHint(data.hint ?? null);
        setRevealed(false);
        return;
      }

      setTries(nextAttempt);
      setRetryActive(false);
      setRetryHint(null);
      setCheckResult(data);
      setRevealed(true);
    } catch (err) {
      console.error('[review] check failed:', err);
      setRetryActive(false);
      setCheckResult(UNCHECKED);
      setRevealed(true);
    } finally {
      setChecking(false);
    }
  }

  function clearCardState(keepConfirmation = false) {
    setAttempt('');
    setTries(0);
    setRetryActive(false);
    setRetryHint(null);
    setRevealed(false);
    setCheckResult(null);
    setReporting(false);
    setReportReason('');
    if (!keepConfirmation) setGradeConfirmation(null);
    setError('');
    resetCardClock();
  }

  async function submitCardReport(reasonOverride?: string) {
    const reason = (reasonOverride ?? reportReason).trim();
    if (!reason) {
      setError('Please tell us briefly why you are reporting this card.');
      return;
    }
    setReportBusy(true);
    setError('');
    try {
      const res = await fetch('/api/review/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cardId: card.id,
          cardType: card.type,
          reason,
          learnerAnswer: attempt.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setError(data.error || 'Could not report this card. Please try again.');
        return;
      }
      setGradeConfirmation('Card reported and hidden from your review.');
      setCards((current) => current.filter((_, position) => position !== index));
      clearCardState(true);
      endIfTimeUp();
    } catch {
      setError('Could not report this card. Please try again.');
    } finally {
      setReportBusy(false);
    }
  }

  /** Move to the next card, ending the sitting if the 15 minutes are up. */
  function advanceNext(keepConfirmation = false) {
    const over = endIfTimeUp();
    clearCardState(keepConfirmation);
    if (!over) setIndex((i) => i + 1);
  }

  async function gradeCard(grade: ReviewGrade, confirm = false) {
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
        setGradeConfirmation(null);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }

      if (confirm) setGradeConfirmation(`You will see this card again ${nextReviewText(data.fsrs?.interval_days ?? 1)}.`);
      setFinishedCount((n) => n + 1);
      setSessionDone((n) => n + 1);

      if (data.finished) {
        setCards((current) => current.filter((_, position) => position !== index));
        clearCardState(confirm);
        endIfTimeUp();
        return;
      }

      if (data.repeatInSession) {
        setCards((current) => requeueAfterAgain(current, index) as ReviewQueueCard[]);
        clearCardState(confirm);
        return;
      }

      advanceNext(confirm);
    } catch (err) {
      console.error('[review] save failed:', err);
      setGradeConfirmation(null);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  /** The typed answer decides the grade; the learner only chooses Easy or not. */
  async function gradeFromMarking(easy: boolean) {
    const correct = typedResult ? Boolean(checkResult?.fixed) : false;
    const grade: ReviewGrade = correct ? (easy ? 'easy' : gradeForTypedAnswer(true)) : gradeForTypedAnswer(false);
    await gradeCard(grade, correct);
  }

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
  // A gap has no words of its own to compare: the changes would mix the empty
  // gap, the brackets and the answer. The full sentence is enough.
  const showChanges = !isQuestion && !isGapCard && hasRealChanges(diffTokens);

  const errorPromptHeading = isTrueFalse
    ? 'True or false?'
    : isQuestion
    ? 'Answer this question without hints:'
    : hasChoices
      ? 'Choose the missing word(s):'
      : isGapCard
        ? 'Complete the sentence without hints:'
        : isRewrite
          ? REWRITE_INSTRUCTION
          : 'Fix this sentence without hints:';

  const cardLabel = reviewCardLabel({
    type: isVocab ? 'vocab' : 'error',
    category: card.type === 'error' ? card.category : 'collocation',
    cardFormat: card.type === 'error' ? card.card_format : 'fix_sentence',
    isQuestion,
    isTrueFalse,
    isRewrite,
    hasChoices,
    isGap: isGapCard,
    isParticiple: Boolean(errorMeta?.isParticiple),
    isVocabulary: Boolean(errorMeta?.isVocabulary),
  });

  const remainingInSitting = Math.max(0, cards.length - index);
  const currentCardNumber = Math.min(
    Math.max(1, sessionTotal),
    Math.max(1, sessionTotal - remainingInSitting + 1),
  );
  const remainingEstimatedSeconds = Math.min(secondsLeft, estimateSeconds(cards.slice(index)));
  const progressTimeText = timeUp
    ? "time's up — finish this card"
    : `${minutesLabel(remainingEstimatedSeconds)} left`;

  const showContext =
    card.type === 'error'
    && Boolean(card.context_sentence)
    && normalizeSentenceForCompare(card.context_sentence ?? '') !== normalizeSentenceForCompare(card.prompt_sentence);

  const buttonLabel = (grade: ReviewGrade) => gradeLabel(grade, card);

  return (
    <div className="space-y-4">
      {sessionTotal > 0 && (
        <div className="space-y-0.5 rounded-xl bg-stone-100 px-4 py-2.5 text-stone-800">
          <p className="text-sm font-semibold">
            <span data-testid="review-count">{reviewCountLine(sessionTotal, reviewMore ? 0 : plan.remaining)}</span>
          </p>
          <p className="text-xs text-stone-600">{minutesLabel(sessionEstimatedSeconds)}</p>
        </div>
      )}

      {gradeConfirmation && !revealed && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900"
        >
          {gradeConfirmation}
        </p>
      )}

      <section className="rounded-2xl border border-indigo-200 bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-indigo-800">
              <RotateCcw className="h-3 w-3" />
              <span>{cardLabel}</span>
            </span>
          </div>
          <p className="inline-flex items-center gap-1 text-xs font-semibold text-stone-700">
            <Clock className="h-3.5 w-3.5 text-stone-500" />
            <span>
              Card {currentCardNumber} of {Math.max(1, sessionTotal)} · {progressTimeText}
            </span>
          </p>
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
              {vocabMeta?.audioUrl && <RecordedClipButton key={card.id} audioUrl={vocabMeta.audioUrl} word={card.term} />}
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
              {showContext && (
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
                      className={ACTION_BUTTON_CLASS}
                    >
                      {checking ? 'Checking…' : attempt.trim() ? 'Check my answer' : 'Reveal answer'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  {retryActive && (
                    <div
                      role="status"
                      className="space-y-1 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900"
                    >
                      <p className="font-semibold"><span aria-hidden="true">✗ </span>{verdictSentence('wrong', { retry: true })}</p>
                      {retryHint && <p>{retryHint}</p>}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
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
                      className={ACTION_BUTTON_CLASS}
                    >
                      {checking ? 'Checking…' : attempt.trim() ? 'Check my answer' : 'Reveal answer'}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className={ACTION_BUTTON_CLASS}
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
                        {vocabMeta?.meaning || card.definition || (card.type === 'extra' && <>
                          This word has no meaning yet. <a href={`/week/${card.week_number}/${card.skill}`} className="underline">Open the text</a> and tap the word to see it.
                        </>)}
                      </p>
                      {card.type === 'extra' && card.meaning_source === 'ai' && (
                        <p className="mt-1 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-800">Made with AI</p>
                      )}
                    </div>
                    {/* The sentence on the front stays on the screen, so it is not repeated here. */}
                    {vocabMeta?.extraExample && normalizeSentenceForCompare(vocabMeta.extraExample) !== normalizeSentenceForCompare(card.example ?? '') && (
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
                      <span>{verdictSentence('correct')}</span>
                    </p>
                    {!isQuestion && typedOnlyPart(attempt, displayTargetSentence, card.prompt_sentence) && <p>Full sentence: {displayTargetSentence}</p>}
                    {isQuestion && <p>Answer: {displayTargetSentence}</p>}
                    {checkResult.reason && <p className="font-normal">{checkResult.reason}</p>}
                  </div>
                  {showChanges && (
                    <div className="rounded-lg border border-stone-200 bg-white p-3 text-xs">
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                        The changes (original → correct answer)
                      </p>
                      <WordDiffLine tokens={diffTokens} />
                    </div>
                  )}
                  {formBox && <FormBox formBox={formBox} />}
                </>
              )}

              {card.type === 'error' && !checkResult?.fixed && (
                <>
                  {unchecked && (
                    <div role="status" data-testid="review-unchecked" className="space-y-2 rounded-lg border border-stone-300 bg-white p-3 text-sm text-stone-800">
                      <p><span className="font-semibold">Your answer:</span> {attempt.trim()}</p>
                      <p className="font-semibold">We couldn&rsquo;t check your answer. Compare it with this one:</p>
                    </div>
                  )}
                  {attempt.trim() && !unchecked && (
                    <div className="space-y-2 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-rose-900">
                        Your answer → Better
                      </p>
                      <p className="text-stone-800">
                        <span aria-hidden="true" className="font-semibold text-rose-900">✗ </span><span className="font-semibold">Your answer:</span> {attempt.trim()}
                      </p>
                      <p className="font-semibold text-emerald-950">
                        Better: {displayTargetSentence}
                      </p>
                      {showChanges && (
                        <WordDiffLine tokens={diffTokens} />
                      )}
                    </div>
                  )}
                  {!attempt.trim() && showChanges && (
                    <div className="rounded-lg border border-stone-200 bg-white p-3 text-xs">
                      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">
                        The changes (original → correct answer)
                      </p>
                      <WordDiffLine tokens={diffTokens} />
                    </div>
                  )}
                  <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">{compareOnly ? 'One correct answer' : 'Correct answer'}</p>
                      <p className="mt-0.5 font-semibold text-emerald-950">
                        {errorMeta?.collocation ? (
                          <HighlightedCollocation sentence={displayTargetSentence} target={errorMeta.collocation} />
                        ) : (
                          displayTargetSentence
                        )}
                      </p>
                      {compareOnly && (
                        <p className="mt-1 text-stone-800">Your answer can be different and still be correct.</p>
                      )}
                    </div>
                    {displayExplanation && (
                      <p className="text-xs text-stone-800">
                        {unchecked && <span className="font-semibold">About this answer: </span>}
                        {displayExplanation}
                      </p>
                    )}
                    {checkResult?.reason && distinctLines([displayExplanation, checkResult.reason]).includes(checkResult.reason.trim()) && (
                      <p className="text-xs text-stone-700">{checkResult.reason}</p>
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

              {card.type === 'error' && typedResult ? (
                <div>
                  {checkResult?.fixed ? (
                    <>
                      <p className="mb-2 text-sm font-semibold text-emerald-900">
                        How easy was it?
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void gradeFromMarking(false)}
                          className={ACTION_BUTTON_CLASS}
                        >
                          {buttonLabel('good')}
                        </button>
                        {canUpgradeToEasy({ correct: true }) && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void gradeFromMarking(true)}
                            className={SECONDARY_ACTION_BUTTON_CLASS}
                          >
                            {buttonLabel('easy')}
                          </button>
                        )}
                      </div>
                      {gradeConfirmation && (
                        <p role="status" className="mt-2 text-xs font-semibold text-emerald-900">
                          {gradeConfirmation}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="mb-2 text-sm font-semibold text-stone-800">
                        Not this time. This card comes back later today.
                      </p>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void gradeFromMarking(false)}
                        className={ACTION_BUTTON_CLASS}
                      >
                        {buttonLabel('again')}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <div>
                  <p className="mb-2 text-sm font-semibold">
                    How well did you remember it?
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

        <div className="mt-4 border-t border-stone-100 pt-3">
          {!reporting ? (
            <button
              type="button"
              disabled={busy || reportBusy}
              onClick={() => {
                setReporting(true);
                setError('');
              }}
              className="inline-flex min-h-11 items-center text-xs font-medium text-stone-600 underline-offset-2 hover:text-stone-800 hover:underline disabled:opacity-50"
            >
              Report this card
            </button>
          ) : (
            <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
              <p className="text-xs font-semibold text-stone-800">
                Why are you reporting this card? It will be hidden from your review and sent to a teacher.
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Wrong answer',
                  'Changed my meaning',
                  'Unclear rule',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={reportBusy}
                    onClick={() => setReportReason(preset)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      reportReason === preset
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-stone-300 bg-white text-stone-700 hover:border-indigo-400'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={reportReason}
                aria-label="Reason for reporting this card"
                maxLength={500}
                disabled={reportBusy}
                onChange={(e) => setReportReason(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void submitCardReport();
                  }
                }}
                placeholder="Write a short reason…"
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs text-stone-900 focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={reportBusy || !reportReason.trim()}
                  onClick={() => void submitCardReport()}
                  className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {reportBusy ? 'Sending…' : 'Send report & hide card'}
                </button>
                <button
                  type="button"
                  disabled={reportBusy}
                  onClick={() => {
                    setReporting(false);
                    setReportReason('');
                  }}
                  className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
