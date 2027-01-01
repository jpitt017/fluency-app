/**
 * Checks the public course audio for a background sound: the listening tracks, the
 * speaking talks and phrases, and the word cards of every week that has them online.
 *
 * It only downloads public files, as a learner's browser does, and reports. It
 * takes no key and no client, so it cannot upload, clean or release anything.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { playedAudioUrl } from '../../../lib/curriculum/cleaned-audio.mjs';
import { parseCaptionCues } from '../../../lib/curriculum/listening-clips.mjs';
import { COURSE_AUDIO } from '../../../lib/curriculum/course-audio-address.mjs';
import { WORD_CLIPS, modelTalkUrl, wordClipUrl, wordClipsReleased } from '../../../lib/curriculum/word-clips.mjs';
import { FAIL_BELOW_DB, WARN_BELOW_DB, clock, frameLevels, measureLevels, measureSamples, soundFrames } from './background-check.mjs';
import { isFirstWeek, weekSpeaker, weeksLabel } from './course-text.mjs';
import { COURSE_WEEKS, writtenFiles } from './delete-guard.mjs';
import { decodeClip } from './say-it-level.mjs';
import { readVocabPlan } from './vocab-trial.mjs';

const AT_ONCE = 6;

/**
 * Every file of the written weeks, with the address that a learner's page uses. A
 * later week can be written and not released: checkPublicAudio leaves it out when
 * nothing of it is online. For word cards, the switch in word-clips.json says it.
 */
export async function publicRecordings(approvals = WORD_CLIPS) {
  const address = (key) => `${COURSE_AUDIO}${key}`;
  const written = COURSE_WEEKS.map((week) => ({ week, ...writtenFiles(week) }));
  const recordings = [];
  for (const { week, listening: [audio, captions] } of written) {
    if (audio) recordings.push({ kind: 'listening', week, url: playedAudioUrl(address(audio)), captions: address(captions) });
  }
  for (const { week, speaking: [talk, ...phrases] } of written) {
    if (!talk) continue;
    const speaker = weekSpeaker(week);
    recordings.push({ kind: 'talk', week, speaker, url: modelTalkUrl(week, address(talk)) });
    for (const phrase of phrases) recordings.push({ kind: 'phrase', week, speaker, url: playedAudioUrl(address(phrase)) });
  }
  const released = written.filter(({ week, vocab }) => vocab.length && wordClipsReleased(week, approvals)).map(({ week }) => week);
  for (const { week, speaker, text } of await readVocabPlan(undefined, released)) {
    recordings.push({ kind: 'word', week, speaker, url: wordClipUrl(week, { target: text }, approvals) });
  }
  return recordings.map((item) => ({ ...item, name: item.url?.split('/').pop() }));
}

/** The captions name the speaker of each sentence: `<v Tom>…</v>`. */
export function speakerCues(vtt) {
  const names = [...vtt.matchAll(/<v ([^>]+)>/g)].map((match) => match[1]);
  const cues = parseCaptionCues(vtt);
  if (!cues.length || names.length !== cues.length) throw new Error('The captions do not name one speaker for each sentence');
  return cues.map(({ start, end }, index) => ({ speaker: names[index], start, end }));
}

async function get(url, fetchImpl) {
  const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000) });
  // Storage answers 400 for a file that is not there.
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { missing: [400, 404].includes(response.status) });
  return Buffer.from(await response.arrayBuffer());
}

async function measureOne(recording, { dir, fetchImpl, decode }) {
  try {
    const file = path.join(dir, recording.name);
    await writeFile(file, await get(recording.url, fetchImpl));
    const cues = recording.captions ? speakerCues((await get(recording.captions, fetchImpl)).toString('utf8')) : [];
    const samples = await decode(file);
    const last = cues.at(-1)?.end ?? 0;
    if (last > samples.length / 48_000 + 0.1) throw new Error('The captions are longer than the recording');
    const levels = frameLevels(samples);
    return { ...recording, ...measureSamples(samples, cues), levels: soundFrames(levels).map((index) => levels[index]) };
  } catch (error) {
    return { ...recording, error: error.message.replace(/\s+/g, ' ').slice(0, 160), missing: error.missing === true };
  }
}

