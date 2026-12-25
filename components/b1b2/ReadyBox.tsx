'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

const never = () => () => {};

/**
 * False in the page the server sent, true from the moment its scripts run.
 * A page opened inside the app is ready at once.
 */
export function usePageReady(): boolean {
  return useSyncExternalStore(never, () => true, () => false);
}

/**
 * A typed box that stays closed until the page can keep the words.
 *
 * On a slow phone the page is on the screen before its scripts run, and React
 * never hears about words typed then: they disappear, or Check sends the older
 * saved answer. So the box itself is not on the page yet. Turning it off with
 * `disabled` is not enough: a browser can put words from an earlier visit back
 * into a box in the server's page, even words from before "Delete my data".
 */
export default function ReadyBox({ value = '', className, children }: {
  /** The saved answer, shown while the box is closed. */
  value?: string;
  /** The look and height of the box, so the page does not move when it opens. */
  className: string;
  children: ReactNode;
}) {
  if (usePageReady()) return children;
  return (
    <span data-closed-box className={`block whitespace-pre-wrap break-words ${className}`}>
      {value || <span className="text-ink-soft">Loading…</span>}
    </span>
  );
}
