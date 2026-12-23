'use client';

import { useEffect, useState } from 'react';
import { formatPlanTime, PART2_PLAN_SECONDS, PART2_PLAN_TIMER_DONE, PART2_PLAN_TIMER_START } from '@/lib/b1b2/speaking-plan.mjs';

/**
 * Task 49 (1.16): an optional 1-minute planning timer for Part 2. It only
 * counts down; it never blocks recording and saves nothing.
 */
export default function PlanningTimer() {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (endsAt === null) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [endsAt]);

  const left = endsAt === null ? PART2_PLAN_SECONDS : Math.max(0, (endsAt - now) / 1000);
  const running = endsAt !== null && left > 0;
  const finished = endsAt !== null && left <= 0;

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="part2-planning-timer">
      <button
        type="button"
        onClick={() => {
          const start = Date.now();
          setNow(start);
          setEndsAt(start + PART2_PLAN_SECONDS * 1000);
        }}
        disabled={running}
        className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 text-sm font-semibold text-indigo-800 disabled:opacity-60"
      >
        {finished ? 'Start again' : PART2_PLAN_TIMER_START}
      </button>
      <span className="font-mono text-base tabular-nums text-stone-800" aria-label={`Planning time left: ${formatPlanTime(left)}`}>
        {formatPlanTime(left)}
      </span>
      <span className="text-sm text-stone-700" aria-live="polite">{finished ? PART2_PLAN_TIMER_DONE : ''}</span>
    </div>
  );
}
