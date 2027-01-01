/**
 * The one place in the app with the address of the recorded course clips.
 * If the app moves to a new Supabase project, change only this line:
 * docs/RESTORE_ONLINE.md. The content has only the part after it.
 *
 * It is not read from NEXT_PUBLIC_SUPABASE_URL: the local test setup has another
 * address and none of the clips.
 *
 * Plain `.mjs` so unit tests and scripts import it with no build step.
 */
export const COURSE_AUDIO = 'https://ebzmkhrssgnzmixfsuso.supabase.co/storage/v1/object/public/course-audio/';

/**
 * The folder of a week's group of four: Week 5 is in "weeks-05-08/ai-trial/".
 * @param {number} week
 */
export function weekAudioFolder(week) {
  const first = Math.floor((week - 1) / 4) * 4 + 1;
  return `weeks-${[first, first + 3].map((number) => String(number).padStart(2, '0')).join('-')}/ai-trial/`;
}

/**
 * The part after the address of a recording that has its week in its name:
 * "week-5-listening.mp3" is "weeks-05-08/ai-trial/week-5-listening.mp3". Null for
 * any other name.
 * @param {string} name
 * @returns {string | null}
 */
export function recordingFile(name) {
  const week = Number(/^(?:(?:speaking-)?week-|vocab-w)([1-9]|[12]\d|3[0-2])-[^/]+$/.exec(name)?.[1] ?? 0);
  return week ? `${weekAudioFolder(week)}${name}` : null;
}

/**
 * "weeks-01-04/ai-trial/say-it-w1-s1.mp3" as a full address.
 * @param {string | null | undefined} file
 * @returns {string | null}
 */
export function courseAudioUrl(file) {
  return file?.trim() ? `${COURSE_AUDIO}${file.trim()}` : null;
}
