'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import {
  completedStepTransition,
  firstUnfinishedStep,
  neighbouringStep,
  nextStepLabel,
  stepProgressPercent,
  stepProgressText,
} from '@/lib/curriculum/learner-steps.mjs';

/**
 * One step at a time on a phone (< 640 px), the whole task on a desktop.
 *
 * The phone layout shows the step the learner is on, collapses the steps they
 * have finished to one line with ✓ and a short summary (tap to reopen), and
 * puts Back / Next directly under the step. A desktop keeps every step stacked
 * as before: the step rows, the progress bar and the Back / Next bar are
 * `sm:hidden`, and a step body is only hidden below 640 px.
 *
 * Progress is the learner's saved work, not a second store of truth: the
 * caller marks a step `done` from what the server already knows (a saved
 * take, a checked draft). A step the learner has moved past is also remembered
 * in this browser, so a feedback step they have read stays collapsed after a
 * reload even though reading it saved nothing.
 *
 * Nothing here is a gate: the step is navigation, and every control inside a
 * step behaves exactly as it does on a desktop.
 */

export type FlowStep = {
  key: string;
  /** Short label, e.g. "Record try 2". */
  label: string;
  /** One line shown when the finished step is collapsed. */
  summary: string;
  /** Finished from saved work or from this browser's step history. */
  done: boolean;
  /** An optional step never becomes the step a reload lands on. */
  optional?: boolean;
  content: ReactNode;
};

/** Steps this browser has already moved past, for this flow. */
const SEEN_LIMIT = 40;

function readSeen(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((key): key is string => typeof key === 'string').slice(-SEEN_LIMIT) : [];
  } catch {
    // A private window or a broken value: the saved work still decides.
    return [];
  }
}

function writeSeen(storageKey: string, keys: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(keys.slice(-SEEN_LIMIT)));
  } catch {
    /* storage unavailable: the step still opens for this visit */
  }
}

