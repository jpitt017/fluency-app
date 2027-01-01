import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { applyGain, cutLongStart, evenOut, findSpeechStart, gainFor, peakLevel, speechLevel, targetLevels } from '../../scripts/lib/course-audio/even-volume.mjs';
import { generateListeningTrial, planListeningWeek, readListeningWeeks } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { generateSpeakingWeeks, planSpeakingWeeks } from '../../scripts/lib/course-audio/speaking-trial.mjs';
import { splitSentences } from '../../scripts/lib/course-audio/tts.mjs';

// Fake sound only: no request leaves this file.
const RATE = 24_000;
const near = (actual, expected, within = 0.1) => assert.ok(Math.abs(actual - expected) <= within, `${actual} is not ${expected}`);

/** A tone with this level (RMS, dBFS). Its peak is 3 dB higher. */
function tone(db, seconds, hz = 200) {
  const pcm = Buffer.alloc(Math.round(seconds * RATE) * 2);
  const amplitude = 32_768 * Math.SQRT2 * 10 ** (db / 20);
  for (let i = 0; i < pcm.length / 2; i += 1) pcm.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * hz * i) / RATE)), i * 2);
  return pcm;
}

/** Uneven noise, the same on every run. */
function noise(db, seconds) {
  const pcm = Buffer.alloc(Math.round(seconds * RATE) * 2);
  const amplitude = 32_768 * Math.sqrt(3) * 10 ** (db / 20);
  let seed = 7;
  for (let i = 0; i < pcm.length / 2; i += 1) {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    pcm.writeInt16LE(Math.round(amplitude * (seed / 1_073_741_824 - 1)), i * 2);
  }
  return pcm;
}
const quiet = (seconds) => Buffer.alloc(Math.round(seconds * RATE) * 2);
const turns = (levels, speaker = 'Gareth') => levels.map((db, index) => ({ speaker, text: `${speaker} ${index}.`, pcm: tone(db, 0.5) }));
const never = async () => assert.fail('nothing may be recorded again');

// ------------------------------------------------------------- measuring

test('the level is the speech only: silence and faint noise do not change it', () => {
  near(speechLevel(tone(-20, 1)), -20);
  near(speechLevel(Buffer.concat([quiet(2), tone(-20, 1), quiet(1), tone(-20, 1)])), -20);
  near(speechLevel(Buffer.concat([noise(-60, 3), tone(-20, 0.5)])), -20, 0.3);
  assert.equal(speechLevel(quiet(1)), -Infinity);
});

test('a speaker is compared with their own median, and with everyone when they have fewer than five sentences', () => {
  const list = (speaker, levels) => levels.map((level) => ({ speaker, level }));
  const own = [...list('A', [-20, -21, -22, -23, -40]), ...list('B', [-30, -31, -32, -33, -34])];
  assert.deepEqual(targetLevels(own), { A: -22, B: -32 });
  assert.deepEqual(targetLevels([...own, ...list('C', [-50])]), { A: -22, B: -32, C: -31 });
  assert.deepEqual(targetLevels(list('A', [-20, -21, -22, -40])), { A: null }, 'too few in the whole recording');
  assert.deepEqual(targetLevels(list('A', [-Infinity, -20, -20, -20, -20, -20])), { A: -20 }, 'silence is not a level');
});

// ------------------------------------------------------------- recording again

test('only the very quiet sentence is recorded again, and the best recording is kept', async () => {
  const asked = [];
  const tries = [-35, -21];
  const { turns: made, stopped } = await evenOut(turns([-20, -20, -38, -20, -27, -20]), {
    record: async ({ text }) => { asked.push(text); return { pcm: tone(tries.shift(), 0.5) }; },
  });
  assert.equal(stopped, false);
  assert.deepEqual(asked, ['Gareth 2.', 'Gareth 2.']);
  near(made[2].even.before, -38);
  near(made[2].even.after, -21);
  assert.deepEqual(made.map(({ even }) => even.recordings), [1, 1, 3, 1, 1, 1]);
});

test('a good second recording ends the tries, and exactly 10 dB is not too quiet', async () => {
  let calls = 0;
  const { turns: made } = await evenOut(turns([-20, -20, -20, -20, -38]), { record: async () => { calls += 1; return { pcm: tone(-20, 0.5) }; } });
  assert.deepEqual([calls, made[4].even.recordings], [1, 2]);
  const { turns: edge, stopped } = await evenOut(turns([-20, -20, -20, -20, -29.9]), { record: never });
  assert.equal(stopped, false);
  near(edge[4].even.after, -22);
});

