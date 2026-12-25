'use client';

import { distinctLines } from '@/lib/curriculum/feedback-lines.mjs';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { useRef, useState } from 'react';
import ReadyBox, { usePageReady } from './ReadyBox';
import { useAutoGrowTextarea } from './useAutoGrow';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import { DiffSentence, FormBox, NextItemButton, TryLabel } from './FeedbackBits';
import { verdictTextClass } from '@/lib/curriculum/learner-messages.mjs';
import type { OpenAnswerNotice } from '@/lib/curriculum/open-answer.mjs';
import OpenAnswerPanel from './OpenAnswerPanel';
import { VerdictLabel } from './LearnerFeedback';

type Feedback = {
  onTarget: boolean;
  correct?: boolean;
  verdict?: 'correct' | 'nearly' | 'wrong' | 'retry';
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  withHelp?: boolean;
  answer?: string;
  corrected: string;
  reason?: string | null;
  whyNot?: string | null;
  note?: string | null;
  good: string;
  tip: string;
  missingWord?: string | null;
  extraWord?: string | null;
  hint?: string | null;
  formBox?: PerfectFormBox | null;
  addedToReview: boolean;
};

/**
 * The answer box shared by the places on /week/[n] that ask the learner to
 * write their own sentence: grammar "Fix it" rewrites and vocabulary step 7.
 *
 * It only ever receives `week` and `id`; the target form and the answer key stay
 * on the server until the second check.
 */
export default function SentenceBox({
  week,
  id,
  prompt,
  label,
  signedIn,
  rows = 2,
  onChecked,
  onNotice,
  initialNotice = null,
  initialAnswer,
  initialTries = 0,
  freezeWhileChecking = false,
}: {
  week: number;
  id: string;
  prompt: string;
  label?: string;
  signedIn: boolean;
  rows?: number;
  onChecked?: (onTarget: boolean, answer: string, feedback?: Feedback) => void;
  /** The answer has no mark: it was not checked, or it is good English for another task. */
  onNotice?: (notice: OpenAnswerNotice) => void;
  /** The same, restored from the server after a reload. */
  initialNotice?: OpenAnswerNotice | null;
  /** Prevent a result for an older draft appearing beside an edited sentence. */
  freezeWhileChecking?: boolean;
  /**
   * What the learner wrote last time, restored from the server so a reload does
   * not empty the box. It is only the sentence they wrote: the feedback comes
   * back with the next check.
   */
  initialAnswer?: string;
  /** Server-side try counter, so a reload returns to "Try 2 of 2". */
  initialTries?: number;
}) {
  const [answer, setAnswer] = useState(initialAnswer ?? '');
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  // A phone gets at least three lines and grows as the learner writes; the
  // desktop box keeps its authored `rows`.
  useAutoGrowTextarea(boxRef, answer, { minRows: Math.max(rows, 3) });
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [notice, setNotice] = useState<OpenAnswerNotice | null>(initialNotice);
  const [tries, setTries] = useState(initialTries);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(notice ?? feedback);
  const ready = usePageReady();

  async function check() {
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/week/sentence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, id, answer }),
      });
      const data = (await response.json()) as Feedback & { notice?: OpenAnswerNotice; error?: string };
      if (!response.ok) {
        console.error('[sentence] check failed:', data.error ?? response.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }
      requestFeedbackScroll();
      setNotice(data.notice ?? null);
      if (data.notice) {
        onNotice?.(data.notice);
        return;
      }
      setFeedback(data);
      setTries(data.tries ?? 1);
      if (!data.retry) onChecked?.(data.onTarget, answer, data);
    } catch (err) {
      console.error('[sentence] check failed:', err);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const inputId = `sentence-${id}`;
  const wrongResolved = Boolean(feedback && !feedback.retry && !feedback.onTarget);
  const showTry = !feedback?.onTarget && (feedback?.tries ?? tries) < 2;

  return (
    <div className="space-y-2 rounded-xl bg-stone-50 p-4">
      <label htmlFor={inputId} className="block font-medium">
        {prompt}
      </label>
      <ReadyBox value={answer} className="min-h-24 w-full rounded-lg border border-stone-300 bg-white p-2 text-base leading-6 sm:text-sm">
        <textarea
          id={inputId}
          ref={boxRef}
          value={answer}
          rows={rows}
          maxLength={600}
          disabled={freezeWhileChecking && busy}
          onChange={(event) => {
            setAnswer(event.target.value);
            setFeedback(null);
            setNotice(null);
          }}
          aria-describedby={`${inputId}-help`}
          className="w-full rounded-lg border border-stone-300 bg-white p-2 text-base leading-6 sm:text-sm"
          placeholder={label ?? 'Write your sentence here.'}
        />
      </ReadyBox>
      <p id={`${inputId}-help`} className="text-sm text-stone-600">
        Write your sentences and press Check. The app will give you feedback.
      </p>
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          disabled={!ready || !signedIn || busy || !answer.trim() || (wrongResolved && (feedback?.tries ?? 0) >= 2)}
          onClick={check}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        {showTry && <TryLabel tries={tries + 1} />}
      </div>
      {notice && (
        <div ref={feedbackRef} role="status">
          <OpenAnswerPanel notice={notice} />
        </div>
      )}
      {feedback && !notice && (
        <div
          ref={feedbackRef}
          role="status"
          data-verdict={feedback.onTarget ? 'correct' : feedback.verdict === 'nearly' ? 'nearly' : 'not-quite'}
          className={`space-y-1 rounded-lg border border-stone-200 bg-white p-3 text-sm ${verdictTextClass(feedback.onTarget ? 'correct' : feedback.verdict === 'nearly' ? 'nearly' : 'wrong')}`}
        >
          {feedback.retry ? (
            <>
              <p><VerdictLabel verdict={feedback.verdict === 'nearly' ? 'nearly' : 'wrong'} retry /></p>
              {feedback.good && <p>{feedback.good}</p>}
              {feedback.hint && <p>{feedback.hint}</p>}
            </>
          ) : feedback.onTarget ? (
            <>
              <p><VerdictLabel verdict="correct" withHelp={feedback.withHelp} /></p>
              <p>{feedback.answer || answer}</p>
              {distinctLines([feedback.good, feedback.note]).map((line) => <p key={line}>{line}</p>)}
              {feedback.formBox && <FormBox formBox={feedback.formBox} />}
            </>
          ) : (
            <>
              <p>
                <VerdictLabel verdict={feedback.verdict === 'nearly' ? 'nearly' : 'wrong'} />{' '}
                {feedback.missingWord && <> You missed one word: <strong>{feedback.missingWord}</strong>.</>}
                {feedback.extraWord && <> You added one word: <strong>{feedback.extraWord}</strong>.</>}
              </p>
              <p><span className="font-semibold">Your answer:</span> {feedback.answer || answer}</p>
              {feedback.corrected && (
                <p>
                  <span className="font-semibold">Better:</span>{' '}
                  <DiffSentence original={feedback.answer || answer} corrected={feedback.corrected} />
                </p>
              )}
              {/* The AI's tip can repeat the authored rule; say it once. */}
              {distinctLines([feedback.reason, feedback.whyNot, feedback.good, feedback.tip]).map((line) => <p key={line}>{line}</p>)}
              {feedback.formBox && <FormBox formBox={feedback.formBox} />}
              <NextItemButton id={id} />
            </>
          )}
          {feedback.addedToReview && (
            <p className="text-stone-600">I added this to your Review cards so you can practise it again.</p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
