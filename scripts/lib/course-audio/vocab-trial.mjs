/**
 * Recorded clips for the Weeks 1–4 word cards: the word, a 0.8 s pause, then the
 * card's example sentence.
 *
 * Only the eight-clip sample exists so far. It is recorded to a local folder that
 * the workflow hands over as an artifact: nothing reaches Storage, the database
 * or a learner page.
 */
import { readFile } from 'node:fs/promises';
import { SAY_IT_CURRICULUM, SAY_IT_WEEK_SPEAKERS, recordClips, spokenParts } from './say-it-trial.mjs';

export const VOCAB_CHARACTER_LIMIT = 1_000;
export const VOCAB_MANIFEST = 'vocab-review.json';

/**
 * The sample: the hardest cards, both voices, all four weeks. `say` is what the
 * voice is given where the card itself would sound unfinished or has brackets;
 * the card on the page keeps its own text.
 */
export const VOCAB_SAMPLE = [
  { target: 'get used to', say: 'get used to something', listenFor: '/ˌɡet ˈjuːstə/. "used" has an s sound, not z, and "to" is weak.' },
  { target: 'proud (of)', say: 'proud of something', listenFor: '/ˈpraʊd əv/. "of" is weak.' },
  { target: 'put (something) off', say: 'put something off', listenFor: '/ˌpʊt ˌsʌmθɪŋ ˈɒf/. The main stress is on "off".' },
  { target: 'aim to', say: 'aim to do something', listenFor: '/ˈeɪm tə/. "to" is weak.' },
  { target: 'career', listenFor: '/kəˈrɪə/. The stress is on the second part.' },
  { target: 'accommodation', listenFor: '/əˌkɒməˈdeɪʃn/. The main stress is on "da".' },
  { target: 'souvenir', listenFor: '/ˌsuːvəˈnɪə/. The main stress is on the last part.' },
  { target: 'awkward (situation)', say: 'awkward situation', listenFor: '/ˈɔːkwəd/. The strongest stress in the phrase may fall on "situAtion".' },
];

/** "put (something) off" in Week 2 is vocab-w2-put-something-off. */
export function vocabClipName(week, target) {
  const slug = target.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  return `vocab-w${week}-${slug}`;
}

/** The sample clips, in week order, with each example read from its card. */
export function vocabSamplePlan(document) {
  const cards = (document?.weeks ?? []).flatMap((week) =>
    ['core', 'collocations', 'optional'].flatMap((group) => (week.vocabulary?.[group] ?? []).map((card) => ({ week: week.number, card }))));
  return VOCAB_SAMPLE.map(({ target, say = target, listenFor }) => {
    const found = cards.find(({ card }) => card.target === target);
    if (!found) throw new Error(`"${target}" is not a Weeks 1–4 word card`);
    const parts = [say, found.card.example].flatMap(spokenParts);
    return {
      name: vocabClipName(found.week, target),
      week: found.week,
      speaker: SAY_IT_WEEK_SPEAKERS[found.week],
      text: target,
      parts,
      characters: parts.reduce((sum, part) => sum + part.length, 0),
      listenFor,
    };
  }).sort((a, b) => a.week - b.week);
}

export async function readVocabSamplePlan(curriculum = SAY_IT_CURRICULUM) {
  return vocabSamplePlan(JSON.parse(await readFile(curriculum, 'utf8')));
}

/** Records the sample. The limit counts every character sent, retries included. */
export async function generateVocabSample(options) {
  return recordClips({ limit: VOCAB_CHARACTER_LIMIT, ...options, plan: await readVocabSamplePlan(options.curriculum), manifestFile: VOCAB_MANIFEST });
}
