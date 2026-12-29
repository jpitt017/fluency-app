/**
 * Safety rules for the `delete` mode of scripts/generate-course-audio.mjs.
 *
 * Deleting audio is the one irreversible thing this pipeline does, so the rules
 * live in one testable module instead of inside CLI glue:
 *
 * 1. Buckets: only `course-audio-review` (private, the working copy) and
 *    `course-audio` (public, released copies) are ever touched. A bucket name
 *    from a caller is checked against that list, not interpolated.
 * 2. Paths: an object may only be deleted from the folder of its group of four
 *    weeks: `<bucket>/weeks-01-04/ai-trial/`, `<bucket>/weeks-05-08/ai-trial/`
 *    and so on to Week 32. Anything else is refused, including traversal (`..`),
 *    absolute paths, backslashes, NUL bytes, empty segments and percent-encoded
 *    separators. Weeks are whole numbers.
 * 3. Dry run: a delete never touches Storage unless `confirm: true` is passed.
 *    Anything other than the literal `true`/`'true'` counts as not confirmed.
 * 4. Released weeks: a week that is live for learners is never deleted. Revoke
 *    it first, so the files cannot vanish underneath a live page.
 *
 * The public bucket is stricter: it takes only the exact files that the text of a
 * written week needs, each in the folder of its own week (`writtenFiles`).
 */
import { CLEANED_AUDIO, cleanedFileName } from '../../../lib/curriculum/cleaned-audio.mjs';
import { weekDetails } from '../../../lib/curriculum/content/week-details.mjs';
import { recordingFile, weekAudioFolder } from '../../../lib/curriculum/course-audio-address.mjs';
import { WEEK_4_TALK_FILE, wordClipName } from '../../../lib/curriculum/word-clips.mjs';

export const AUDIO_BUCKET = 'course-audio';
export const DEFAULT_REVIEW_BUCKET = 'course-audio-review';
/** Both buckets keep the same key layout, so release is a straight copy. */
export const TRIAL_PREFIX = 'weeks-01-04/ai-trial/';
/** The first weeks: they were recorded and released before any later week. */
export const TRIAL_WEEKS = [1, 2, 3, 4];
/** Every week of the course. */
export const COURSE_WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);

export function assertCourseWeek(week) {
  if (typeof week !== 'number' || !Number.isInteger(week)) {
    throw new Error(`Refusing week "${String(week)}": the week must be a whole number`);
  }
  if (!COURSE_WEEKS.includes(week)) throw new Error(`Refusing week ${week}: the course has Weeks 1 to ${COURSE_WEEKS.length}`);
  return week;
}

/** The folder of a week's group of four: Week 5 is in "weeks-05-08/ai-trial/". */
export function trialFolder(week) {
  return weekAudioFolder(assertCourseWeek(week));
}

const TRIAL_FOLDERS = [...new Set(COURSE_WEEKS.map(trialFolder))];

export const ALLOWED_BUCKETS = [DEFAULT_REVIEW_BUCKET, AUDIO_BUCKET];

/**
 * Listening auditions: a voice check or a Week 3 sample. They exist to be
 * listened to before a listening track is recorded, so they are private-only
 * and never named by an approval row. Speaking review clips have their own
 * explicit allow-list below.
 */
export const AUDITION_CLIP_NAMES = [
  'tom-two-lines.mp3',
  'marta-three-turns.mp3',
  'ellie-longest.mp3',
  'joanne-opening.mp3',
  'week-3-sample-Dan.mp3',
  'week-3-sample-Marta.mp3',
];

/**
 * The three probe objects from the 2026-11-22 storage check, by exact name. They
 * are not audio and not pipeline output, so they are deleted through the Storage
 * API by name rather than through any pattern: the list is the whole permission.
 */
export const PROBE_OBJECTS = [
  { bucket: DEFAULT_REVIEW_BUCKET, key: `${TRIAL_PREFIX}probe-big.mp3` },
  { bucket: DEFAULT_REVIEW_BUCKET, key: `${TRIAL_PREFIX}probe-course-audio-review.txt` },
  { bucket: AUDIO_BUCKET, key: `${TRIAL_PREFIX}probe-course-audio.txt` },
];

