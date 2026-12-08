'use client';

import { useEffect, useState } from 'react';
import {
  PLAN_TIMER_SECONDS,
  formatPlanClock,
  planKeyPhrases,
  planStructureLine,
} from '@/lib/b1b2/speaking-plan.mjs';
import type { SpeakingRoute } from '@/lib/curriculum/speaking-route.mjs';

type Props = {
  part: 'part2' | 'part3';
  /** The goal of the part. Fixed wording, so the card works for every week. */
  goal: string;
  /** The week's own key phrases when they exist; generic ones top the list up. */
  phrases?: string[];
  /** The week's authored speaking route (Part 2 only). Weeks without one yet
   * fall back to the generic goal/structure/phrase lines. */
  route?: SpeakingRoute | null;
  /** True while this part's record button is recording: the notes box then
   * collapses into a sticky bar so it stays on screen while you speak. */
  recording?: boolean;
};

const CARD_LABELS = {
  part2: 'Plan · before your long turn (Part 2)',
  part3: 'Plan · before you discuss (Part 3)',
};

/**
 * The short planning card shown before Part 2 and before Part 3. With an
 * authored route (weeks that have one) it shows the clearer prompt, the
 * numbered route with the language for each step, and the after-recording
 * checklist the learner also uses at the self-check; otherwise the generic
 * goal, structure and three key phrases. A skippable 60-second "Plan" timer
 * and an optional notes box are always here, and the notes box stays visible
 * while a recording is running (the card collapses to a sticky notes bar).
 */
export default function SpeakingPlanCard({
  part,
  goal,
  phrases = [],
  route = null,
  recording = false,
}: Props) {
  const [notes, setNotes] = useState('');
  const [timer, setTimer] = useState<{ phase: 'idle' | 'running' | 'done' | 'skipped'; seconds: number }>({
    phase: 'idle',
    seconds: PLAN_TIMER_SECONDS,
  });

  useEffect(() => {
    if (timer.phase !== 'running' || timer.seconds <= 0) return;
    const id = setTimeout(() => {
      setTimer((current) => {
        if (current.phase !== 'running') return current;
        if (current.seconds <= 1) return { phase: 'done', seconds: 0 };
        return { ...current, seconds: current.seconds - 1 };
      });
    }, 1000);
    return () => clearTimeout(id);
  }, [timer]);

  const structureLine = planStructureLine(part);
  const keyPhrases = planKeyPhrases(part, phrases);
  const showRoute = Boolean(route) && part === 'part2';
  const notesBox = (
    <label className="block text-sm font-medium text-stone-800">
      Notes (optional)
      <textarea
        aria-label="Plan notes (optional)"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        maxLength={600}
        rows={2}
        placeholder="Jot anything you want in view while you record."
        className="mt-1 w-full rounded-lg border border-indigo-200 bg-white p-2 font-normal"
      />
    </label>
  );

  return (
    <section
      data-testid="speaking-plan-card"
      aria-label={part === 'part2' ? 'Plan before Part 2' : 'Plan before Part 3'}
      className={
        recording
          ? 'sticky top-0 z-40 rounded-xl border border-indigo-300 bg-white/95 p-3 shadow-lg backdrop-blur-sm'
          : 'space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4'
      }
    >
      {recording ? (
        <>
          <p className="text-xs font-semibold text-indigo-800">
            Your plan notes stay on screen while you record.
          </p>
          {notesBox}
        </>
      ) : (
        <>
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
            {CARD_LABELS[part]}
          </p>
          {showRoute && route ? (
            <>
              <p className="text-sm text-stone-800">
                <strong>Prompt:</strong> {route.prompt}
              </p>
              <div className="text-sm text-stone-800">
                <strong>Your route:</strong>
                <ol aria-label="Speaking route" className="mt-1.5 space-y-1.5">
                  {route.route.map((item, index) => (
                    <li
                      key={item.step}
                      className="rounded-lg border border-indigo-100 bg-white p-2"
                    >
                      <p className="text-sm font-medium text-indigo-950">
                        {index + 1} · {item.step}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-500">{item.language}</p>
                    </li>
                  ))}
                </ol>
                {route.languageNote && (
                  <p className="mt-1.5 text-xs font-medium text-indigo-800">{route.languageNote}</p>
                )}
              </div>
              <div className="text-sm text-stone-800">
                <strong>After you record:</strong>
                <ul aria-label="After-recording checklist" className="mt-1 space-y-0.5">
                  {route.checklist.map((item) => (
                    <li key={item} className="text-xs text-stone-600">
                      ☐ {item}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-stone-800">
                <strong>Goal:</strong> {goal}.
              </p>
              {structureLine && (
                <p className="text-sm text-stone-800">
                  <strong>Structure:</strong> {structureLine}.
                </p>
              )}
              <div className="text-sm text-stone-800">
                <strong>Key phrases:</strong>
                <ul aria-label="Three key phrases" className="mt-1.5 flex flex-wrap gap-1.5">
                  {keyPhrases.map((phrase) => (
                    <li
                      key={phrase}
                      className="rounded-full border border-indigo-200 bg-white px-2.5 py-0.5 text-xs font-medium text-indigo-950"
                    >
                      {phrase}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {timer.phase === 'running' ? (
              <>
                <span aria-live="polite" className="font-mono font-semibold text-indigo-900">
                  Plan time left: {formatPlanClock(timer.seconds)}
                </span>
                <button
                  type="button"
                  onClick={() => setTimer({ phase: 'skipped', seconds: 0 })}
                  className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 font-semibold text-indigo-900"
                >
                  Skip plan timer
                </button>
              </>
            ) : (
              <>
                {timer.phase === 'done' && (
                  <p aria-live="polite" className="font-semibold text-emerald-800">
                    Plan time finished — you&apos;re ready to record.
                  </p>
                )}
                {timer.phase === 'skipped' && (
                  <p aria-live="polite" className="text-stone-600">
                    Plan timer skipped — continue when you&apos;re ready.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setTimer({ phase: 'running', seconds: PLAN_TIMER_SECONDS })}
                  className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 font-semibold text-indigo-900"
                >
                  Start 60-second plan
                </button>
              </>
            )}
          </div>
          {notesBox}
        </>
      )}
    </section>
  );
}
