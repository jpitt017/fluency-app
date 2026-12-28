/**
 * Runs the four recording modes with fake services and returns one fingerprint
 * for each file: the requests (voice, settings, speed and exact text), the sound
 * with its pauses, the captions, the storage address and the database row.
 *
 * tests/fixtures/course-audio-weeks-01-04.json was made with this file and the
 * audio code of commit f5f0f77, before the tool could record any other week.
 */
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { generateListeningTrial, readListeningWeeks } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { generateSpeakingTrials, readSpeakingClipSpecs } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { generateSayItClips } from '../../scripts/lib/course-audio/say-it-trial.mjs';
import { readVocabPlan } from '../../scripts/lib/course-audio/vocab-trial.mjs';
import { recordClips } from '../../scripts/lib/course-audio/say-it-trial.mjs';

const hash = (value) => createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex').slice(0, 16);

export async function recordingFingerprints(weeks) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fingerprint-'));
  let requests = [];
  let writes = [];
  // The sound depends on the text, so the hash of the file also covers the order and the pauses.
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push([url, body]);
    return new Response(Buffer.alloc(body.text.length * 200, 1 + (body.text.length % 100)));
  };
  const client = {
    storage: { from: (bucket) => ({ upload: async (key, body, { contentType }) => { writes.push([bucket, key, contentType, hash(body)]); return { error: null }; } }) },
    from: (table) => ({ upsert: async (row, options) => { writes.push([table, { ...row, generated_at: null }, options]); return { error: null }; } }),
  };
  const encoder = async (wav, file) => writeFile(file, wav);
  // `cleaned: {}`: Week 4 is protected now, because its cleaned copy is live. Its text must stay the same too.
  const options = { apiKey: 'fake', client, fetchImpl, encoder, weeks, cleaned: {} };
  const result = {};
  const save = async (name, file) => {
    result[name] = hash([requests, writes, hash(await readFile(file))]);
    requests = [];
    writes = [];
  };
  try {
    for (const weekSpec of (await readListeningWeeks()).filter(({ week }) => weeks.includes(week))) {
      const made = await generateListeningTrial({ ...options, weekSpec, outputDir: dir, upload: true, checkBackground: async () => ({}) });
      await save(path.basename(made.mp3Path), made.mp3Path);
    }
    for (const spec of await readSpeakingClipSpecs(undefined, weeks)) {
      const [made] = await generateSpeakingTrials({ ...options, outputDir: dir, specs: [spec] });
      await save(path.basename(made.mp3Path), made.mp3Path);
    }
    const files = path.join(dir, 'files');
    await mkdir(files);
    const planned = { say: await generateSayItClips({ ...options, outputDir: files }), vocab: null };
    planned.vocab = await recordClips({ ...options, outputDir: files, plan: await readVocabPlan(undefined, weeks), manifestFile: 'vocab.json', limit: 100_000 });
    // Each clip of the manifest has its text, voice, file name and the hash of its sound.
    for (const clip of [...planned.say.clips, ...planned.vocab.clips]) result[`${clip.name}.mp3`] = hash(clip);
    result['requests of the Say it and word clips'] = hash(requests);
    if (writes.length) throw new Error('Say it and word clips must stay files only');
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
