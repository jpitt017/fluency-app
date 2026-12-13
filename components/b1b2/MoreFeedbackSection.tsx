'use client';

import { useEffect, useState } from 'react';
import { MORE_FEEDBACK_LABEL } from '@/lib/curriculum/learner-messages.mjs';

const STORAGE_KEY = 'fluency:more-feedback-open:v1';

function readInitialOpen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // ignore storage errors
  }
  // Collapsed by default (satisfies "collapsed by default on phones").
  return false;
}

export default function MoreFeedbackSection({
  children,
}: {
  children: React.ReactNode;
}) {
  // Start collapsed so the 375 px / phone first paint matches A2 and SSR matches.
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const next = readInitialOpen();
    if (next) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: restore learner choice after mount without SSR mismatch
      setOpen(true);
    }
  }, []);

  function toggle() {
    const next = !open;
    setOpen(next);
    // The write is a side effect of the click, never of the state updater, and
    // it stores one byte — nothing heavy runs on this thread (INP hotfix).
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }

  return (
    <section aria-label={MORE_FEEDBACK_LABEL} className="rounded-xl border border-stone-200 bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="more-feedback-content"
        onClick={toggle}
        className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-stone-800"
      >
        <span>{MORE_FEEDBACK_LABEL}</span>
        <span aria-hidden="true" className="text-stone-500">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div id="more-feedback-content" className="space-y-3 border-t border-stone-200 px-4 py-3">
          {children}
        </div>
      )}
    </section>
  );
}
