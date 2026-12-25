/** The Part 2 talk: how long it should be, and what the timer says. */
export const TALK_SECONDS = Object.freeze({ min: 60, max: 90 });
export const TALK_TARGET = `Target: ${TALK_SECONDS.min}–${TALK_SECONDS.max} seconds`;

/** Whole seconds, as a learner reads them: "1 second", "75 seconds". */
export function recordedSeconds(milliseconds) {
  const seconds = Math.max(0, Math.floor(Number(milliseconds) / 1000) || 0);
  return { seconds, label: `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` };
}

/** One short line when the talk reaches the target, and when it goes past it. */
export function talkLengthHint(seconds) {
  if (seconds < TALK_SECONDS.min) return '';
  if (seconds <= TALK_SECONDS.max) return 'You can stop when you are ready.';
  return 'Finish your talk now.';
}
