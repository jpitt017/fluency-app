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
 * "weeks-01-04/ai-trial/say-it-w1-s1.mp3" as a full address.
 * @param {string | null | undefined} file
 * @returns {string | null}
 */
export function courseAudioUrl(file) {
  return file?.trim() ? `${COURSE_AUDIO}${file.trim()}` : null;
}
