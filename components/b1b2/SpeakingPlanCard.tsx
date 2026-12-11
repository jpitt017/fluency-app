'use client';

import { useEffect, useState, type ReactNode } from 'react';
import {
  PLAN_TIMER_SECONDS,
  formatPlanClock,
} from '@/lib/b1b2/speaking-plan.mjs';
import type { SpeakingRoute } from '@/lib/curriculum/speaking-route.mjs';

type Props = {
  part: 'part2' | 'part3';
  goal: string;
  prompt?: string;
  phrases?: string[];
  route?: SpeakingRoute | null;
  children?: ReactNode;
};

export default function SpeakingPlanCard({ part, goal, prompt = '', phrases = [], route = null, children }: Props) {
  const [notes, setNotes] = useState('');
  const [timer, setTimer] = useState<{ phase: 'idle' | 'running' | 'done' | 'skipped'; seconds: number }>({
    phase: 'idle', seconds: PLAN_TIMER_SECONDS,
  });
  useEffect(() => {
    if (timer.phase !== 'running' || timer.seconds <= 0) return;
    const id = setTimeout(() => setTimer((current) => current.phase !== 'running'
      ? current
      : current.seconds <= 1 ? { phase: 'done', seconds: 0 } : { ...current, seconds: current.seconds - 1 }), 1000);
    return () => clearTimeout(id);
  }, [timer]);

  if (part === 'part3') {
    return (
      <details className="rounded-lg border border-indigo-100 bg-white/90 px-3 py-1.5 text-sm">
        <summary className="min-h-8 cursor-pointer py-1 font-semibold text-indigo-900">My notes ▾</summary>
        <label className="block pb-2 text-xs text-stone-600">
          Notes for the discussion
          <textarea
            aria-label="Part 3 notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={600}
            rows={2}
            className="mt-1 max-h-20 w-full resize-y overflow-y-auto rounded-md border border-indigo-200 p-2 text-sm"
          />
        </label>
      </details>
    );
  }

  const startTimer = () => setTimer({ phase: 'running', seconds: PLAN_TIMER_SECONDS });
  return (
    <section
      data-testid="speaking-plan-card"
      aria-label="Plan before Part 2"
      className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4"
    >
      <h3 className="text-sm font-bold text-indigo-900">1 · Plan before your long turn</h3>
      {prompt && <p className="text-sm text-stone-800"><strong>Prompt:</strong> {prompt}</p>}
      {route ? (
        <>
          <p className="text-sm text-stone-800"><strong>Your route prompt:</strong> {route.prompt}</p>
          <div className="text-sm text-stone-800">
            <strong>Your route:</strong>
            <ol aria-label="Speaking route" className="mt-1.5 space-y-1.5">
              {route.route.map((item, index) => (
                <li key={item.step} className="rounded-lg border border-indigo-100 bg-white p-2">
                  <p className="text-sm font-medium text-indigo-950">{index + 1} · {item.step}</p>
                  <p className="mt-0.5 text-xs text-stone-500">{item.language}</p>
                </li>
              ))}
            </ol>
            {route.languageNote && <p className="mt-1.5 text-xs font-medium text-indigo-800">{route.languageNote}</p>}
            {phrases.length > 0 && <p className="mt-1 text-xs text-stone-700"><strong>Key phrases:</strong> {phrases.join(' · ')}</p>}
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-stone-800"><strong>Goal:</strong> {goal}.</p>
          {phrases.length > 0 && <p className="text-sm text-stone-800"><strong>Key phrases:</strong> {phrases.join(' · ')}</p>}
        </>
      )}
      {children}
      {route && (
        <div className="text-sm text-stone-800">
          <strong>After you record:</strong>
          <ul aria-label="After-recording checklist" className="mt-1 space-y-0.5">
            {route.checklist.map((item) => <li key={item} className="text-xs text-stone-600">☐ {item}</li>)}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {timer.phase === 'running' ? (
          <>
            <span aria-live="polite" className="font-mono font-semibold text-indigo-900">Plan time left: {formatPlanClock(timer.seconds)}</span>
            <button type="button" onClick={() => setTimer({ phase: 'skipped', seconds: 0 })} className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 font-semibold text-indigo-900">Skip plan timer</button>
          </>
        ) : timer.phase === 'skipped' ? (
          <p aria-live="polite" className="text-stone-600">Plan timer skipped — continue when you&apos;re ready.</p>
        ) : timer.phase === 'done' ? (
          <p aria-live="polite" className="font-semibold text-emerald-800">Plan time finished — you&apos;re ready to record.</p>
        ) : (
          <button type="button" onClick={startTimer} className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 font-semibold text-indigo-900">Start 60-second plan</button>
        )}
      </div>
    </section>
  );
}