test('still quiet after two more recordings: it stops, keeps the best one and changes no volume', async () => {
  const tries = [-33, -36];
  const { turns: made, stopped } = await evenOut(turns([-20, -20, -27, -20, -20, -38]), { record: async () => ({ pcm: tone(tries.shift(), 0.5) }) });
  assert.equal(stopped, true);
  assert.equal(tries.length, 0);
  near(speechLevel(made[5].pcm), -33);
  assert.equal(made[5].even.tooQuiet, true);
  near(speechLevel(made[2].pcm), -27);
});

test('a recording without any sound is recorded again, also when there is no fair median', async () => {
  let calls = 0;
  const { turns: made, stopped } = await evenOut([{ speaker: 'A', text: 'Hello.', pcm: quiet(1) }], { record: async () => { calls += 1; return { pcm: tone(-20, 0.5) }; } });
  assert.deepEqual([calls, stopped, made[0].even.recordings], [1, false, 2]);
  near(speechLevel(made[0].pcm), -20);
});

test('fewer than five sentences in a recording: the volume stays, with a warning', async () => {
  const log = [];
  const { turns: made } = await evenOut(turns([-20, -20, -38]), { record: never, log: (line) => log.push(line) });
  near(speechLevel(made[2].pcm), -38);
  assert.match(log.join('\n'), /::warning::Fewer than 5 sentences/);
});

// ------------------------------------------------------------- volume

test('each sentence comes within 3 dB of the median, up or down, and near ones are not touched', async () => {
  const before = turns([-20, -20, -20, -20, -22.9, -26, -28, -14, -20, -20]);
  const { turns: made } = await evenOut(before, { record: never });
  made.forEach(({ pcm, even }, index) => {
    assert.ok(Math.abs(speechLevel(pcm) + 20) <= 3, `sentence ${index}`);
    assert.ok(Math.abs(even.gainDb) <= 8);
    assert.equal(pcm.length, before[index].pcm.length);
    if (![5, 6, 7].includes(index)) assert.deepEqual(pcm, before[index].pcm);
  });
});

test('the change is 8 dB at most, and never past the peak limit', () => {
  assert.equal(gainFor(-30, -20, -20), 8);
  assert.equal(gainFor(-5, -20, -2), -8);
  assert.equal(gainFor(-23, -20, -10), 0);
  near(gainFor(-28, -20, -5), 4, 0.001);
  assert.equal(gainFor(-28, -20, -0.5), 0, 'a peak above the limit is left as it is');
  const pcm = tone(-12, 0.2);
  near(peakLevel(applyGain(pcm, gainFor(-28, -20, peakLevel(pcm)))), -3, 0.1);
});

test('a quiet sentence with one high peak does not clip, and the report says what is left', async () => {
  const list = turns([-20, -20, -20, -20, -28]);
  // 0.2 ms at -4 dBFS.
  for (let i = 0; i < 5; i += 1) list[4].pcm.writeInt16LE(20_675, 6_000 + i * 2);
  const { turns: made } = await evenOut(list, { record: never });
  near(peakLevel(made[4].pcm), -1, 0.05);
  assert.match(made[4].even.warnings.join(), /still 4\.\d dB quieter than the median/);
});

test('a sentence far louder than the median comes down by 8 dB, with a warning', async () => {
  const { turns: made } = await evenOut(turns([-30, -30, -30, -30, -15]), { record: never });
  near(speechLevel(made[4].pcm), -23);
  assert.match(made[4].even.warnings.join(), /still 7 dB louder/);
});

// ------------------------------------------------------------- the start

test('a long start with silence or faint noise is cut to 0.1 s, and the speech is all there', () => {
  const speech = tone(-20, 0.6);
  for (const lead of [quiet(1.3), noise(-60, 1.3), noise(-52, 1.3)]) {
    const made = cutLongStart(Buffer.concat([lead, speech]));
    assert.equal(made.cut, true);
    near(made.pcm.length / 2 / RATE, 0.7, 0.011);
    assert.deepEqual(made.pcm.subarray(-speech.length), speech);
  }
});

test('a start of 0.3 s or less is not cut', () => {
  for (const seconds of [0, 0.1, 0.29, 0.3]) {
    const pcm = Buffer.concat([noise(-60, seconds), tone(-20, 0.6)]);
    assert.deepEqual(cutLongStart(pcm).pcm, pcm);
  }
  assert.equal(cutLongStart(Buffer.concat([quiet(0.33), tone(-20, 0.6)])).cut, true);
});

test('soft sounds before the clear speech are kept', () => {
  // A soft "f", and an "s" with the short silence of a "t" after it.
  for (const soft of [noise(-46, 0.15), Buffer.concat([noise(-46, 0.12), noise(-62, 0.08)])]) {
    const speech = Buffer.concat([soft, tone(-20, 0.6)]);
    const made = cutLongStart(Buffer.concat([noise(-62, 1.3), speech]));
    assert.equal(made.cut, true);
    near(made.pcm.length / 2 / RATE, 0.1 + speech.length / 2 / RATE, 0.011);
    assert.deepEqual(made.pcm.subarray(-speech.length), speech);
  }
});

