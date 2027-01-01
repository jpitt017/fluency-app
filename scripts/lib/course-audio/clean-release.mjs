/**
 * Releases one approved cleaned copy, and nothing else, under its own file name.
 * The current recording is never written or deleted, and no database row
 * changes. Learners hear the cleaned copy only after its `released` in
 * lib/curriculum/cleaned-audio.json is turned on, which is a reviewed change.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CLEANED_AUDIO, cleanedFileName } from '../../../lib/curriculum/cleaned-audio.mjs';
import { COURSE_AUDIO, recordingFile } from '../../../lib/curriculum/course-audio-address.mjs';
import { AUDIO_BUCKET } from './delete-guard.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './environment.mjs';
import { clientProjectUrl, uploadToBucket } from './publish.mjs';
import { assertOnline } from './vocab-release.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/**
 * The approved copy, or an error. Also downloads the current recording, as a
 * learner would, because the copy is only right for the file it was made from.
 */
export async function readApprovedCleaned({ name, artifactDir, config = CLEANED_AUDIO, fetchImpl = globalThis.fetch }) {
  const entry = Object.hasOwn(config, name ?? '') ? config[name] : null;
  if (!entry) throw new Error(`"${name}" has no entry in lib/curriculum/cleaned-audio.json`);
  if (![entry.sha256, entry.artifactSha256].every((hash) => /^[0-9a-f]{64}$/.test(hash ?? '')) || !entry.run) {
    throw new Error(`No cleaned copy of ${name} is approved yet: its run and SHA-256 are not in lib/curriculum/cleaned-audio.json`);
  }
  const file = cleanedFileName(name);
  const body = await readFile(path.join(artifactDir, file));
  if (sha256(body) !== entry.sha256) throw new Error(`${file} is not the file that was approved`);
  const response = await fetchImpl(`${COURSE_AUDIO}${recordingFile(name)}`, { cache: 'no-store', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`The current ${name} could not be read: HTTP ${response.status}`);
  if (sha256(Buffer.from(await response.arrayBuffer())) !== entry.sourceSha256) {
    throw new Error(`The current ${name} has changed since the cleaned copy was made`);
  }
  return { name: file, sha256: entry.sha256, body };
}

/** @returns {Promise<{name: string, url: string, sha256: string}>} */
export async function releaseCleaned(options) {
  const { client, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = options;
  const verdict = checkApprovalTarget({
    url: clientProjectUrl(client, options.url),
    productionRef: options.productionRef,
    bypass: options.allowProductionRelease ?? isApprovalBypassRequested(),
  });
  if (!verdict.ok) throw new Error(verdict.reason);
  const { name, sha256: hash, body } = await readApprovedCleaned(options);
  const url = await uploadToBucket(client, { bucket: AUDIO_BUCKET, key: recordingFile(name), contentType: 'audio/mpeg', body, cleaned: options.config });
  const clip = { name, url, sha256: hash };
  await assertOnline(clip, { fetchImpl, wait });
  return clip;
}
