'use client';

import type { ReactNode } from 'react';
import {
  LEARNER_MESSAGES,
  LEARNER_SAVE_STATES,
  verdictPanelClass,
  verdictSentence,
  verdictStyle,
} from '@/lib/curriculum/learner-messages.mjs';

/**
 * The verdict heading every task uses after a Check: "Correct.", "Nearly." or
 * "Not quite." — and "Not quite. Try again." for a typed first try.
 *
 * The colour comes from the shared verdict palette, so the same verdict is the
 * same colour in grammar, vocabulary, reading, listening, speaking and Review.
 */
export function VerdictLabel({
  verdict,
  retry = false,
  withHelp = false,
  className = '',
}: {
  verdict: 'correct' | 'nearly' | 'wrong' | 'retry';
  /** The item keeps a second try (typed answers only). */
  retry?: boolean;
  /** Correct, but the app showed a letter hint or accepted a small slip. */
  withHelp?: boolean;
  className?: string;
}) {
  return (
    <strong className={`${verdictStyle(verdict).labelClass}${className ? ` ${className}` : ''}`}>
      {verdictSentence(verdict, { retry, withHelp })}
    </strong>
  );
}

/** A bordered panel in the verdict's own colour, for a whole feedback block. */
export function VerdictPanel({
  verdict,
  className = '',
  children,
}: {
  verdict: 'correct' | 'nearly' | 'wrong' | 'retry';
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      data-verdict={verdict}
      className={`${verdictPanelClass(verdict)} space-y-1 text-sm${className ? ` ${className}` : ''}`}
    >
      {children}
    </div>
  );
}

/**
 * The save line under a Check button: "Saved ✓", "Saving…" or the one apology
 * the app shows when a save fails.
 */
export function SaveStatus({
  saved = false,
  saving = false,
  error,
  className = '',
}: {
  saved?: boolean;
  saving?: boolean;
  error?: boolean | string | null;
  className?: string;
}) {
  if (error) {
    return (
      <p role="alert" className={`text-sm font-medium text-rose-800${className ? ` ${className}` : ''}`}>
        {error === true ? LEARNER_MESSAGES.saveFailed : error}
      </p>
    );
  }
  if (saving) return <p className={`text-sm text-stone-600${className ? ` ${className}` : ''}`}>{LEARNER_SAVE_STATES.saving}</p>;
  if (!saved) return null;
  return (
    <p role="status" className={`text-sm font-medium text-emerald-800${className ? ` ${className}` : ''}`}>
      {LEARNER_MESSAGES.saved}
    </p>
  );
}
