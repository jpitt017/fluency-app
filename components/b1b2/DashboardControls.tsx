'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { PACE_OPTIONS, STUDY_PACE_INCLUDES, studyPaceHours, weeklyGoalText } from '@/lib/curriculum/study-pace.mjs';

export function WeeklyPaceSelector({
  currentHours,
}: {
  currentHours: number;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [hours, setHours] = useState(() => studyPaceHours(currentHours));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  const dailyMinutes = Math.round((hours * 60) / 7);

  async function selectHours(nextHours: number) {
    const deletionEpoch = browserDeletionGeneration();
    const previousHours = hours;
    setHours(nextHours);
    setSaving(true);
    setStatus('');
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Sign in required.');
      const { error } = await supabase
        .from('curriculum_preferences')
        .upsert({ user_id: user.id, target_hours_per_week: nextHours, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
        .setHeader(DELETION_EPOCH_HEADER, deletionEpoch);
      if (error) throw error;
      setStatus(LEARNER_MESSAGES.saved);
      router.refresh();
    } catch {
      setHours(previousHours);
      setStatus(LEARNER_MESSAGES.saveFailed);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Study pace</p>
          <h2 className="mt-0.5 font-serif text-lg font-semibold text-stone-900">
            {weeklyGoalText(hours)}
            <span className="ml-2 font-sans text-xs font-medium text-stone-500">
              · about {dailyMinutes} minutes a day
            </span>
          </h2>
          <p className="mt-1 text-sm text-stone-600">{STUDY_PACE_INCLUDES}</p>
        </div>
        {status && <span role="status" className="text-xs font-semibold text-emerald-700">{status}</span>}
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        {PACE_OPTIONS.map((opt) => {
          const active = hours === opt.hours;
          return (
            <button
              key={opt.hours}
              type="button"
              disabled={saving}
              aria-pressed={active}
              onClick={() => selectHours(opt.hours)}
              className={`min-h-11 rounded-xl border px-2.5 py-2 text-left transition ${
                active
                  ? 'border-indigo-700 bg-indigo-50 text-indigo-950 ring-1 ring-indigo-200'
                  : 'border-stone-200 bg-white text-stone-700 hover:border-indigo-300'
              }`}
            >
              <span className="block text-sm font-bold">{opt.hint}</span>
              <span className="block text-xs text-stone-600">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
