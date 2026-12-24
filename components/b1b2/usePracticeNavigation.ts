'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';

/** Focus without the browser's implicit jump, then scroll the section to top. */
function focusAndScroll(section: HTMLElement | null, heading: HTMLElement | null) {
  if (!section || !heading) return;
  heading.focus({ preventScroll: true });
  const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  section.scrollIntoView({ behavior, block: 'start' });
  // A step can change height as its controls mount. Chromium may retarget a
  // native smooth scroll to that later layout, leaving the heading far above
  // the sticky header. Repeat the same destination on the next frame, after
  // the step has settled, so the heading always lands below the header.
  requestAnimationFrame(() => {
    const margin = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
    window.scrollTo({ top: section.getBoundingClientRect().top + window.scrollY - margin, behavior });
  });
}

/** An element to focus and scroll to, or the caller's own way to place the focus. */
type FocusTarget = RefObject<HTMLElement | null> | (() => void);

/** Used only after a learner action, never on the initial page load. */
export function usePracticeNavigation() {
  const sectionRef = useRef<HTMLElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const targetRef = useRef<FocusTarget | null>(null);
  const [navigation, setNavigation] = useState(0);

  useEffect(() => {
    if (!navigation) return;
    // A step's content may not exist until after navigation has rendered it.
    const requested = targetRef.current;
    if (typeof requested === 'function') {
      requested();
      return;
    }
    const target = requested?.current;
    if (target) focusAndScroll(target, target);
    else focusAndScroll(sectionRef.current, stepHeadingRef.current);
  }, [navigation]);

  return {
    sectionRef,
    stepHeadingRef,
    // The effect runs after React has rendered the new step or word page.
    focusStep: (target?: FocusTarget) => {
      targetRef.current = target ?? null;
      setNavigation((value) => value + 1);
    },
  };
}
