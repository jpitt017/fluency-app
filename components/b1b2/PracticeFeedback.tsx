'use client';

import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import Link from 'next/link';
import { useId } from 'react';
import { formatMissedQuestionsNote, practiceScoreBand } from '@/lib/curriculum/week-practice.mjs';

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
  if (!missed.length) return null;
  const first = missed[0];
  return (
    <div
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
  if (error) {
    return (
      <p role="alert" className="text-sm font-medium text-red-700">
        Not saved. {error}
      </p>
    );
  }
  if (saving) return <p className="text-sm text-stone-500">Saving…</p>;
  if (!saved) return null;
  return (
    <p role="status" className="text-sm font-medium text-emerald-800">
      Saved ✓
    </p>
  );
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
  onNext,
  mistakesCount = 0,
  unfixedCount = 0,
  onOpenFix,
}: {
  title: string;
  skill: 'grammar' | 'vocabulary';
  summary: PracticeSummary;
  nextLabel: string;
  nextHref: string;
  /** Reopens step 1 and focuses the examples or words. */
  onRevisit: () => void;
  /** Scrolls in-page instead of navigating, for "#..." targets. */
  onNext?: () => void;
  mistakesCount?: number;
  unfixedCount?: number;
  onOpenFix?: () => void;
}) {
  const headingId = useId();
  const band = practiceScoreBand(summary);
  const primaryAction = ACTION_BUTTON_CLASS;
  const secondaryAction = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-indigo-700 bg-white px-4 py-2 text-sm font-semibold text-indigo-700';
  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4"
    >
      <h3 id={headingId} className="font-semibold text-emerald-900">
        {title}
      </h3>
      <p role="status" className="text-sm text-emerald-950">
        {summary.sentence}
      </p>
      {summary.reviewMistakes < summary.wrong && (
        <p className="text-sm text-amber-900">Some mistakes may not be in Review yet. Press Finish again to add them.</p>
      )}
      {summary.scoreNeedsRefresh ? (
        <>
          <p className="text-sm text-emerald-900">Your latest answers may not match this score. Press Finish again to update it.</p>
          <p className="text-sm text-amber-900">New mistakes may not be in Review yet.</p>
        </>
      ) : summary.answered < summary.total ? (
        <p className="text-sm text-emerald-900">After checking more answers, press Finish again to update your score.</p>
      ) : null}
      {mistakesCount > 0 && unfixedCount === 0 && (
        <p className="text-sm font-medium text-emerald-900">
          ✓ All {mistakesCount} {mistakesCount === 1 ? 'mistake' : 'mistakes'} checked in Fix your mistakes.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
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
          <Link href="/review" prefetch={false} className={band === 'low' ? secondaryAction : primaryAction}>
            {skill === 'grammar' ? 'Practise my mistakes' : 'Practise my words'}
          </Link>
        )}
        {(band === 'middle' || band === 'high' || band === 'none') && (
          onNext ? (
            <button type="button" onClick={onNext} className={band === 'middle' ? secondaryAction : primaryAction}>
              {nextLabel}
            </button>
          ) : (
            <a href={nextHref} className={band === 'middle' ? secondaryAction : primaryAction}>
              {nextLabel}
            </a>
          )
        )}
      </div>
    </section>
  );
}