test('a long soft start that could be speech is kept, and the report says so', async () => {
  const soft = Buffer.concat([noise(-45, 1), tone(-20, 0.6)]);
  assert.equal(findSpeechStart(soft).start, 0);
  const { turns: made } = await evenOut([...turns([-20, -20, -20, -20]), { speaker: 'Gareth', text: 'Soft.', pcm: soft }], { record: never });
  assert.deepEqual(made[4].pcm, soft);
  assert.match(made[4].even.warnings.join(), /1\.00 s of soft sound before the clear speech was kept/);
});

test('a click in the noise is not the start of the speech', () => {
  const made = cutLongStart(Buffer.concat([noise(-60, 0.5), tone(-20, 0.02), noise(-60, 0.7), tone(-20, 0.6)]));
  assert.equal(made.cut, true);
  near(made.pcm.length / 2 / RATE, 0.7, 0.011);
});

// ------------------------------------------------------------- the two modes

const week5 = (await readListeningWeeks()).find(({ week }) => week === 5);
const { utterances, characters } = planListeningWeek(week5);
const QUIET = "I'll do it tonight.";

/** `sound(text, time)` is the sound of a sentence the first, second … time it is recorded. */
async function studio(t, sound) {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'even-volume-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const texts = [];
  const writes = [];
  const log = [];
  const client = {
    storage: { from: (bucket) => ({ upload: async (key) => { writes.push(`${bucket}/${key}`); return { error: null }; } }) },
    from: (table) => ({ upsert: async () => { writes.push(table); return { error: null }; } }),
  };
  const fetchImpl = async (url, init) => {
    const { text } = JSON.parse(init.body);
    texts.push(text);
    return new Response(sound(text, texts.filter((item) => item === text).length));
  };
  const options = { apiKey: 'fake', client, fetchImpl, outputDir, upload: true, log: (line) => log.push(line), encoder: async (wav, file) => writeFile(file, wav), checkBackground: async () => ({}) };
  return { options, texts, writes, log, outputDir };
}

/** The start and end of each caption, in seconds. */
const cues = (vtt) => [...vtt.matchAll(/(\d+):(\d+):([\d.]+) --> (\d+):(\d+):([\d.]+)/g)].map(([, ...n]) => [n[0] * 3600 + n[1] * 60 + Number(n[2]), n[3] * 3600 + n[4] * 60 + Number(n[5])]);

