/**
 * Recordings that have a cleaned copy without the background sound.
 *
 * cleaned-audio.json has one entry for each, by the name of the current file:
 *   released        the switch. Turn it on only after the release run has put the
 *                   cleaned copy online, and off to go back to the current file.
 *   sourceSha256    the current file that was cleaned
 *   run, artifactSha256, sha256   the approved cleaned copy, null until approved
 *
 * The current file always stays in its place: docs/CONTENT_PIPELINE.md,
 * "Background sound". Plain `.mjs` so tests and scripts import it directly.
 */
import cleanedAudio from './cleaned-audio.json' with { type: 'json' };
import { COURSE_AUDIO, recordingFile } from './course-audio-address.mjs';

/** @type {Readonly<Record<string, { released: boolean, sourceSha256: string, run: string | null, artifactSha256: string | null, sha256: string | null }>>} */
export const CLEANED_AUDIO = Object.freeze(cleanedAudio);

/** "week-4-listening.mp3" is cleaned as "week-4-listening-cleaned.mp3". @param {string} name */
export function cleanedFileName(name) {
  return name.replace(/\.mp3$/, '-cleaned.mp3');
}

/**
 * The address a learner's page uses: the cleaned copy when its switch is on, and
 * otherwise the address it was given. Null stays null, so an unreleased
 * recording stays unreleased.
 * @template {string | null} T
 * @param {T} url
 * @returns {T | string}
 */
export function playedAudioUrl(url, config = CLEANED_AUDIO) {
  if (!url?.startsWith(COURSE_AUDIO)) return url;
  const file = url.slice(COURSE_AUDIO.length);
  const name = file.slice(file.lastIndexOf('/') + 1);
  // Only the recording in its own week's folder has the copy, not a file with the same name elsewhere.
  if (file !== recordingFile(name) || !Object.hasOwn(config, name) || config[name].released !== true) return url;
  return `${COURSE_AUDIO}${recordingFile(cleanedFileName(name))}`;
}
