import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assertQuietBackground, clock, measureSamples, verdictFor } from '../../scripts/lib/course-audio/background-check.mjs';
import { generateListeningTrial, readListeningWeeks } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { track } from '../helpers/fake-speech.mjs';

const seconds = (samples) => samples.length / 48_000;

test('the limits: below 30 fails, 30 to 35 warns, and a short clip gets no verdict', () => {
  assert.equal(verdictFor(29.99, 60), 'fail');
  assert.equal(verdictFor(30, 60), 'warn');
  assert.equal(verdictFor(34.99, 60), 'warn');
  assert.equal(verdictFor(35, 60), 'pass');
  assert.equal(verdictFor(10, 19.9), 'short');
});

test('a background sound is found, and the complete silence between sentences does not hide it', () => {
  const noisy = measureSamples(track([{ backgroundDb: -39, sentences: 20, pause: 1.5 }]));
  assert.equal(noisy.verdict, 'fail');
  assert.ok(noisy.gapDb > 20 && noisy.gapDb < 30, `${noisy.gapDb}`);
  // More silence changes nothing.
  assert.ok(Math.abs(noisy.gapDb - measureSamples(track([{ backgroundDb: -39, sentences: 20, pause: 0.2 }])).gapDb) < 1);
  assert.equal(measureSamples(track([{ backgroundDb: -47, sentences: 20 }])).verdict, 'warn');
  assert.equal(measureSamples(track([{ backgroundDb: -62, sentences: 20 }])).verdict, 'pass');
  assert.throws(() => measureSamples(new Int16Array(96_000)), /no sound/);
});

test('one noisy speaker is found although the clean speaker hides it in the total', () => {
  const clean = track([{ backgroundDb: -64, sentences: 30 }]);
  const noisy = track([{ backgroundDb: -39, sentences: 15 }]);
  const samples = Int16Array.from([...clean, ...noisy]);
  const split = seconds(clean);
  const cues = [{ speaker: 'Aisha', start: 0, end: split }, { speaker: 'Tom', start: split, end: seconds(samples) }];
  const result = measureSamples(samples, cues);
  assert.ok(result.gapDb >= 35, `the total alone would pass: ${result.gapDb}`);
  assert.equal(result.speakers.Aisha.verdict, 'pass');
  assert.equal(result.speakers.Tom.verdict, 'fail');
  assert.equal(result.verdict, 'fail');
  assert.ok(result.speakers.Tom.quietMoments.length > 0);
  for (const { at } of result.speakers.Tom.quietMoments) assert.ok(at >= split - 0.1, 'the times are the speaker\'s own');
  assert.throws(() => measureSamples(samples, [{ speaker: 'Dan', start: 900, end: 910 }]), /do not fit this recording/);
});

test('the gate names the speaker and the times, and a warning does not stop the track', async () => {
  const result = (verdict, gapDb) => ({ verdict, gapDb, speakers: { Tom: { verdict, gapDb, quietMoments: [{ at: 72.4, seconds: 0.3 }] }, Aisha: { verdict: 'pass', gapDb: 50, quietMoments: [] } } });
  await assert.rejects(assertQuietBackground('/x/week-2-listening.mp3', [], { measure: async () => result('fail', 25) }),
    /week-2-listening\.mp3 has a background sound.*Tom: 25 dB, listen at 1:12\.4\. It was not uploaded/);
  const lines = [];
  await assertQuietBackground('/x/a.mp3', [], { measure: async () => result('warn', 32), log: (line) => lines.push(line) });
  assert.match(lines.join(), /^::warning::a\.mp3 may have.*Tom: 32 dB/);
  assert.equal(clock(59.96), '1:00.0');
});

test('a new listening track with a background sound is never uploaded, and no row is written', async (t) => {
  const outputDir = await mkdtemp(path.join(tmpdir(), 'background-'));
  t.after(() => rm(outputDir, { recursive: true, force: true }));
  const refuse = () => { throw new Error('no upload and no database row expected'); };
  await assert.rejects(generateListeningTrial({
    weekSpec: (await readListeningWeeks()).find((week) => week.week === 4),
    outputDir,
    apiKey: 'test-key',
    fetchImpl: async () => new Response(Buffer.alloc(48_000, 1)),
    client: { from: refuse, storage: { from: refuse } },
    upload: true,
    cleaned: {},
    encoder: async () => {},
    checkBackground: (file, cues) => assertQuietBackground(file, cues, { measure: async () => ({ verdict: 'fail', gapDb: 24.7, speakers: {}, quietMoments: [{ at: 3, seconds: 0.2 }] }) }),
  }), /whole recording: 24\.7 dB, listen at 0:03\.0/);
});