/** Accepts only an exact probe entry: same bucket, same key, nothing else. */
export function assertProbeObject(bucket, key) {
  const match = PROBE_OBJECTS.find((item) => item.bucket === bucket && item.key === key);
  if (!match) throw new Error(`Refusing "${bucket}/${key}": it is not one of the probe objects`);
  return match;
}

/**
 * A file name under the prefix: starts with an alphanumeric, then letters,
 * digits, `_` or `-`, with at most one short extension. No leading dot, no `..`,
 * no slashes, no spaces.
 */
const ALLOWED_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9]{1,5})?$/;

export function assertKnownBucket(bucket) {
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    throw new Error(`Refusing bucket "${String(bucket)}": only ${ALLOWED_BUCKETS.join(', ')} are used by this pipeline`);
  }
  return bucket;
}

/** The listening files of one week, inside the folder of its group. */
export function trialObjectKeys(week) {
  const folder = trialFolder(week);
  return [`${folder}week-${week}-listening.mp3`, `${folder}week-${week}-listening.vtt`];
}

/** The review copy has the same layout as the released copy. */
export function reviewObjectKeys(week) {
  return trialObjectKeys(week);
}

/**
 * Accepts an object key only when it is a plain name inside one of the week
 * folders, or inside `folders` when a caller allows fewer. Returns the key, or
 * throws with the reason.
 */
export function assertTrialObjectKey(key, bucket = DEFAULT_REVIEW_BUCKET, folders = TRIAL_FOLDERS) {
  assertKnownBucket(bucket);
  if (typeof key !== 'string' || !key) throw new Error('Refusing to delete an empty object key');
  if (key.includes('\\')) throw new Error(`Refusing "${key}": backslashes are not allowed`);
  if (key.includes('\0')) throw new Error(`Refusing "${key}": NUL bytes are not allowed`);
  if (/%(2e|2f|5c)/i.test(key)) throw new Error(`Refusing "${key}": percent-encoded separators are not allowed`);
  if (key.startsWith('/')) throw new Error(`Refusing "${key}": absolute paths are not allowed`);
  const folder = folders.find((prefix) => key.startsWith(prefix));
  if (!folder) {
    throw new Error(`Refusing "${key}": only files in ${folders.map((prefix) => `${bucket}/${prefix}`).join(', ')} are allowed`);
  }
  const name = key.slice(folder.length);
  if (name.includes('..')) throw new Error(`Refusing "${key}": ".." is not allowed`);
  if (name.includes('/')) throw new Error(`Refusing "${key}": nested paths are not allowed`);
  const segments = key.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`Refusing "${key}": empty or relative path segments are not allowed`);
  }
  if (!ALLOWED_NAME.test(name)) {
    throw new Error(`Refusing "${key}": "${name}" is not a trial file name`);
  }
  return key;
}

/** Refuses every key unless all of them are inside a week folder. */
export function assertDeletableKeys(keys, bucket = DEFAULT_REVIEW_BUCKET) {
  if (!Array.isArray(keys) || keys.length === 0) throw new Error('Refusing to delete nothing');
  return keys.map((key) => assertTrialObjectKey(key, bucket));
}

/**
 * The exact public files that the text of a week needs. A kind of recording that
 * has no text yet has no files, so nothing of it can be released.
 */
