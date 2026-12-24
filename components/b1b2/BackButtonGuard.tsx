'use client';

import { useLayoutEffect } from 'react';

type Guard = (event: PopStateEvent) => void;
let guard: Guard | null = null;

/** The page that has something to lose sees Back before the router does. */
export function setBackButtonGuard(next: Guard | null) {
  guard = next;
}

/**
 * Listens for the browser's Back button from the root layout, before the
 * router. Browsers call the window's popstate listeners in the order they were
 * added, so a listener added by a page is too late: the router has already
 * opened the other page. A layout effect here runs before the router's effect.
 */
export default function BackButtonGuard() {
  useLayoutEffect(() => {
    const onPopState = (event: PopStateEvent) => guard?.(event);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  return null;
}
