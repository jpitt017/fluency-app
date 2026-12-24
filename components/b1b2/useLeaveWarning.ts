'use client';

import { useEffect } from 'react';
import { clickLeavesPage, KEPT_RECORDING_LEAVE_WARNING } from '@/lib/b1b2/kept-recording.mjs';

/** After "Leave", the page may still need a moment: do not ask a second time. */
const ASK_AGAIN_AFTER_MS = 10_000;

/**
 * While `active`, ask before the learner loses a recording: when they close or
 * reload the page, tap a link in the app, or use the browser's Back button.
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let leavingUntil = 0;
    let returning = false;
    const leaving = () => performance.now() < leavingUntil;
    const confirmed = () => {
      if (!window.confirm(KEPT_RECORDING_LEAVE_WARNING)) return false;
      leavingUntil = performance.now() + ASK_AGAIN_AFTER_MS;
      return true;
    };

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leaving()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    const onClick = (event: MouseEvent) => {
      if (leaving() || !clickLeavesPage(event, window.location.href) || confirmed()) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // The address has already changed when popstate arrives. This listener runs
    // before the router's, so the page itself is still here: go forward again.
    const onPopState = (event: PopStateEvent) => {
      if (returning) {
        returning = false;
        event.stopImmediatePropagation();
        return;
      }
      if (leaving() || confirmed()) return;
      event.stopImmediatePropagation();
      returning = true;
      window.history.forward();
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPopState, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('popstate', onPopState, true);
    };
  }, [active]);
}
