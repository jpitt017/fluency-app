#!/usr/bin/env node
/**
 * Stops a merge that would show a Listen button with no sound. When `released`
 * in lib/curriculum/word-clips.json is on, every word card clip must be online.
 * The same goes for week-4-talk.json and the newer Week 4 talk, and for every
 * cleaned copy that is switched on in cleaned-audio.json.
 * It only asks for public files, as a learner's browser does, and uses no key.
 */
import { pathToFileURL } from 'node:url';
import { CLEANED_AUDIO, COURSE_AUDIO_FOLDER, cleanedFileName } from '../lib/curriculum/cleaned-audio.mjs';
import { WEEK_4_TALK, WEEK_4_TALK_FILE, WORD_CLIPS, WORD_CLIP_FOLDER, wordClipUrl } from '../lib/curriculum/word-clips.mjs';
import { readVocabPlan } from './lib/course-audio/vocab-trial.mjs';

export async function missingWordClips({ config = WORD_CLIPS, talk = WEEK_4_TALK, cleaned = CLEANED_AUDIO, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
  const clips = [];
  if (config.released === true) {
    for (const { name, week, text } of await readVocabPlan()) clips.push({ name, url: wordClipUrl(week, { target: text }, config) });
  }
  if (talk.released === true) clips.push({ name: 'the Week 4 talk', url: `${WORD_CLIP_FOLDER}${WEEK_4_TALK_FILE}` });
  for (const [name, { released }] of Object.entries(cleaned)) {
    if (released === true) clips.push({ name: cleanedFileName(name), url: `${COURSE_AUDIO_FOLDER}${cleanedFileName(name)}` });
  }
  const check = async ({ name, url }) => {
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
  return (await Promise.all(clips.map(check))).filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const missing = await missingWordClips();
  if (missing.length) {
    console.error(`::error::Clips are switched on, but ${missing.length} are not online. Do not merge.\n${missing.join('\n')}`);
    process.exitCode = 1;
  } else {
    const state = ({ released }) => (released ? 'switched on and online' : 'switched off, not checked');
    console.log(`Word card clips: ${state(WORD_CLIPS)}. Week 4 talk: ${state(WEEK_4_TALK)}.`);
    for (const [name, entry] of Object.entries(CLEANED_AUDIO)) console.log(`Cleaned copy of ${name}: ${state(entry)}.`);
  }
}
