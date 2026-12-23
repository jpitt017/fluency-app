'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { practiceToolHrefForHash } from '@/lib/curriculum/practice-tools.mjs';

/** Old links still work: /labs?week=1#writing opens /labs/writing?week=1. */
export default function OpenPracticeToolFromHash({ week }: { week: number | null }) {
  const router = useRouter();
  useEffect(() => {
    function open() {
      const href = practiceToolHrefForHash(window.location.hash, week);
      if (href) router.replace(href);
    }
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, [router, week]);
  return null;
}