export function writtenFiles(week, course = weekDetails) {
  const folder = trialFolder(week);
  const { speaking, grammar, vocabulary } = course.weeks.find(({ number }) => number === week) ?? {};
  const script = course.listening.weeks.find((item) => item.week === week)?.script;
  const lines = grammar?.sayIt ?? [];
  // A quick check that says one of the lines uses that line's clip.
  const checks = (lines.length ? grammar.sayItChecks ?? [] : [])
    .flatMap(({ audioText }, index) => (audioText && !lines.some(({ written }) => written === audioText) ? [`c${index + 1}`] : []));
  const cards = ['core', 'collocations', 'optional'].flatMap((group) => vocabulary?.[group] ?? []);
  return {
    listening: script?.trim() ? trialObjectKeys(week) : [],
    speaking: speaking?.model && speaking.shadowingChunks?.length >= 3 ? speakingObjectKeys(week) : [],
    sayIt: [...lines.map((_, index) => `s${index + 1}`), ...checks].map((clip) => `${folder}say-it-w${week}-${clip}.mp3`),
    vocab: cards.map(({ target }) => `${folder}${wordClipName(week, target)}.mp3`),
  };
}

/** A week whose listening or speaking text is written: only such a week is released or revoked. */
export function assertWrittenWeek(week, kind) {
  if (!writtenFiles(assertCourseWeek(week))[kind].length) throw new Error(`Refusing week ${week}: it has no ${kind} text yet`);
  return week;
}

const publicFiles = (kind) => COURSE_WEEKS.flatMap((week) => writtenFiles(week)[kind]);

/**
 * The only listening files a week may own: its MP3 and its WebVTT, in the folder
 * of its own group. Anything else is refused even if the name is well formed.
 */
export function assertTrialTrackKey(key, bucket = AUDIO_BUCKET) {
  assertTrialObjectKey(key, bucket);
  const allowed = bucket === AUDIO_BUCKET ? publicFiles('listening') : COURSE_WEEKS.flatMap(trialObjectKeys);
  if (!allowed.includes(key)) {
    throw new Error(`Refusing "${key}": it is not one of the trial track files (${allowed.length} allowed)`);
  }
  return key;
}

/** The newer Week 4 talk: one exact file, in the public bucket only. */
export function assertWeek4TalkKey(key, bucket = AUDIO_BUCKET) {
  assertTrialObjectKey(key, bucket, [TRIAL_PREFIX]);
  if (bucket !== AUDIO_BUCKET || key !== `${TRIAL_PREFIX}${WEEK_4_TALK_FILE}`) {
    throw new Error(`Refusing "${bucket}/${key}": it is not the newer Week 4 talk`);
  }
  return key;
}

/** A cleaned copy: only of a recording named in cleaned-audio.json. Public bucket only. */
export function assertCleanedKey(key, bucket = AUDIO_BUCKET, config = CLEANED_AUDIO) {
  assertTrialObjectKey(key, bucket);
  const originals = [...['listening', 'speaking', 'vocab'].flatMap(publicFiles), `${TRIAL_PREFIX}${WEEK_4_TALK_FILE}`];
  const allowed = Object.keys(config).filter((name) => originals.includes(recordingFile(name)));
  if (bucket !== AUDIO_BUCKET || !allowed.some((name) => key === recordingFile(cleanedFileName(name)))) {
    throw new Error(`Refusing "${bucket}/${key}": it is not a cleaned copy named in cleaned-audio.json`);
  }
  return key;
}

/**
 * The cleaned copies that a week can have, for revoke. They go by exact name, also
 * when cleaned-audio.json no longer names them. Weeks 1–4 have none here: their
 * copies stay in place.
 */
export function cleanedObjectKeys(week, kind) {
  if (TRIAL_WEEKS.includes(assertCourseWeek(week))) return [];
  return writtenFiles(week)[kind].filter((key) => key.endsWith('.mp3')).map((key) => {
    const name = key.split('/').pop();
    return assertCleanedKey(recordingFile(cleanedFileName(name)), AUDIO_BUCKET, { [name]: {} });
  });
}

/**
 * For release. After Week 4, revoke deletes the cleaned copies, so a switch that is
 * still on would send learners to a file that is gone.
 */
export function assertCleanedSwitchOff(week, kind, config = CLEANED_AUDIO) {
  if (TRIAL_WEEKS.includes(assertCourseWeek(week))) return week;
  const on = writtenFiles(week)[kind].map((key) => key.split('/').pop()).filter((name) => Object.hasOwn(config, name) && config[name].released === true);
  if (on.length) throw new Error(`Refusing to release week ${week}: the cleaned copy of ${on.join(', ')} is switched on, and revoke deletes that copy. Set "released" to false in lib/curriculum/cleaned-audio.json and deploy it first. Nothing was copied or changed`);
  return week;
}

