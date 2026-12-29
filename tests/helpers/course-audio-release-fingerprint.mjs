/**
 * Runs every release and revoke mode with fake services, and returns every
 * request it makes: files, addresses, hashes of the files and database rows.
 * Also the addresses that a learner's page uses.
 *
 * tests/fixtures/course-audio-release-weeks-01-04.json was made with this file
 * and the code of commit b4f3ede, before any mode knew a later week.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(new URL('../../', import.meta.url));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** The real command line against tests/helpers/fake-supabase-services.mjs. */
export async function runRelease(args, { root = HERE, env = {} } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'release-'));
  const log = path.join(dir, 'requests.jsonl');
  try {
    await writeFile(log, '');
    const { status, output } = await new Promise((resolve) => {
      execFile(process.execPath, ['--import', path.join(HERE, 'tests/helpers/fake-supabase-services.mjs'), path.join(root, 'scripts/generate-course-audio.mjs'), ...args], {
        cwd: dir,
        env: { PATH: process.env.PATH, FAKE_REQUESTS: log, NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'fake', ...env },
      }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, output: stdout + stderr }));
    });
    return { status, output, requests: (await readFile(log, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** A folder like a reviewed download: each file contains its own name. */
export async function reviewedFolder(dir, manifest, plan, run) {
  await mkdir(dir, { recursive: true });
  const clips = plan.map((spec) => ({ ...spec, sha256: sha256(spec.name), source: { run } }));
  for (const { name } of clips) await writeFile(path.join(dir, `${name}.mp3`), name);
  await writeFile(path.join(dir, manifest), JSON.stringify({ clips }));
  return dir;
}

export async function releaseFingerprints(root = HERE) {
  const load = (file) => import(pathToFileURL(path.join(root, file)).href);
  const { readSayItPlan } = await load('scripts/lib/course-audio/say-it-trial.mjs');
  const { readVocabPlan } = await load('scripts/lib/course-audio/vocab-trial.mjs');
  const { publicRecordings } = await load('scripts/lib/course-audio/public-background.mjs');
  const { wordClipUrl } = await load('lib/curriculum/word-clips.mjs');
  const dir = await mkdtemp(path.join(tmpdir(), 'release-files-'));
  const weeks = [1, 2, 3, 4];
  const cards = await readVocabPlan(undefined, weeks);
  const { clips: lines } = await readSayItPlan(undefined, weeks);
  try {
    const say = await reviewedFolder(path.join(dir, 'say'), 'say-it-review.json', lines, '1');
    const vocab = await reviewedFolder(path.join(dir, 'vocab'), 'vocab-review.json', cards, '51763294791');
    await writeFile(path.join(dir, 'speaking-week-4-model.mp3'), 'the talk');
    const runs = [
      ...['--release', '--revoke', '--speaking-release', '--speaking-revoke'].flatMap((mode) => weeks.map((week) => [mode, String(week)])),
      ['--say-it-release', say, '--only', lines.map(({ name }) => name).join(',')],
      ['--vocab-release', vocab, '--weeks', '1,2,3,4'],
      ['--speaking-week-4-release', dir],
    ];
    const result = {};
    for (const args of runs) {
      const { status, requests } = await runRelease(args, { root, env: args[0] === '--speaking-week-4-release' ? { FAKE_REVIEW: 'the talk' } : {} });
      result[args[0].includes('voke') || /^\d$/.test(args[1]) ? args.join(' ') : args[0]] = { status, requests };
    }
    result['word card addresses'] = Object.fromEntries(cards.map(({ week, text, name }) => [name, wordClipUrl(week, { target: text })]));
    result['public recordings'] = (await publicRecordings()).filter(({ week }) => week <= 4);
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
