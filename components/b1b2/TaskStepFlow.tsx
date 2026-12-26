'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { completedStepTransition, firstUnfinishedStep, neighbouringStep } from '@/lib/curriculum/learner-steps.mjs';
import { taskBarNextText } from '@/lib/curriculum/week-tasks.mjs';
import TaskBar, { type TaskBarAction } from './TaskBar';
import TaskStepper from './TaskStepper';
import { usePracticeNavigation } from './usePracticeNavigation';
import { useRecordingListener } from './useRecordingSignal';

/**
 * Speaking and writing, one step at a time (task 49 · 7.46, 7.48), with the same
 * stepper and bottom bar as the other tasks on a phone and on a computer.
 *
 * Every step stays mounted and only the open one is shown, so a recording, a
 * draft or a chosen phrase is never lost by moving between steps.
 *
 * Progress is the learner's saved work, not a second store of truth: the
 * caller marks a step `done` from what the server already knows (a saved
 * take, a checked draft). A step the learner has moved past is also remembered
 * in this browser, so a feedback step they have read stays finished after a
 * reload even though reading it saved nothing.
 *
 * Nothing here is a gate: a learner can open any step from the stepper.
 */

export type FlowStep = {
  key: string;
  /** Short label, e.g. "Record try 2". */
  label: string;
  /** Finished from saved work or from this browser's step history. */
  done: boolean;
  /** An optional step never becomes the step a reload lands on. */
  optional?: boolean;
  /** Nothing else to press here, so Next takes the main colour. */
  nextPrimary?: boolean;
  /**
   * The result of this step is shown in the next step, so finishing it opens
   * that step (try 1 → Feedback). Leave it out when the result appears here:
   * the learner stays, and moves on with Next.
   */
  opensNext?: boolean;
  /**
   * This step is part of the task but is not open yet, for example Feedback
   * before a recording. It is counted and listed, so the total never changes,
   * but nothing can open it.
   */
  later?: boolean;
  /**
   * The learner chose not to do this step (a second draft). It is still counted
   * and listed, with the word "Skipped" and no tick, and Next goes past it.
   */
  skipped?: boolean;
  content: ReactNode;
};

/**
 * A step that a control inside another step opens. `focus` runs once the step is
 * really open, instead of the usual focus on its heading.
 */
export type RequestedStep = { key: string; focus?: () => void };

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

