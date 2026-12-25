/**
 * Releases the approved Week 4 talk, and nothing else, under a new file name.
 * The old talk and the three pronunciation clips are never written, and no
 * database row changes. Learners hear the new talk only after `released` in
 * lib/curriculum/week-4-talk.json is turned on, in the same merge as its text.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WEEK_4_TALK, WEEK_4_TALK_FILE } from '../../../lib/curriculum/word-clips.mjs';
import { AUDIO_BUCKET, TRIAL_PREFIX } from './delete-guard.mjs';
import { checkApprovalTarget, isApprovalBypassRequested } from './environment.mjs';
import { clientProjectUrl, downloadFromReview, uploadToBucket } from './publish.mjs';
import { readWeek4Talk, speakingClipKey } from './speaking-trial.mjs';
import { assertOnline } from './vocab-release.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** The approved file, or an error when the talk's text has changed since. Files only. */
export async function readApprovedTalk({ artifactDir, approved = WEEK_4_TALK, curriculum }) {
  const { text } = await readWeek4Talk(curriculum);
  if (sha256(text) !== approved.textSha256) throw new Error('The Week 4 talk has changed since the clip was recorded');
  const body = await readFile(path.join(artifactDir, 'speaking-week-4-model.mp3'));
  return { name: WEEK_4_TALK_FILE, sha256: sha256(body), body };
}

/** @returns {Promise<{name: string, url: string, sha256: string}>} */
export async function releaseWeek4Talk(options) {
  const { client, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = options;
  const verdict = checkApprovalTarget({
    url: clientProjectUrl(client, options.url),
    productionRef: options.productionRef,
    bypass: options.allowProductionRelease ?? isApprovalBypassRequested(),
  });
  if (!verdict.ok) throw new Error(verdict.reason);
  const { name, sha256: hash, body } = await readApprovedTalk(options);
  const inReview = await downloadFromReview(client, speakingClipKey(4, 'model'));
  if (sha256(inReview) !== hash) throw new Error('The talk in the private review bucket is not the approved file');
  const url = await uploadToBucket(client, { bucket: AUDIO_BUCKET, key: `${TRIAL_PREFIX}${name}`, contentType: 'audio/mpeg', body });
  const clip = { name, url, sha256: hash };
  await assertOnline(clip, { fetchImpl, wait });
  return clip;
}
