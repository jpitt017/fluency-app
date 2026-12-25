/**
 * The recorded clips of the Weeks 1–4 word cards.
 *
 * `released` in word-clips.json is the switch. Turn it on only after the release
 * run has put all 58 files online, and off to undo the release:
 * docs/CONTENT_PIPELINE.md, "Word card clips". While it is off, a card has only
 * the older clip in its own data, if there is one.
 *
 * Plain `.mjs` so unit tests and scripts import it with no build step.
 */
import wordClips from './word-clips.json' with { type: 'json' };

export const WORD_CLIPS = Object.freeze(wordClips);
export const WORD_CLIP_FOLDER = 'https://ebzmkhrssgnzmixfsuso.supabase.co/storage/v1/object/public/course-audio/weeks-01-04/ai-trial/';

/** "put (something) off" in Week 2 is vocab-w2-put-something-off. */
export function wordClipName(week, target) {
  return `vocab-w${week}-${target.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')}`;
}

/** The address of a card's clip, or null: then the card has no Listen button. */
export function wordClipUrl(week, card, { released } = WORD_CLIPS) {
  if (released === true) return `${WORD_CLIP_FOLDER}${wordClipName(week, card.target)}.mp3`;
  return card.audioUrl ?? null;
}
