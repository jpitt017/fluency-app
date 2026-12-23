'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { weekTaskHrefForHash } from '@/lib/curriculum/week-tasks.mjs';

/**
 * Old links still work: /week/1#speaking-practice opens /week/1/speaking. The
 * hash never reaches the server, so the browser has to send the learner on.
 * `replace` keeps the Back button from landing on the old address again.
 */
export default function OpenWeekTaskFromHash({ week }: { week: number }) {
  const router = useRouter();
  useEffect(() => {
    function open() {
      const href = weekTaskHrefForHash(week, window.location.hash);
      if (href) router.replace(href);
    }
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [router, week]);
  return null;
}
