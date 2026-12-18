'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import {
  ADULT_BANNER_BUTTON,
  ADULT_BANNER_TEXT,
  ADULT_UNDER_18_TEXT,
  adultConfirmationMetadata,
} from '@/lib/auth/adult-confirmation.mjs';

/**
 * Task 47 · item 8: a one-time 18+ confirmation for accounts created before
 * sign-up asked for it. It never blocks the app; once confirmed, the account's
 * metadata holds the date and the banner is not shown again.
 */
export default function AdultConfirmationBanner() {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');

  async function confirm() {
    setState('saving');
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ data: adultConfirmationMetadata() });
      if (error) throw error;
      setState('done');
      router.refresh();
    } catch {
      setState('error');
    }
  }

  if (state === 'done') return null;
  return (
    <div role="region" aria-label="Adults only" className="border-b border-amber-200 bg-amber-50">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-stone-800 sm:px-6">
        <div className="space-y-0.5">
          <p className="font-medium">{ADULT_BANNER_TEXT}</p>
          <p className="text-xs text-stone-600">
            {ADULT_UNDER_18_TEXT.replace(' on the Privacy page.', ' on the ')}
            <Link href="/privacy" className="font-medium text-indigo-700 underline">Privacy page</Link>.
          </p>
          {state === 'error' && <p className="text-xs text-red-700">That did not save. Please try again.</p>}
        </div>
        <button
          type="button"
          onClick={confirm}
          disabled={state === 'saving'}
          className="min-h-11 cursor-pointer rounded-xl bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:bg-indigo-400"
        >
          {state === 'saving' ? 'Saving…' : ADULT_BANNER_BUTTON}
        </button>
      </div>
    </div>
  );
}
