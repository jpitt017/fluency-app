'use client';

import { useEffect, useState } from 'react';

type Usage = { daily_unit_limit: number; daily_units_remaining: number };

/** "AI feedback left today: 96 of 120", shown straight away (task 49 · 7.53). */
export default function AiUsageDisclosure() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const response = await fetch('/api/ai/usage', { cache: 'no-store', credentials: 'same-origin' });
        const result = await response.json() as Usage | { error?: string };
        if (!response.ok) throw new Error('error' in result ? result.error : undefined);
        if (active) setUsage(result as Usage);
      } catch (error) {
        if (active) setMessage(error instanceof Error && error.message ? error.message : 'We cannot show your AI feedback right now.');
      }
    })();
    return () => { active = false; };
  }, []);

  const limit = usage ? Math.max(1, usage.daily_unit_limit) : 1;
  const remaining = usage ? Math.max(0, Math.min(usage.daily_units_remaining, limit)) : 0;
  const share = usage ? remaining / limit : 0;
  const label = `AI feedback left today: ${remaining} of ${limit}`;

  return <div className="mt-4 rounded-xl border border-stone-200 p-4" aria-live="polite">
    {message && <p className="text-sm text-stone-600">{message}</p>}
    {!usage && !message && <p className="text-sm text-stone-600">Checking your AI feedback…</p>}
    {usage && <>
      <p className="font-medium">{label}</p>
      <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-stone-200" role="progressbar"
        aria-valuemin={0} aria-valuemax={limit} aria-valuenow={remaining} aria-valuetext={label} aria-label="AI feedback left today">
        <div className={`h-full rounded-full ${remaining === 0 ? 'bg-stone-400' : share <= 0.25 ? 'bg-amber-500' : 'bg-emerald-600'}`}
          style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <p className="mt-1 text-sm text-stone-600">It starts again every night at midnight (Madrid time).</p>
    </>}
  </div>;
}