/**
 * The parts of a later week that are not released: its listening, or its talk and
 * phrases, when not one file is online. One missing file of a released part, or any
 * other problem, is still reported as not read. Weeks 1–4 must always be online.
 */
function notPublicParts(measured) {
  const parts = new Map();
  for (const item of measured) {
    if (isFirstWeek(item.week) || item.kind === 'word') continue;
    const part = `Week ${item.week} ${item.kind === 'listening' ? 'listening' : 'speaking'}`;
    parts.set(part, [...(parts.get(part) ?? []), item]);
  }
  return [...parts].filter(([, items]) => items.every(({ missing }) => missing));
}

/**
 * The report. A short clip (under 20 s of sound) has too few quiet moments for a
 * fair verdict, so all the short clips of one voice are also measured together.
 * A short clip counts as failed only if it is below the limit and so is its group.
 */
export async function checkPublicAudio({ recordings, fetchImpl = globalThis.fetch, decode = decodeClip } = {}) {
  const wanted = recordings ?? await publicRecordings();
  const dir = await mkdtemp(path.join(tmpdir(), 'background-check-'));
  try {
    const all = [];
    for (let start = 0; start < wanted.length; start += AT_ONCE) {
      all.push(...await Promise.all(wanted.slice(start, start + AT_ONCE).map((item) => measureOne(item, { dir, fetchImpl, decode }))));
    }
    const absent = notPublicParts(all);
    const measured = all.filter((item) => !absent.some(([, items]) => items.includes(item)));
    const pools = new Map();
    const groupOf = (item) => `${item.kind}: ${item.speaker}`;
    for (const item of measured) {
      if (item.verdict === 'short') pools.set(groupOf(item), [...(pools.get(groupOf(item)) ?? []), ...item.levels]);
    }
    const groups = Object.fromEntries([...pools].map(([name, levels]) => [name, measureLevels(levels)]));
    const results = measured.map((full) => {
      const item = { ...full };
      delete item.levels;
      delete item.missing;
      if (item.error) return { ...item, outcome: 'unread' };
      if (item.verdict !== 'short') return { ...item, outcome: item.verdict };
      const group = groups[groupOf(item)].verdict;
      if (group === 'fail' && item.gapDb < FAIL_BELOW_DB) return { ...item, outcome: 'fail' };
      if ((group === 'fail' || group === 'warn') && item.gapDb < WARN_BELOW_DB) return { ...item, outcome: 'warn' };
      return { ...item, outcome: group === 'short' ? 'short' : 'pass' };
    });
    return { results, groups, notPublic: absent.map(([part]) => part), failed: results.filter((item) => item.outcome === 'fail').map((item) => item.name) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const WORDS = { pass: 'pass', warn: '**warning: listen first**', fail: '**FAIL**', short: 'too short to judge' };
const times = (item) => item.quietMoments.map(({ at }) => clock(at)).join(', ') || '–';

/** The report as Markdown lines. */
export function reportLines({ results, groups, failed, notPublic = [] }) {
  const by = (outcome) => results.filter((item) => item.outcome === outcome);
  const listening = results.filter((item) => item.kind === 'listening' && !item.error);
  const parts = (item) => [['whole track', item], ...Object.entries(item.speakers)];
  const count = (outcome) => by(outcome).length;
  const lines = [
    `# Background sound check — ${weeksLabel([...new Set(results.map(({ week }) => week))])}`,
    '',
    `${results.length} public recordings: ${count('pass')} pass, ${count('warn')} warning, ${count('fail')} fail, ${count('short')} too short to judge, ${count('unread')} not read.`,
    `Nothing was changed. The number is loud speech against quiet moments, without complete silence: below ${FAIL_BELOW_DB} dB fails, ${FAIL_BELOW_DB} to ${WARN_BELOW_DB} dB is a warning.`,
    ...(notPublic.length ? ['', `Not online, so not checked: ${notPublic.join(', ')}.`] : []),
    '',
    '## Listening tracks, by speaker',
    '',
    'Fast speech has few quiet moments, so it can be low without a background sound. Then the quietest 0.1 s is still far below the loud speech.',
    '',
    '| Recording | Speaker | dB | Result | Loud speech | Quietest 0.1 s | Listen at |',
    '| --- | --- | ---: | --- | ---: | ---: | --- |',
    ...listening.flatMap((item) => parts(item).map(([name, part]) => {
      // The worst speaker decides for the track, so the total shows its own number only.
      const result = name === 'whole track' ? `worst speaker: ${WORDS[item.verdict]}` : WORDS[part.verdict];
      return `| ${item.name} | ${name} | ${part.gapDb} | ${result} | ${part.loudDb} | ${part.quietestDb ?? '–'} | ${times(part)} |`;
    })),
    '',
    '## Talks',
    '',
    '| Recording | Speaker | dB | Result | Quietest 0.1 s | Listen at |',
    '| --- | --- | ---: | --- | ---: | --- |',
    ...results.filter((item) => item.kind === 'talk' && !item.error)
      .map((item) => `| ${item.name} | ${item.speaker} | ${item.gapDb} | ${WORDS[item.outcome]} | ${item.quietestDb ?? '–'} | ${times(item)} |`),
    '',
    '## Phrases and word cards, all clips of one voice together',
    '',
    '| Clips | dB | Result | Sound measured |',
    '| --- | ---: | --- | ---: |',
    ...Object.entries(groups).map(([name, group]) => `| ${name} | ${group.gapDb} | ${WORDS[group.verdict]} | ${group.soundSeconds} s |`),
    '',
  ];
  const short = results.filter((item) => ['phrase', 'word'].includes(item.kind) && ['fail', 'warn'].includes(item.outcome));
  if (short.length) {
    lines.push('### Clips to listen to', '', '| Recording | Speaker | dB | Result | Listen at |', '| --- | --- | ---: | --- | --- |',
      ...short.map((item) => `| ${item.name} | ${item.speaker} | ${item.gapDb} | ${WORDS[item.outcome]} | ${times(item)} |`), '');
  }
  const unread = by('unread');
  if (unread.length) lines.push('## Not read', '', ...unread.map((item) => `- ${item.name}: ${item.error}`), '');
  lines.push('## Next', '', failed.length
    ? `Failed, so a cleaned copy can be made with \`mode: clean-audio\`: ${failed.map((name) => `\`${name}\``).join(', ')}.`
    : 'No recording failed, so none is cleaned.');
  if (count('warn')) lines.push('', `Do not clean these before listening: ${by('warn').map((item) => `\`${item.name}\``).join(', ')}.`);
  return lines;
}

/** One short line, for the annotation on the run. */
export function reportNotice({ results, groups }) {
  const speakers = results.filter((item) => item.kind === 'listening' && !item.error)
    .map((item) => `W${item.week} ${Object.entries(item.speakers).map(([name, part]) => `${name} ${part.gapDb} (quietest ${part.quietestDb})`).join(', ')}`);
  const rest = results.filter((item) => item.kind !== 'listening' && ['fail', 'warn', 'unread'].includes(item.outcome))
    .map((item) => `${item.name} ${item.outcome}${item.error ? '' : ` ${item.gapDb}`}`);
  const pools = Object.entries(groups).map(([name, group]) => `${name} ${group.gapDb}`);
  return [...speakers, ...pools, ...(rest.length ? rest : ['no other warning'])].join(' | ').slice(0, 3_900);
}

