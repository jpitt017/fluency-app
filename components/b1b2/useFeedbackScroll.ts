'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';

/**
 * Scroll a feedback/verdict area into view after a Check, so the learner on a
 * phone does not have to hunt for it.
 *
 * - Scrolls smoothly (or instantly with reduced motion) with the feedback at
 *   the top of the screen and the next action button visible below it.
 * * Moves focus to the feedback for screen readers via aria-live="polite".
 * - Does nothing when the feedback is already inside the viewport, so the
 *   page never jumps unnecessarily. With `always` it still scrolls: when a tall
 *   panel closes as the feedback opens, the browser goes back to the old
 *   position as soon as the page grows again, unless the page itself scrolled.
 */
export function useFeedbackScroll() {
  const didScrollRef = useRef(false);

  const scrollFeedbackIntoView = useCallback((feedbackRef: RefObject<HTMLElement | null>, { always = false }: { always?: boolean } = {}) => {
    const element = feedbackRef.current;
    if (!element || typeof window === 'undefined') return;

    // Do not jump the page when the feedback is already visible.
    const rect = element.getBoundingClientRect();
    // On a task page the bar at the bottom covers the last part of the screen.
    const bar = document.querySelector<HTMLElement>('[data-task-bar]');
    const bottom = (window.innerHeight || document.documentElement.clientHeight) - (bar?.offsetHeight ?? 0);
    // The sticky site header covers the first part of it.
    const top = Math.max(0, document.querySelector('header')?.getBoundingClientRect().bottom ?? 0);
    const alreadyVisible = rect.top >= top && rect.bottom <= bottom;
    if (alreadyVisible && !always) return;

    // Announce to screen readers without interrupting the learner.
    element.setAttribute('aria-live', 'polite');
    element.setAttribute('aria-atomic', 'true');

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Answer cards carry their own ✓ and ✗, so bring the whole question into view:
    // the cards first, then the explanation under them.
    const target = (bar && element.closest<HTMLElement>('[data-answer-item]')) || element;
    target.scrollIntoView({
      behavior: reducedMotion || always ? 'instant' : 'smooth',
      block: 'start',
    });

    didScrollRef.current = true;
  }, []);

  return { scrollFeedbackIntoView, didScrollRef };
}

/**
 * Scroll feedback only after a successful, explicit check. The feedback object
 * may already exist on the first render because it was restored from the
 * learner's account; that must never cause a page jump.
 */
export function useFeedbackScrollAfterCheck<T>(
  feedback: T,
  hasFeedback: boolean = Boolean(feedback),
) {
  const feedbackRef = useRef<HTMLDivElement>(null);
  const scrollRequested = useRef(false);
  const previousFeedback = useRef(feedback);
  const { scrollFeedbackIntoView } = useFeedbackScroll();
  const requestFeedbackScroll = useCallback(() => {
    scrollRequested.current = true;
  }, []);

  useEffect(() => {
    const changed = previousFeedback.current !== feedback;
    previousFeedback.current = feedback;
    if (!changed || !scrollRequested.current || !hasFeedback) return;
    scrollRequested.current = false;
    scrollFeedbackIntoView(feedbackRef);
  }, [feedback, hasFeedback, scrollFeedbackIntoView]);

  return { feedbackRef, requestFeedbackScroll };
}
