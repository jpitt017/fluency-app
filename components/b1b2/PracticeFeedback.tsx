'use client';

import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { formatMissedQuestionsNote, practiceScoreBand } from '@/lib/curriculum/week-practice.mjs';
import { wellAndReview, type EndGroup } from '@/lib/curriculum/end-screen.mjs';
import { SaveStatus } from '@/components/b1b2/LearnerFeedback';
import EndScreen from './EndScreen';

export type MissingStepGroup = {
  stepIndex: number;
  stepNumber: number;
  stepTitle: string;
  items: { id: string; number: number; label: string }[];
};

/**
 * Clickable step menu above the step body so learners can jump freely
 * between steps without linear-only friction.
 */
export function PracticeStepMenu({
  label,
  steps,
  currentStep,
  onSelectStep,
}: {
  label: string;
  steps: { title: string; complete?: boolean }[];
  currentStep: number;
  onSelectStep: (stepIndex: number) => void;
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2">
      {steps.map((step, index) => {
        const active = index === currentStep;
        return (
          <button
            key={step.title}
            type="button"
            aria-current={active ? 'step' : undefined}
            aria-label={`${index + 1}. ${step.title}`}
            onClick={() => onSelectStep(index)}
            className={`min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
              active
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-stone-300 bg-white text-stone-700 hover:border-indigo-300 hover:bg-indigo-50'
            }`}
          >
            <span>{index + 1}. {step.title}</span>
            {step.complete && (
              <span aria-hidden="true" className={active ? ' ml-1.5 text-emerald-200' : ' ml-1.5 text-emerald-700'}>✓</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/**
 * Inline soft note shown when a learner presses "Next step →" while some
 * required items in the current step are still unanswered. No native alert/confirm.
 */
export function MissedQuestionsNote({
  missed,
  onGoToItem,
  onContinueAnyway,
}: {
  missed: { id: string; number: number }[];
  onGoToItem: (id: string) => void;
  onContinueAnyway: () => void;
}) {
  const noteRef = useRef<HTMLDivElement>(null);
  const shown = missed.length > 0;
  // The note opens because the learner pressed Next in the bar at the bottom of
  // the screen, so bring it into view and start keyboard users on it.
  useEffect(() => {
    if (!shown) return;
    noteRef.current?.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    noteRef.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
  }, [shown]);
  if (!shown) return null;
  const first = missed[0];
  return (
    <div
      ref={noteRef}
      tabIndex={-1}
      role="group"
      aria-label="Questions you missed"
      data-testid="missed-questions-note"
      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      <p className="font-semibold">{formatMissedQuestionsNote(missed)}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onGoToItem(first.id)}
          className={ACTION_BUTTON_CLASS}
        >
          Go to question {first.number}
        </button>
        <button
          type="button"
          onClick={onContinueAnyway}
          className="min-h-11 rounded-lg border border-amber-700 bg-white px-4 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-100"
        >
          Continue anyway
        </button>
      </div>
    </div>
  );
}

/**
 * List of unanswered questions grouped by step on the Finish step.
 */
export function MissingQuestionsList({
  skill,
  missingSteps,
  remaining,
  onGoToMissing,
}: {
  skill: 'grammar' | 'vocabulary';
  missingSteps: MissingStepGroup[];
  remaining: number;
  onGoToMissing: (stepIndex: number, itemId: string) => void;
}) {
  if (!missingSteps.length) return null;
  return (
    <div data-testid="missing-questions-list" className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm">
      <p className="font-semibold text-amber-950">
        Answer the last {remaining} to finish {skill} for this week.
      </p>
      <ul className="space-y-2">
        {missingSteps.map((group) => (
          <li key={group.stepIndex} className="space-y-1.5">
            <p className="font-medium text-stone-800">
              Step {group.stepNumber}: {group.stepTitle}
            </p>
            <div className="flex flex-wrap gap-2">
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onGoToMissing(group.stepIndex, item.id)}
                  className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  Go to {item.label}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The two small pieces both practices share once they can be finished: the
 * "Saved ✓" line after a check, and the panel that follows "Finish grammar" /
 * "Finish vocabulary".
 *
 * Kept together so the grammar section and the vocabulary section cannot end in
 * different ways, which is how they started.
 */

/**
 * "Saved ✓" after an answer is checked.
 *
 * It is a `role="status"`, so a screen reader announces it rather than leaving a
 * tick as a decoration. Text, not only a symbol: a tick alone is ambiguous in
 * some fonts and invisible to some assistive technology.
 */
export function SavedTick({ saved, error, saving }: { saved: boolean; error?: string; saving?: boolean }) {
  // One save line for every practice: the message and the roles come from the
  // shared module, so grammar and vocabulary cannot drift apart.
  return <SaveStatus saved={saved} error={error} saving={saving} />;
}

export type PracticeSummary = {
  answered: number;
  correct: number;
  wrong: number;
  total: number;
  reviewMistakes: number;
  sentence: string;
  /** Answers have changed since this saved snapshot. */
  scoreNeedsRefresh?: boolean;
};

/**
 * What the learner reads after finishing, and again after a reload. The server
 * supplies the score; the same thresholds choose the matching actions here.
 */
export function FinishSummary({
  title,
  skill,
  summary,
  nextLabel,
  nextHref,
  onRevisit,
  mistakesCount = 0,
  unfixedCount = 0,
  onOpenFix,
  onFinishAgain,
  finishDisabled = false,
  groups = [],
}: {
  title: string;
  skill: 'grammar' | 'vocabulary';
  summary: PracticeSummary;
  nextLabel: string;
  nextHref: string;
  /** Reopens step 1 and focuses the examples or words. */
  onRevisit: () => void;
  mistakesCount?: number;
  unfixedCount?: number;
  onOpenFix?: () => void;
  /** Sends the finish again. The bar's Finish is only on the last step, so this message carries its own button. */
  onFinishAgain: () => void;
  finishDisabled?: boolean;
  /** Marks by step, for one thing done well and one to look at again. */
  groups?: EndGroup[];
}) {
  const band = practiceScoreBand(summary);
  const needsFinish = Boolean(summary.scoreNeedsRefresh) || summary.reviewMistakes < summary.wrong;
  const primaryAction = ACTION_BUTTON_CLASS;
  const { well, review } = wellAndReview(groups);
  const groupText = (group: EndGroup) => `${group.label}: ${group.right} of ${group.total} right`;
  const extraActions = (mistakesCount > 0 && onOpenFix) || band === 'low' || band === 'middle';
  return (
    <EndScreen
      title={title}
      score={summary.sentence}
      well={well && groupText(well)}
      review={review && groupText(review)}
      next={band === 'low' ? null : { href: nextHref, label: nextLabel }}
      nextPrimary={band !== 'middle'}
      actions={extraActions ? (
        <>
          {mistakesCount > 0 && onOpenFix && (
            <button
              type="button"
              onClick={onOpenFix}
              className={unfixedCount > 0 ? primaryAction : SECONDARY_ACTION_BUTTON_CLASS}
            >
              Fix your mistakes
            </button>
          )}
          {band === 'low' && (
            <button type="button" onClick={onRevisit} className={primaryAction}>
              {skill === 'grammar' ? 'Read the examples again' : 'Look at the words again'}
            </button>
          )}
          {(band === 'low' || band === 'middle') && (
            <Link href="/review" prefetch={false} className={band === 'low' ? SECONDARY_ACTION_BUTTON_CLASS : primaryAction}>
              {skill === 'grammar' ? 'Practise my mistakes' : 'Practise my words'}
            </Link>
          )}
        </>
      ) : null}
    >
      {summary.reviewMistakes < summary.wrong && (
        <p className="text-small">Some mistakes may not be in Review yet. Press Finish again to add them.</p>
      )}
      {summary.scoreNeedsRefresh ? (
        <>
          <p className="text-small">Your latest answers may not match this score. Press Finish again to update it.</p>
          <p className="text-small">New mistakes may not be in Review yet.</p>
        </>
      ) : summary.answered < summary.total ? (
        <p className="text-small">When you check more answers, a Finish again button appears here. Press it to update your score.</p>
      ) : null}
      {needsFinish && (
        <button type="button" onClick={onFinishAgain} disabled={finishDisabled} className={SECONDARY_ACTION_BUTTON_CLASS}>
          Finish again
        </button>
      )}
      {mistakesCount > 0 && unfixedCount === 0 && (
        <p className="text-small font-semibold text-success">
          ✓ All {mistakesCount} {mistakesCount === 1 ? 'mistake' : 'mistakes'} checked in Fix your mistakes.
        </p>
      )}
    </EndScreen>
  );
}
