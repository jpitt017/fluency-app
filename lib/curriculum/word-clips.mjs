/**
 * The recorded clips of the Weeks 1–4 word cards, and the newer Week 4 talk.
 *
 * `released` in word-clips.json is the switch. Turn it on only after the release
 * run has put all 58 files online, and off to undo the release:
 * docs/CONTENT_PIPELINE.md, "Word card clips". While it is off, a card has only
 * the older clip in its own data, if there is one.
 *
 * Plain `.mjs` so unit tests and scripts import it with no build step.
 */
import { COURSE_AUDIO_FOLDER, playedAudioUrl } from './cleaned-audio.mjs';
import week4Talk from './week-4-talk.json' with { type: 'json' };
import wordClips from './word-clips.json' with { type: 'json' };

export const WORD_CLIPS = Object.freeze(wordClips);
export const WORD_CLIP_FOLDER = COURSE_AUDIO_FOLDER;

/** "put (something) off" in Week 2 is vocab-w2-put-something-off. */
export function wordClipName(week, target) {
  return `vocab-w${week}-${target.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}`;
}

/** The address of a card's clip, or null: then the card has no Listen button. */
export function wordClipUrl(week, card, { released } = WORD_CLIPS) {
  if (released === true) return playedAudioUrl(`${WORD_CLIP_FOLDER}${wordClipName(week, card.target)}.mp3`);
  return card.audioUrl ?? null;
}

/** The Week 4 talk with its newer last sentence. The older talk keeps its own file. */
export const WEEK_4_TALK = Object.freeze(week4Talk);
export const WEEK_4_TALK_FILE = 'speaking-week-4-model-2.mp3';

/**
 * The address of a week's recorded talk. `published` is the address in the
 * database, or null when the week has no released talk; it then stays null.
 */
export function modelTalkUrl(week, published, { released } = WEEK_4_TALK) {
  return playedAudioUrl(week === 4 && published && released === true ? `${WORD_CLIP_FOLDER}${WEEK_4_TALK_FILE}` : published);
}
