/**
 * Recorded clips for the word cards, 58 of them in Weeks 1–4: the word, a 0.8 s
 * pause, then the card's example sentence.
 *
 * Clips are recorded to a local folder that the workflow hands over as an
 * artifact: nothing here reaches Storage, the database or a learner page. The
 * release is in ./vocab-release.mjs.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { VOCABULARY_STRESS } from '../../../lib/curriculum/vocabulary-stress.mjs';
import { wordClipName } from '../../../lib/curriculum/word-clips.mjs';
import { isFirstWeek, readCourse, weekSpeaker } from './course-text.mjs';
import { TRIAL_WEEKS, VOCAB_FILE } from './delete-guard.mjs';
import { recordClips, spokenParts } from './say-it-trial.mjs';

/** All 58 cards are 3,497 characters. Retries count, and nothing passes this. */
export const VOCAB_CHARACTER_LIMIT = 3_500;
export const VOCAB_MANIFEST = 'vocab-review.json';
export { VOCAB_FILE };
/** A recorded clip of any week. VOCAB_FILE is for the release: Weeks 1–4 only. */
export const RECORDED_VOCAB_FILE = /^vocab-w(?:[1-9]|[12]\d|3[0-2])-[a-z]+(?:-[a-z]+)*\.mp3$/;
/** The run whose eight clips the owner approved on 24 December 2026. */
export const APPROVED_SAMPLE_RUN = '51683915168';

/**
 * What the voice is given where the card has brackets, or would leave it on a
 * strong "to", "of", "on" or "with". The card on the page keeps its own text.
 */
export const SPOKEN_WORDS = {
  'get used to': 'get used to something',
  'look back on': 'look back on something',
  'proud (of)': 'proud of something',
  'look forward to': 'look forward to something',
  'aim to': 'aim to do something',
  'plan to': 'plan to do something',
  'put (something) off': 'put something off',
  'get on with': 'get on with someone',
  'catch up (with)': 'catch up',
  'fall out (with)': 'fall out',
  'awkward (situation)': 'awkward situation',
  'run out of': 'run out of something',
  'get rid of': 'get rid of something',
};

/** The date is written out, and a colon becomes the end of a sentence. */
function spokenSentence(example) {
  return example
    .replace(/\b30 April\b/g, 'the thirtieth of April')
    .replace(/: ([a-z])/g, (_, letter) => `. ${letter.toUpperCase()}`);
}

/** What to check by ear, besides the IPA and the stress. */
const LISTEN_FOR = {
  'get used to': '"used" has an s sound, not z; "to" is weak',
  'proud (of)': '"of" is weak',
  'look forward to': '"to" is weak',
  'aim to': '"to" is weak',
  'plan to': '"to" is weak',
  'get on with': '"close" in the sentence has an s sound, not z',
  'run out of': '"of" is weak',
  'get rid of': '"of" is weak',
  'awkward (situation)': 'the strongest stress in the phrase may fall on "situAtion"',
};

/** Every word card of the given weeks with its clip, in the order of the cards. */
export function vocabPlan(document, weeks = TRIAL_WEEKS) {
  const plan = weeks.flatMap((number) => {
    const week = document?.weeks?.find((item) => item.number === number);
    const cards = ['core', 'collocations', 'optional'].flatMap((group) => week?.vocabulary?.[group] ?? []);
    if (!cards.length) throw new Error(`Week ${number} has no word cards yet`);
    return cards.map((card) => {
      const parts = [SPOKEN_WORDS[card.target] ?? card.target, spokenSentence(card.example)].flatMap(spokenParts);
      return {
        name: wordClipName(number, card.target),
        week: number,
        speaker: weekSpeaker(number),
        text: card.target,
        parts,
        characters: parts.reduce((sum, part) => sum + part.length, 0),
        listenFor: [card.ipa, VOCABULARY_STRESS[card.target], LISTEN_FOR[card.target]].filter(Boolean).join('; '),
      };
    });
  });
  if (new Set(plan.map((clip) => clip.name)).size !== plan.length) throw new Error('Two word cards would share a file name');
  return plan;
}

export async function readVocabPlan(curriculum, weeks) {
  return vocabPlan(await readCourse(curriculum), weeks);
}

/**
 * Splits the plan into clips to record and clips to keep from an earlier run. A
 * clip is kept when its text and voice are unchanged and it is not named in
 * `only`. A file that is not the one that run made stops everything.
 *
 * Weeks 1–4 were recorded before, so they need the earlier run. The first run of
 * a later week has none: then every clip is recorded.
 */
export async function planVocabRun({ earlierDir, earlierRun, only = null, curriculum, weeks = TRIAL_WEEKS }) {
  const plan = await readVocabPlan(curriculum, weeks);
  const firstRun = !earlierRun && !weeks.some(isFirstWeek);
  if (!firstRun && (!earlierDir || !/^\d+$/.test(String(earlierRun ?? '')))) {
    throw new Error(`Give review_run: the run whose clips to use again. The approved sample is ${APPROVED_SAMPLE_RUN}`);
  }
  const again = new Set((only ?? []).map((name) => name.replace(/\.mp3$/, '')));
  const unknown = [...again].filter((name) => !plan.some((clip) => clip.name === name));
  if (unknown.length) throw new Error(`Unknown word card clip: ${unknown.join(', ')}`);
  const earlier = firstRun ? { clips: [] } : JSON.parse(await readFile(path.join(earlierDir, VOCAB_MANIFEST), 'utf8'));
  const record = [];
  const keep = [];
  for (const spec of plan) {
    const old = earlier.clips.find((clip) => clip.name === spec.name);
    if (!old || again.has(spec.name) || old.speaker !== spec.speaker || JSON.stringify(old.parts) !== JSON.stringify(spec.parts)) {
      record.push(spec);
      continue;
    }
    const body = await readFile(path.join(earlierDir, `${spec.name}.mp3`));
    if (createHash('sha256').update(body).digest('hex') !== old.sha256) throw new Error(`${spec.name} is not the file that run ${earlierRun} made`);
    keep.push({ ...old, ...spec, charactersUsed: 0, keptFrom: old.keptFrom ?? String(earlierRun) });
  }
  return { record, keep };
}

/** Records what is missing into `outputDir`, next to the clips that are kept. */
export async function generateVocabClips(options) {
  const { earlierDir, outputDir } = options;
  const { record, keep } = await planVocabRun(options);
  await mkdir(outputDir, { recursive: true });
  for (const { name } of keep) await copyFile(path.join(earlierDir, `${name}.mp3`), path.join(outputDir, `${name}.mp3`));
  return recordClips({ limit: VOCAB_CHARACTER_LIMIT, ...options, plan: record, kept: keep, manifestFile: VOCAB_MANIFEST });
}
