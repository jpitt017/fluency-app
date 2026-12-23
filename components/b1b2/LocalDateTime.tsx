'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** "19 Dec 2026, 10:05" in the learner's own time zone, always British style. */
export default function LocalDateTime({ iso, className }: { iso: string; className?: string }) {
  const local = useSyncExternalStore(never, () => true, () => false);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const label = date.toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    ...(local ? {} : { timeZone: 'UTC' }),
  });
  return <time dateTime={iso} className={className}>{label}</time>;
}