export default function TaskStepFlow({
  flow,
  ariaLabel,
  label,
  steps: allSteps,
  requestedStep,
  week,
  next: nextTask,
  intro,
  footer,
}: {
  /** Stable id for this task's step history, e.g. "week-1-speaking". */
  flow: string;
  ariaLabel: string;
  steps: FlowStep[];
  /** A control inside a step may open another step (for example, Use a frame). */
  requestedStep?: RequestedStep | null;
  /** "Speaking" or "Writing", for the names of the stepper and the bar. */
  label: string;
  week: number;
  next: { href: string; label: string };
  /** Above the open step: the task itself, and anything to report. */
  intro?: ReactNode | ((step: { key: string; first: boolean }) => ReactNode);
  /** Under every step, such as the learner's saved recordings. */
  footer?: ReactNode;
}) {
  const storageKey = `fluency:steps:${flow}`;
  const steps = allSteps.filter((step) => !step.later && !step.skipped);
  const [seen, setSeen] = useState<string[]>([]);
  // The effect below reads this browser's history; every calculation during a
  // render uses the same value as the server, so hydration stays identical.
  const seenRef = useRef<string[]>([]);
  const [openKey, setOpenKey] = useState<string | null>(() => firstUnfinishedStep(steps));
  const openKeyRef = useRef(openKey);
  const { sectionRef, stepHeadingRef, focusStep } = usePracticeNavigation();
  const [recording, setRecording] = useState(false);
  useRecordingListener(setRecording);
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
  // Only a step whose result is in the next step (`opensNext`) moves the
  // learner; any other finished step stays open and Next takes the main colour.
  // A layout effect: the history is stored in the same commit that shows the
  // step as done. A passive effect ran later, so a reload in between lost it.
  useLayoutEffect(() => {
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
      if (openKeyRef.current !== completedKey || transition.nextKey === completedKey) return;
      setOpenKey((open) => open === completedKey ? transition.nextKey : open);
      // The button they pressed is gone with its step, so move the focus on too.
      focusStep();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- focusStep only sets state
  }, [completionState, storageKey]);

  const open = steps.find((step) => step.key === openKey) ?? steps[0] ?? null;
  const currentIndex = open ? Math.max(0, allSteps.findIndex((step) => step.key === open.key)) : 0;

  const goTo = useCallback((key: string | null, markSeen?: FlowStep, focus?: () => void) => {
    if (!key) return;
    if (markSeen && !doneNow(markSeen)) {
      const next = Array.from(new Set([...seenRef.current, markSeen.key]));
      seenRef.current = next;
      writeSeen(storageKey, next);
      setSeen(next);
    }
    setOpenKey(key);
    focusStep(focus);
    // A writing box in the step that just opened measured itself while it had
    // no layout box; ask it to measure again now.
    requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('learner-step:open')));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- focusStep only sets state
  }, [doneNow, storageKey]);

  useEffect(() => {
    if (!requestedStep || !stepsRef.current.some(({ key }) => key === requestedStep.key)) return;
    const frame = requestAnimationFrame(() => goTo(requestedStep.key, undefined, requestedStep.focus));
    return () => cancelAnimationFrame(frame);
  }, [requestedStep, goTo]);

  if (!steps.length || !open) return null;

  const previous = neighbouringStep(steps, open.key, -1);
  const following = neighbouringStep(steps, open.key, 1);
  const counted = allSteps.filter((step) => !step.optional);
  const back: TaskBarAction = previous
    ? { text: 'Back', label: `Back to ${previous.label}`, onClick: () => goTo(previous.key), disabled: recording }
    : { text: 'Back', label: `Back to Week ${week}`, href: `/week/${week}` };
  // The step owns the one main action (Record, Check, Save), so Next is quiet
  // until the step is finished.
  const primary = Boolean(open.nextPrimary) || isDone(open);
  const forward: TaskBarAction = following
    ? { text: 'Next', label: `Next: ${following.label}`, onClick: () => goTo(following.key, open), disabled: recording, primary }
    : { text: taskBarNextText(nextTask.label), label: nextTask.label, href: nextTask.href, primary };

  return (
    <div
      ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }}
      data-step-flow={flow}
      aria-label={ariaLabel}
      role="group"
      className="flex flex-1 flex-col gap-4"
    >
      <TaskStepper
        label={`${label} steps`}
        steps={allSteps.map((step) => ({ title: step.label, complete: !step.later && !step.skipped && isDone(step), optional: step.optional, later: step.later, skipped: step.skipped }))}
        current={currentIndex}
        headingRef={stepHeadingRef}
        disabled={recording}
        onSelect={(index) => goTo(allSteps[index].key)}
      />
      {typeof intro === 'function' ? intro({ key: open.key, first: !previous }) : intro}
      {steps.map((step) => (
        <div
          key={step.key}
          id={`${flow}-step-${step.key}`}
          data-step-key={step.key}
          data-step-open={step.key === open.key ? 'true' : 'false'}
          hidden={step.key !== open.key}
          className="space-y-4"
        >
          {step.content}
        </div>
      ))}
      {footer}
      <div className="mt-auto" />
      <TaskBar
        label={`${label} navigation`}
        back={back}
        next={forward}
        position={open.optional ? 'Optional step' : `Step ${counted.indexOf(open) + 1} of ${counted.length}`}
        detail={recording ? 'Recording…' : null}
      />
    </div>
  );
}
