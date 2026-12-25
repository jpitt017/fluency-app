'use client';

import { useCallback, useEffect, type RefObject } from 'react';
import { usePageReady } from './ReadyBox';

/**
 * The learner's writing box on a phone.
 *
 * `text-base` is 16 px on purpose: an iPhone zooms the whole page when a box
 * with smaller text takes focus, and a learner loses the words around it.
 * Full width and no `sm` minimum, so it uses the phone's width and not a
 * desktop column's.
 */
export const WRITING_TEXTAREA_CLASS =
  'w-full min-w-0 rounded-xl border border-stone-300 bg-white p-3 text-base leading-6 text-stone-900 placeholder:text-stone-500 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100 sm:text-sm';

/** "Use it" sentence boxes: four lines on a phone is enough for 2–3 sentences. */
export const SENTENCE_TEXTAREA_PHONE_ROWS = 4;

/**
 * Grow a textarea with what the learner has written, never below `minRows`.
 *
 * The phone is the whole point: eight lines for a draft, three or four for a
 * sentence. On a wider screen nothing changes — the `rows` attribute is left
 * alone, so a desktop keeps the box it always had.
 *
 * A step that is closed on a phone has no layout box, so its scrollHeight
 * reads 0; the flow fires `learner-step:open` when a step opens and the box
 * measures itself again then.
 */
export function useAutoGrowTextarea(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  { minRows = 8, maxRows = 24, phoneOnly = true }: { minRows?: number; maxRows?: number; phoneOnly?: boolean } = {},
) {
  const grow = useCallback(() => {
    const element = ref.current;
    if (!element || typeof window === 'undefined') return;
    const narrow = window.matchMedia?.('(max-width: 639px)').matches ?? false;
    if (phoneOnly && !narrow) {
      // Leave the authored `rows` alone on a desktop.
      element.style.height = '';
      element.style.overflowY = '';
      return;
    }
    const style = window.getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight) || 24;
    const padding =
      (Number.parseFloat(style.paddingTop) || 0) + (Number.parseFloat(style.paddingBottom) || 0);
    const border =
      (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
    const lineBox = lineHeight + border;
    const min = lineHeight * minRows + padding + border;
    const max = lineHeight * maxRows + padding + border;
    element.style.height = 'auto';
    const content = element.scrollHeight + border;
    const wanted = Math.max(min, Math.min(content, max));
    element.style.height = `${Math.ceil(wanted / lineBox) * lineBox}px`;
    element.style.overflowY = content > max ? 'auto' : 'hidden';
  }, [ref, minRows, maxRows, phoneOnly]);

  // The first measurement waits for the box to open (ReadyBox), then follows
  // every keystroke.
  const ready = usePageReady();
  useEffect(() => {
    grow();
  }, [grow, value, ready]);

  useEffect(() => {
    const onOpen = () => {
      // Let the step's display change land before measuring.
      requestAnimationFrame(grow);
    };
    window.addEventListener('learner-step:open', onOpen);
    window.addEventListener('resize', onOpen);
    return () => {
      window.removeEventListener('learner-step:open', onOpen);
      window.removeEventListener('resize', onOpen);
    };
  }, [grow]);

  return grow;
}
