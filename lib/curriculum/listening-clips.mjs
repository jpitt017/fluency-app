/**
 * The short clip for each listening language question (task 49 · 1.27).
 *
 * A clip is a part of the week's track, not a new file. Every track was made one
 * sentence at a time with silence in between, and its captions hold one cue per
 * sentence, so a cue's times cut the sentence out cleanly.
 *
 * Server only: these lines hold the answers to the gaps. The browser gets the
 * start and end times and nothing else.
 */

/** Part of the sentence each question uses, as the script has it. */
export const LISTENING_CLIP_LINES = Object.freeze({
  'L1-X1': 'My grandmother had left me a small house',
  'L1-X2': 'It took me months to get used to the silence',
  'L2-X1': "I'm meeting Sarah from HR on Thursday",
  'L2-X2': "I'm really looking forward to learning something new",
  'L3-X1': "you mustn't put glass in the green bin",
  'L3-X2': "I'll arrange a time for him to show you",
  'L4-X1': "We'll set off in five minutes",
  'L4-X2': 'a narrow street where butchers used to sell meat',
});

/** A little silence on each side, so no sound is cut. Shorter than any pause. */
export const CLIP_LEAD_SECONDS = 0.05;
export const CLIP_TAIL_SECONDS = 0.08;

/** @param {string} text */
const plain = (text) => text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Milliseconds are counted, not read as a decimal: the script that writes the
 * captions can round up to "01:20.1000", which means 81 seconds.
 * @param {string} value
 */
function seconds(value) {
  const [clock, millis] = value.split('.');
  return clock.split(':').map(Number).reduce((total, part) => total * 60 + part, 0) + Number(millis) / 1000;
}

/**
 * @param {string} vtt
 * @returns {{ start: number, end: number, text: string }[]}
 */
export function parseCaptionCues(vtt) {
  const cues = [];
  for (const block of String(vtt).replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((line) => line.includes('-->'));
    if (at < 0) continue;
    const time = /^\s*((?:\d+:)?\d+:\d+\.\d{3,4})\s+-->\s+((?:\d+:)?\d+:\d+\.\d{3,4})/.exec(lines[at]);
    if (!time) continue;
    const start = seconds(time[1]);
    const end = seconds(time[2]);
    const text = lines.slice(at + 1).join(' ').replace(/<[^>]*>/g, '').trim();
    if (end > start) cues.push({ start, end, text });
  }
  return cues;
}

/**
 * Where each question's clip starts and ends. A line that is not in exactly one
 * cue gets no clip: the learner still has the whole track.
 * @param {string[]} ids
 * @param {string} vtt
 * @returns {Record<string, { start: number, end: number }>}
 */
export function listeningClipRanges(ids, vtt) {
  const cues = parseCaptionCues(vtt);
  /** @type {Record<string, { start: number, end: number }>} */
  const ranges = {};
  for (const id of ids) {
    const line = Object.hasOwn(LISTENING_CLIP_LINES, id) ? LISTENING_CLIP_LINES[/** @type {keyof typeof LISTENING_CLIP_LINES} */ (id)] : null;
    if (!line) continue;
    const found = cues.filter((cue) => plain(cue.text).includes(plain(line)));
    if (found.length !== 1) continue;
    ranges[id] = {
      start: Math.max(0, Number((found[0].start - CLIP_LEAD_SECONDS).toFixed(3))),
      end: Number((found[0].end + CLIP_TAIL_SECONDS).toFixed(3)),
    };
  }
  return ranges;
}