/** The four speaking clips of a week: the talk and three pieces to repeat. */
export function speakingObjectKeys(week) {
  const folder = trialFolder(week);
  return ['model', 'shadowing-1', 'shadowing-2', 'shadowing-3'].map((clip) => `${folder}speaking-week-${week}-${clip}.mp3`);
}

/** Exact speaking talk/piece paths, valid only in the course audio buckets. */
export function assertSpeakingTrackKey(key, bucket = DEFAULT_REVIEW_BUCKET) {
  assertTrialObjectKey(key, bucket);
  const allowed = bucket === AUDIO_BUCKET ? publicFiles('speaking') : COURSE_WEEKS.flatMap(speakingObjectKeys);
  if (!allowed.includes(key)) {
    throw new Error(`Refusing "${key}": it is not an authored speaking clip for ${bucket}`);
  }
  return key;
}

/** A recorded Say it clip: a week, then a line or a quick check. The release takes exact names only. */
export const SAY_IT_FILE = /^say-it-w(?:[1-9]|[12]\d|3[0-2])-[sc][1-9]\.mp3$/;

export function assertSayItKey(key, bucket = AUDIO_BUCKET) {
  assertTrialObjectKey(key, bucket);
  if (bucket !== AUDIO_BUCKET || !publicFiles('sayIt').includes(key)) {
    throw new Error(`Refusing "${bucket}/${key}": it is not a Say it clip of a written week`);
  }
  return key;
}

/** Word card clips: the cards of the written weeks. Public bucket only. */
export function assertVocabKey(key, bucket = AUDIO_BUCKET) {
  assertTrialObjectKey(key, bucket);
  if (bucket !== AUDIO_BUCKET || !publicFiles('vocab').includes(key)) {
    throw new Error(`Refusing "${bucket}/${key}": it is not a word card clip of a written week`);
  }
  return key;
}

/**
 * Anything the pipeline uploads to, or signs from, the review bucket: listening
 * track files, audition clips, and the exact speaking talk/piece keys.
 * Listening samples remain audition-only and are never released.
 */
export function assertReviewKey(key, bucket = DEFAULT_REVIEW_BUCKET) {
  assertTrialObjectKey(key, bucket);
  const name = key.split('/').pop();
  // Audition clips only exist in the private review bucket: a voice check or a
  // sample is never a learner-facing file. They are made from Weeks 1–4.
  const audition = key.startsWith(TRIAL_PREFIX) && (/^voice-check-[A-Za-z]+\.mp3$/.test(name) || AUDITION_CLIP_NAMES.includes(name));
  if (audition) {
    if (bucket !== DEFAULT_REVIEW_BUCKET) {
      throw new Error(`Refusing "${key}": audition clips only live in ${DEFAULT_REVIEW_BUCKET}`);
    }
    return key;
  }
  if (name.startsWith('speaking-')) {
    if (bucket !== DEFAULT_REVIEW_BUCKET) {
      throw new Error(`Refusing "${key}": speaking review clips only live in ${DEFAULT_REVIEW_BUCKET}`);
    }
    return assertSpeakingTrackKey(key, bucket);
  }
  return assertTrialTrackKey(key, bucket);
}

/** Storage listing names are bare file names, so confine them the same way. */
export function isTrialFileName(name) {
  return typeof name === 'string' && !name.includes('..') && !name.includes('/') && ALLOWED_NAME.test(name);
}

/** Only an explicit, literal confirmation arms the delete. */
export function isConfirmed(value) {
  return value === true || value === 'true';
}

export function assertNotReleased(week, released) {
  if (released !== false && released !== undefined && released !== null) {
    throw new Error(
      `Refusing to delete week ${week}: it is released for learners. Revoke it first, then delete.`,
    );
  }
  return week;
}
