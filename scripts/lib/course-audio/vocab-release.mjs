/**
 * Releases the approved word card clips: the levelled files of one approved run,
 * all 58 or none. Nothing is recorded and no database row is written. A learner
 * hears the clips only after `released` in lib/curriculum/word-clips.json is
 * turned on, which is a separate reviewed change.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { WORD_CLIPS } from '../../../lib/curriculum/word-clips.mjs';
import { AUDIO_BUCKET, TRIAL_PREFIX } from './delete-guard.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './environment.mjs';
import { clientProjectUrl, uploadToBucket } from './publish.mjs';
import { VOCAB_MANIFEST, readVocabPlan } from './vocab-trial.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Changes when any card would be said differently from the approved clips. */
export function spokenTextSha256(plan) {
  return sha256(JSON.stringify(plan.map(({ name, speaker, parts }) => [name, speaker, parts])));
}

/** Checks every approved file and returns all of them, or throws. Files only. */
export async function readApprovedVocabClips({ artifactDir, approved = WORD_CLIPS, curriculum }) {
  const plan = await readVocabPlan(curriculum);
  const { clips } = JSON.parse(await readFile(path.join(artifactDir, VOCAB_MANIFEST), 'utf8'));
  const expected = plan.map(({ name }) => `${name}.mp3`).sort();
  const files = (await readdir(artifactDir)).filter((name) => name.endsWith('.mp3')).sort();
  if (JSON.stringify(files) !== JSON.stringify(expected) || clips.length !== plan.length) {
    throw new Error(`The approved run must have exactly the ${plan.length} word card clips`);
  }
  const ready = [];
  for (const spec of plan) {
    const clip = clips.find((item) => item.name === spec.name);
    if (!clip) throw new Error(`${spec.name} is not in the approved run`);
    if (clip.speaker !== spec.speaker || JSON.stringify(clip.parts) !== JSON.stringify(spec.parts)) {
      throw new Error(`${spec.name}: the card has changed since the clip was recorded`);
    }
    if (clip.source?.run !== approved.run) throw new Error(`${spec.name} is not a levelled clip of run ${approved.run}`);
    const body = await readFile(path.join(artifactDir, `${spec.name}.mp3`));
    if (sha256(body) !== clip.sha256) throw new Error(`${spec.name} is not the file that was approved`);
    ready.push({ name: spec.name, sha256: clip.sha256, body });
  }
  return ready;
}

/** Downloads a public file as a learner would, and compares it with the approved one. */
export async function assertOnline({ name, url, sha256: expected }, { fetchImpl, wait }) {
  let problem;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchImpl(url, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
      if (response.ok && sha256(Buffer.from(await response.arrayBuffer())) === expected) return;
      problem = response.ok ? 'a different file is online' : `HTTP ${response.status}`;
    } catch (error) {
      problem = error.message;
    }
    if (attempt < 3) await wait(2_000 * attempt);
  }
  throw new Error(`${name} was uploaded, but it is not right online (${problem}). Keep "released" off and run the release again`);
}

/** @returns {Promise<{name: string, url: string, sha256: string}[]>} */
export async function releaseVocabClips(options) {
  const { client, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), log = () => {} } = options;
  const verdict = checkApprovalTarget({
    url: clientProjectUrl(client, options.url),
    productionRef: options.productionRef,
    bypass: options.allowProductionRelease ?? isApprovalBypassRequested(),
  });
  if (!verdict.ok) throw new Error(verdict.reason);
  // Every file is checked before the first upload.
  const ready = await readApprovedVocabClips(options);
  const released = [];
  for (const { name, sha256: hash, body } of ready) {
    const url = await uploadToBucket(client, { bucket: AUDIO_BUCKET, key: `${TRIAL_PREFIX}${name}.mp3`, contentType: 'audio/mpeg', body });
    released.push({ name, url, sha256: hash });
  }
  for (const clip of released) {
    await assertOnline(clip, { fetchImpl, wait });
    log(`  ${clip.name}: online, ${clip.sha256}`);
  }
  return released;
}