export default function PhoneStepFlow({
  flow,
  ariaLabel,
  steps,
  requestedStep,
}: {
  /** Stable id for this task's step history, e.g. "week-1-speaking". */
  flow: string;
  ariaLabel: string;
  steps: FlowStep[];
  /** A control inside a step may open another step (for example, Use a frame). */
  requestedStep?: { key: string } | null;
}) {
  const storageKey = `fluency:steps:${flow}`;
  const [seen, setSeen] = useState<string[]>([]);
  // The effect below reads this browser's history; every calculation during a
  // render uses the same value as the server, so hydration stays identical.
  const seenRef = useRef<string[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(() => firstUnfinishedStep(steps));
  const openKeyRef = useRef(openKey);
  const flowRef = useRef<HTMLDivElement | null>(null);
  // Completion can arrive immediately after the learner opens a step. Sync
  // before paint so the following passive completion effect sees that step,
  // not the one that was open on the previous render.
  useLayoutEffect(() => {
    openKeyRef.current = openKey;
  }, [openKey]);

  const isDone = useCallback(
    (step: Pick<FlowStep, 'key' | 'done'>) => step.done || seen.includes(step.key),
    [seen],
  );

  const doneNow = useCallback(
    (step: Pick<FlowStep, 'key' | 'done'>) => step.done || seenRef.current.includes(step.key),
    [],
  );

  // Restore this browser's step history once, after the server-rendered page
  // has matched the client. Until then the first unfinished step is open, which
  // is also what the server laid out. Sync the list in a layout effect so the
  // completion and restore effects read this committed render's steps.
  const stepsRef = useRef(steps);
  useLayoutEffect(() => {
    stepsRef.current = steps;
  }, [steps]);
  const completionState = JSON.stringify(steps.map((step) => [step.key, step.done]));
  const previousDoneRef = useRef(new Map<string, boolean>(steps.map((step) => [step.key, step.done])));

  useEffect(() => {
    const stored = readSeen(storageKey);
    if (!stored.length) return;
    // The update is a frame away so the first paint still matches the server.
    const frame = requestAnimationFrame(() => {
      seenRef.current = stored;
      setSeen(stored);
      setOpenKey(firstUnfinishedStep(stepsRef.current.map((step) => ({ ...step, done: step.done || stored.includes(step.key) }))));
    });
    return () => cancelAnimationFrame(frame);
  }, [storageKey]);

  // A saved check can turn the open step from unfinished to finished and add
  // its next step in one render. Record the step as visited before advancing;
  // relying only on an explicit Next tap loses this history for saved work.
  useEffect(() => {
    const current = stepsRef.current;
    const previousDone = previousDoneRef.current;
    previousDoneRef.current = new Map<string, boolean>(current.map((step) => [step.key, step.done]));

    const completedKey = openKeyRef.current;
    if (!completedKey) return;
    const transition = completedStepTransition(
      current,
      completedKey,
      previousDone.get(completedKey),
      seenRef.current,
      SEEN_LIMIT,
    );
    if (!transition) return;

    seenRef.current = transition.seen;
    writeSeen(storageKey, transition.seen);
    setSeen(transition.seen);
    // Do not cancel this frame if a refresh adds later steps before it runs.
    // The guard preserves any deliberate navigation made by the learner.
    requestAnimationFrame(() => {
      setOpenKey((open) => open === completedKey ? transition.nextKey : open);
    });
  }, [completionState, storageKey]);

  const open = steps.find((step) => step.key === openKey) ?? steps[0] ?? null;
  const currentIndex = open ? Math.max(0, steps.findIndex((step) => step.key === open.key)) : 0;
  const countedSteps = steps.filter((step) => !step.optional);
  const currentCountedIndex = open?.optional
    ? Math.max(0, countedSteps.findIndex((step) => steps.indexOf(step) > currentIndex))
    : Math.max(0, countedSteps.findIndex((step) => step.key === open?.key));
  const total = countedSteps.length;

  const goTo = useCallback((key: string | null, markSeen?: FlowStep) => {
    if (!key) return;
    if (markSeen && !doneNow(markSeen)) {
      const next = Array.from(new Set([...seenRef.current, markSeen.key]));
      seenRef.current = next;
      writeSeen(storageKey, next);
      setSeen(next);
    }
    setOpenKey(key);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => {
      const section = Array.from(
        flowRef.current?.querySelectorAll<HTMLElement>('[data-step-key]') ?? [],
      ).find((candidate) => candidate.dataset.stepKey === key);
      section?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
      // A writing box in the step that just opened measured itself while it had
      // no layout box; ask it to measure again now.
      window.dispatchEvent(new CustomEvent('learner-step:open'));
    });
  }, [doneNow, storageKey]);

  useEffect(() => {
    if (!requestedStep || !stepsRef.current.some(({ key }) => key === requestedStep.key)) return;
    const frame = requestAnimationFrame(() => goTo(requestedStep.key));
    return () => cancelAnimationFrame(frame);
  }, [requestedStep, goTo]);

  if (!steps.length || !open) return null;

  const previous = neighbouringStep(steps, open.key, -1);
  const following = neighbouringStep(steps, open.key, 1);

  return (
    <div ref={flowRef} data-step-flow={flow} aria-label={ariaLabel} role="group" className="scroll-mt-28 space-y-3 sm:scroll-mt-20">
      {/* Phone only: where the learner is, and how much is left. */}
      <div className="space-y-1 sm:hidden">
        {open.optional ? (
          <p className="text-sm font-medium text-stone-700" data-testid={`${flow}-progress-text`}>
            Optional warm-up — this does not count for your week.
          </p>
        ) : (
          <>
            <h3 className="text-sm font-medium text-stone-700" data-testid={`${flow}-progress-text`}>
              {stepProgressText(currentCountedIndex + 1, total)}: {open.label}
            </h3>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-stone-200"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={currentCountedIndex + 1}
              aria-label={stepProgressText(currentCountedIndex + 1, total)}
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all"
                style={{ width: `${stepProgressPercent(currentCountedIndex + 1, total)}%` }}
              />
            </div>
          </>
        )}
      </div>

      {steps.map((step, index) => {
        const isOpen = step.key === open.key;
        const finished = isDone(step);
        // A step after the one the learner is on stays out of a phone's way;
        // a desktop shows every step, as the page always has.
        const ahead = index > currentIndex;
        return (
          <section
            key={step.key}
            data-step-key={step.key}
            data-step-open={isOpen ? 'true' : 'false'}
            className={`scroll-mt-28 sm:scroll-mt-20 ${ahead ? 'hidden sm:block' : ''}`}
          >
            <button
              type="button"
              onClick={() => goTo(step.key)}
              aria-expanded={isOpen}
              aria-controls={`${flow}-step-${step.key}`}
              data-testid={`${flow}-step-${step.key}`}
              className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left sm:hidden ${
                isOpen ? 'border-indigo-300 bg-indigo-50/60' : 'border-stone-200 bg-stone-50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" className={finished ? 'font-semibold text-emerald-700' : 'text-stone-500'}>
                  {finished ? '✓' : index + 1}
                </span>
                <span className="truncate text-sm font-semibold text-stone-900">{step.label}</span>
                {step.optional ? <span className="shrink-0 text-xs text-stone-500">optional</span> : null}
              </span>
              <span className="shrink-0 text-xs text-stone-600">
                {finished && !isOpen ? step.summary : null}
              </span>
            </button>
            <div id={`${flow}-step-${step.key}`} className={isOpen ? 'mt-2' : 'mt-2 hidden sm:block'}>
              {step.content}
            </div>
          </section>
        );
      })}

      {/* Phone only: Back and Next sit directly under the step, so the next
          action is never a scroll away. A desktop keeps its own flows. */}
      <div className="flex flex-wrap items-center gap-2 sm:hidden">
        <button
          type="button"
          onClick={() => goTo(previous?.key ?? null)}
          disabled={!previous}
          className={SECONDARY_ACTION_BUTTON_CLASS}
        >
          ← Back
        </button>
        {following ? (
          // D1: the step body owns the single primary (Check, Record, Save);
          // the phone's Next is navigation, so it wears the secondary style.
          <button type="button" onClick={() => goTo(following.key, open)} className={SECONDARY_ACTION_BUTTON_CLASS}>
            {nextStepLabel(following.label)}
          </button>
        ) : null}
      </div>
    </div>
  );
}