test('Week 5: the quiet line is recorded again, the start is cut, and the captions fit the sound', async (t) => {
  assert.equal(utterances.filter(({ text }) => text === QUIET).length, 1);
  const first = utterances[0].text;
  const { options, texts, writes } = await studio(t, (text, time) => {
    if (text === first) return Buffer.concat([noise(-60, 1.3), tone(-20, 0.5)]);
    return tone(text === QUIET && time === 1 ? -38 : -20, 0.5);
  });
  const made = await generateListeningTrial({ ...options, weekSpec: week5 });
  assert.deepEqual(texts, [...utterances.map(({ text }) => text), QUIET]);
  assert.equal(made.charactersUsed, characters + QUIET.length);
  assert.equal(writes.length, 3, 'MP3, captions and the unreleased row');

  const wav = (await readFile(made.mp3Path)).subarray(44);
  const times = cues(await readFile(made.vttPath, 'utf8'));
  assert.equal(times.length, utterances.length);
  near(times[0][1], 0.6, 0.011);
  near(times.at(-1)[1], wav.length / 2 / RATE, 0.001);
  near(made.durationSeconds, wav.length / 2 / RATE, 0.01);
  times.forEach(([from, to], index) => {
    const at = (seconds) => Math.round(seconds * RATE) * 2;
    near(speechLevel(wav.subarray(at(from), at(to))), -20, 0.3);
    if (index) assert.equal(speechLevel(wav.subarray(at(times[index - 1][1]) + 100, at(from) - 100)), -Infinity, 'only silence between two captions');
  });

  const report = made.volumeReport.join('\n');
  assert.equal(made.volumeReport.filter((line) => /^\| \d/.test(line)).length, 2, 'only the changed sentences');
  assert.match(report, /\| 0:00\.0 \| Kirsty \| .* \| 1 \| start cut from 1\.30 s to 0\.10 s \|/);
  assert.match(report, /\| \d:\d\d\.\d \| Gareth \| I'll do it tonight\. \| -38\.0 dB \| -20\.0 dB \| -20\.0 dB \| 2 \| recorded again \|/);
});

test('Week 5: still quiet after two more recordings, so nothing is uploaded and the files are kept', async (t) => {
  const { options, texts, writes, outputDir } = await studio(t, (text) => tone(text === QUIET ? -38 : -20, 0.2));
  await assert.rejects(generateListeningTrial({ ...options, weekSpec: week5 }), (error) => {
    assert.match(error.message, /Week 5 listening: stopped.*Gareth: "I'll do it tonight\." \(-38\.0 dB, median -20\.0 dB, recorded 3 time\(s\)\).*not uploaded/);
    assert.match(error.volumeReport.join('\n'), /STILL TOO QUIET/);
    return true;
  });
  assert.equal(texts.filter((text) => text === QUIET).length, 3);
  assert.equal(texts.length, utterances.length + 2);
  assert.deepEqual(writes, []);
  assert.deepEqual((await readdir(outputDir)).sort(), ['week-5-listening.mp3', 'week-5-listening.vtt']);
});

test('the character limit counts the extra recordings', async (t) => {
  const sound = (text) => tone(text === QUIET ? -38 : -20, 0.2);
  for (const [room, extra] of [[QUIET.length - 1, 0], [QUIET.length, 1], [QUIET.length * 2, 2]]) {
    const { options, texts, writes, outputDir } = await studio(t, sound);
    await assert.rejects(generateListeningTrial({ ...options, weekSpec: week5, limit: characters + room }), (error) => {
      assert.equal(/The character limit left no room/.test(error.message), extra < 2);
      return true;
    });
    assert.equal(texts.length, utterances.length + extra);
    assert.deepEqual(writes, []);
    assert.equal((await readdir(outputDir)).length, 2, 'the files are kept');
  }
});

test('Weeks 1–4 are never measured or changed, also with a very quiet sentence', async (t) => {
  for (const week of [1, 2, 3, 4]) {
    const weekSpec = (await readListeningWeeks()).find((item) => item.week === week);
    const plan = planListeningWeek(weekSpec);
    const { options, texts } = await studio(t, (text) => tone(text === plan.utterances[1].text ? -45 : -20, 0.1));
    const made = await generateListeningTrial({ ...options, weekSpec, cleaned: {} });
    assert.deepEqual(texts, plan.utterances.map(({ text }) => text));
    assert.equal(made.volumeReport, undefined);
  }
  const { options, texts } = await studio(t, () => tone(-45, 0.1));
  const { specs } = await planSpeakingWeeks({ weeks: [1, 4] });
  assert.deepEqual((await generateSpeakingWeeks({ ...options, weeks: [1, 4] })).volumeReport, []);
  assert.deepEqual(texts, specs.map(({ text }) => text), 'one request for each clip');
});

test('speaking, Week 5: one quiet sentence of the talk and one quiet piece are recorded again', async (t) => {
  const { specs } = await planSpeakingWeeks({ weeks: [5] });
  const sentences = specs.flatMap(({ text }) => splitSentences(text));
  const again = [splitSentences(specs[0].text)[3], specs[2].text];
  const { options, texts, writes } = await studio(t, (text, time) => tone(again.includes(text) && time === 1 ? -40 : -20, 0.2));
  const { clips, charactersUsed, volumeReport } = await generateSpeakingWeeks({ ...options, weeks: [5] });
  assert.deepEqual(texts, [...sentences, ...again]);
  assert.equal(charactersUsed, texts.join('').length);
  assert.deepEqual(writes, specs.map(({ key }) => `course-audio-review/${key}`));
  // 0.5 s, then three sentences of 0.2 s with a pause of 0.3 s after each.
  assert.match(volumeReport.join('\n'), /\| Talk, 0:02\.0 \| Aisha \|/);
  assert.match(volumeReport.join('\n'), /\| Piece 2, 0:00\.5 \| Aisha \|/);
  const talk = (await readFile(clips[0].mp3Path)).subarray(44);
  near(talk.length / 2 / RATE, 0.5 + 13 * 0.2 + 12 * 0.3 + 0.5, 0.001);
});

test('speaking: a piece that stays quiet stops every upload, and all four files are kept', async (t) => {
  const { specs } = await planSpeakingWeeks({ weeks: [5] });
  const { options, writes, outputDir } = await studio(t, (text) => tone(text === specs[3].text ? -40 : -20, 0.2));
  await assert.rejects(generateSpeakingWeeks({ ...options, weeks: [5] }), /Week 5 speaking: stopped.*Piece 3, 0:00\.5 Aisha.*No clip of Week 5 was uploaded/);
  assert.deepEqual(writes, []);
  assert.equal((await readdir(outputDir)).length, 4);
});

test('the workflow keeps the files for a listen when a run stops', () => {
  const { steps } = YAML.parse(readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8')).jobs.run;
  for (const name of ['review', 'speaking-review']) {
    const step = steps.find((item) => item.uses?.startsWith('actions/upload-artifact') && item.with.name === name);
    assert.match(step.if, /!cancelled\(\)/, name);
  }
});
