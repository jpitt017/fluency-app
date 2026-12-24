'use client';

import { createContext, useContext } from 'react';

/**
 * How many questions of the open task are answered, counted in the page after
 * each Check. The last step is rendered by the server, so without this its
 * "You have answered 0 of 10" stayed the same until a reload.
 *
 * It is only a number to show. What opens the transcript is still the answers
 * saved on the server.
 */
export const AnsweredCount = createContext<number | null>(null);

/** The count in the page, or the server's count outside a task. */
export function useAnsweredCount(saved: number) {
  return useContext(AnsweredCount) ?? saved;
}
