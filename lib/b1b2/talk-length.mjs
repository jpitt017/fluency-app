/**
 * The Part 2 talk: how long it should be in each week, and what the timer says.
 *
 * It is a target, never a rule. A shorter talk is not a language mistake and
 * must not lower the feedback by itself.
 */
const TALK_LENGTHS = Object.freeze([
  // `min`: the learner can stop. After `max`: time to finish.
  { from: 7, min: 120, max: 135, text: '2 minutes', before: '2-minute', timer: '2 minutes (120 seconds)' },
  { from: 6, min: 90, max: 105, text: '90 seconds', before: '90-second', timer: '90 seconds' },
  { from: 1, min: 60, max: 90, text: '60–90 seconds', before: '60–90 second', timer: '60–90 seconds' },
].map((length) => Object.freeze(length)));

/** The talk length for a week. Without a week, it is the length for Week 1. */
export function talkLength(week) {
  return TALK_LENGTHS.find(({ from }) => Number(week) >= from) ?? TALK_LENGTHS.at(-1);
}

/** The target next to the timer. */
export function talkTarget(week) {
  return `Target: ${talkLength(week).timer}`;
}

/** Whole seconds, as a learner reads them: "1 second", "75 seconds". */
export function recordedSeconds(milliseconds) {
  const seconds = Math.max(0, Math.floor(Number(milliseconds) / 1000) || 0);
  return { seconds, label: `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` };
}

/** One short line when the talk reaches the target, and when it goes past it. */
export function talkLengthHint(seconds, week) {
  const { min, max } = talkLength(week);
  if (seconds < min) return '';
  if (seconds <= max) return 'You can stop when you are ready.';
  return 'Finish your talk now.';
}

/**
 * The name of the talk for the AI teacher. From Week 6 the target is longer, so
 * the label also says that a shorter talk is fine. Weeks 1–5 keep their label.
 */
export function talkPartLabel(week) {
  const { from, text } = talkLength(week);
  if (from === 1) return `Part 2: Long turn (${text})`;
  return `Part 2: Long turn (target: about ${text}. This is only a target: a shorter talk is not a mistake and must not lower any score. If you mention length, give one friendly tip)`;
}
