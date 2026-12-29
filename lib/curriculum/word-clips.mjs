/**
 * The recorded clips of the word cards, and the newer Week 4 talk.
 *
 * word-clips.json has one entry for each set of weeks that is approved together.
 * Its name is the weeks: "1,2,3,4", or "5". Each entry has:
 *   released        the switch. Turn it on only after the release run has put every
 *                   file of the set online, and off to undo the release.
 *   run, artifactSha256, textSha256   the approved clips, null until approved
 *
 * While a set is off, its cards have only the older clip in their own data, if
 * there is one. A later week gets an entry of its own, so an approved entry never
 * changes: docs/CONTENT_PIPELINE.md, "Word card clips".
 *
 * Plain `.mjs` so unit tests and scripts import it with no build step.
 */
import { COURSE_AUDIO, recordingFile } from './course-audio-address.mjs';
import { playedAudioUrl } from './cleaned-audio.mjs';
import week4Talk from './week-4-talk.json' with { type: 'json' };
import wordClips from './word-clips.json' with { type: 'json' };

/** @type {Readonly<Record<string, { released: boolean, run: string | null, artifactSha256: string | null, textSha256: string | null }>>} */
export const WORD_CLIPS = Object.freeze(wordClips);

/** The weeks of an entry: "1,2,3,4" is [1, 2, 3, 4]. @param {string} set */
export const wordClipWeeks = (set) => set.split(',').map(Number);

/** Whether learners hear the recorded word cards of a week. @param {number} week */
export function wordClipsReleased(week, approvals = WORD_CLIPS) {
  return Object.entries(approvals).some(([set, { released }]) => released === true && wordClipWeeks(set).includes(week));
}

/** "put (something) off" in Week 2 is vocab-w2-put-something-off. */
export function wordClipName(week, target) {
  return `vocab-w${week}-${target.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}`;
}

/** The address of a card's clip, or null: then the card has no Listen button. */
export function wordClipUrl(week, card, approvals = WORD_CLIPS) {
  if (wordClipsReleased(week, approvals)) return playedAudioUrl(`${COURSE_AUDIO}${recordingFile(`${wordClipName(week, card.target)}.mp3`)}`);
  return card.audioUrl ?? null;
}

/** The Week 4 talk with its newer last sentence. The older talk keeps its own file. */
export const WEEK_4_TALK = Object.freeze(week4Talk);
export const WEEK_4_TALK_FILE = 'speaking-week-4-model-2.mp3';
export const WEEK_4_TALK_URL = `${COURSE_AUDIO}${recordingFile(WEEK_4_TALK_FILE)}`;

/**
 * The address of a week's recorded talk. `published` is the address in the
 * database, or null when the week has no released talk; it then stays null.
 */
export function modelTalkUrl(week, published, { released } = WEEK_4_TALK) {
  return playedAudioUrl(week === 4 && published && released === true ? WEEK_4_TALK_URL : published);
}
