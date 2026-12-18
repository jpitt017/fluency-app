'use client';

import { useEffect, useState } from 'react';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { DATA_DELETED_ELSEWHERE_EVENT, DATA_DELETED_ELSEWHERE_MESSAGE } from '@/lib/b1b2/data-deleted-elsewhere.mjs';

/**
 * Shown on any page once a request says the learner's data was deleted on
 * another device. The page's stored state has already been cleared; a plain
 * reload reads the new epoch and the saved work from the server.
 */
export default function DataDeletedElsewhereNotice() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const show = () => setShown(true);
    window.addEventListener(DATA_DELETED_ELSEWHERE_EVENT, show);
    return () => window.removeEventListener(DATA_DELETED_ELSEWHERE_EVENT, show);
  }, []);
  if (!shown) return null;
  return (
    <div role="alert" data-testid="data-deleted-elsewhere" className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-3 border-b border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <span>{DATA_DELETED_ELSEWHERE_MESSAGE}</span>
      <button type="button" className={ACTION_BUTTON_CLASS} onClick={() => window.location.reload()}>Reload</button>
    </div>
  );
}
