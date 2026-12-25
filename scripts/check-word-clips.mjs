#!/usr/bin/env node
/**
 * Stops a merge that would show a Listen button with no sound. When `released`
 * in lib/curriculum/word-clips.json is on, every word card clip must be online.
 * It only asks for public files, as a learner's browser does, and uses no key.
 */
import { pathToFileURL } from 'node:url';
import { WORD_CLIPS, wordClipUrl } from '../lib/curriculum/word-clips.mjs';
import { readVocabPlan } from './lib/course-audio/vocab-trial.mjs';

export async function missingWordClips({ config = WORD_CLIPS, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  if (config.released !== true) return [];
  const check = async ({ name, week, text }) => {
    const url = wordClipUrl(week, { target: text }, config);
    let problem;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (attempt > 1) await wait(2_000 * attempt);
      try {
        const response = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(15_000) });
        if (response.ok && response.headers.get('content-type')?.startsWith('audio/')) return null;
        problem = `HTTP ${response.status}`;
      } catch (error) {
        problem = error.message;
      }
    }
    return `${name}: ${problem}`;
  };
  return (await Promise.all((await readVocabPlan()).map(check))).filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = await missingWordClips();
  if (missing.length) {
    console.error(`::error::Word card clips are switched on, but ${missing.length} are not online. Do not merge.\n${missing.join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log(WORD_CLIPS.released ? 'All word card clips are online.' : 'Word card clips are switched off: nothing to check.');
  }
}
