/**
 * Releases the approved word card clips of one entry in
 * lib/curriculum/word-clips.json, such as "1,2,3,4" or "5": the levelled files of
 * its approved run, all or none. Nothing is recorded and no database row is
 * written. A learner hears the clips only after `released` in that entry is turned
 * on, which is a separate reviewed change.
 */
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { WORD_CLIPS, wordClipWeeks } from '../../../lib/curriculum/word-clips.mjs';
import { AUDIO_BUCKET, trialFolder } from './delete-guard.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './environment.mjs';
import { clientProjectUrl, uploadToBucket } from './publish.mjs';
import { VOCAB_MANIFEST, readVocabPlan } from './vocab-trial.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Changes when any card would be said differently from the approved clips. */
export function spokenTextSha256(plan) {
  return sha256(JSON.stringify(plan.map(({ name, speaker, parts }) => [name, speaker, parts])));
}

/** The entry for exactly these weeks. A part of an entry is refused: its clips were approved together. */
function approvedEntry(set, approvals) {
  if (!Object.hasOwn(approvals, set ?? '')) {
    throw new Error(`Give the weeks of one entry in lib/curriculum/word-clips.json: ${Object.keys(approvals).map((name) => `"${name}"`).join(' or ')}, not "${set ?? ''}"`);
  }
  const entry = approvals[set];
  if (!/^\d+$/.test(entry.run ?? '') || ![entry.artifactSha256, entry.textSha256].every((hash) => /^[0-9a-f]{64}$/.test(hash ?? ''))) {
    throw new Error(`The word card clips of "${set}" are not approved yet: their run and SHA-256 are not in lib/curriculum/word-clips.json`);
  }
  return entry;
}

/** Checks every approved file of one entry and returns all of them, or throws. Files only. */
export async function readApprovedVocabClips({ artifactDir, set, approvals = WORD_CLIPS, curriculum }) {
  const approved = approvedEntry(set, approvals);
  const plan = await readVocabPlan(curriculum, wordClipWeeks(set));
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
    ready.push({ name: spec.name, week: spec.week, sha256: clip.sha256, body });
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
  for (const { name, week, sha256: hash, body } of ready) {
    const url = await uploadToBucket(client, { bucket: AUDIO_BUCKET, key: `${trialFolder(week)}${name}.mp3`, contentType: 'audio/mpeg', body });
    released.push({ name, url, sha256: hash });
  }
  for (const clip of released) {
    await assertOnline(clip, { fetchImpl, wait });
    log(`  ${clip.name}: online, ${clip.sha256}`);
  }
  return released;
}
