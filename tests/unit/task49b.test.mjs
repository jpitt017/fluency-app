/** Task 49, session B: wording, times and small fixes (one test per item). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { AI_TRIAL_LABEL, AI_VOICE_LABEL, resolveTrialAudio } from '../../lib/curriculum/listening-audio.ts';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const json = (path) => JSON.parse(read(path));

test('7.1: every course player says the voice is AI', () => {
  assert.equal(AI_VOICE_LABEL, 'AI voice');
  assert.equal(AI_TRIAL_LABEL, 'AI voice (British)');
  for (const file of ['SpeakingModelPlayer', 'ShadowingLab']) assert.match(read(`components/b1b2/${file}.tsx`), /\{AI_VOICE_LABEL\}/, file);
});

test('7.13: the saved track length reaches the player', () => {
  const row = { week: 1, audio_url: 'https://x/a.mp3', source: 'ai-trial', released: true };
  assert.equal(resolveTrialAudio(1, [{ ...row, duration_seconds: '151.4' }]).durationSeconds, 151.4);
  assert.equal(resolveTrialAudio(1, [row]).durationSeconds, 0, 'an older row without a length still plays');
  assert.match(read('lib/curriculum/load-listening-audio.ts'), /duration_seconds/);
});

test('7.17: the practice checklist gives the real speaking time in every week', () => {
  const topics = read('supabase-b1-b2/content/curriculum/lab-topics.json') + read('supabase-b1-b2/content/curriculum/speaking-routes-weeks-01-04.json');
  assert.doesNotMatch(topics, /about a minute/);
  assert.match(topics, /60–90 seconds/);
  assert.match(read('src/app/labs/page.tsx'), /Speak for 60–90 seconds\./);
});

test('7.18: 0.8× and 1×, and a linking example from the week’s own sentence', () => {
  const lab = read('components/b1b2/ShadowingLab.tsx');
  assert.match(lab, /PLAYBACK_RATES\.map/);
  assert.doesNotMatch(lab, /0\.85|turn_it_on/);
  const { weeks } = json('supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json');
  assert.equal(weeks.length, 32);
  for (const { week, model, linking } of weeks) {
    assert.match(linking, /^[A-Za-z]+_[A-Za-z]+$/, `week ${week}`);
    assert.ok(model.toLowerCase().includes(linking.replace('_', ' ').toLowerCase()), `week ${week}: ${linking}`);
  }
  assert.equal(weeks[0].linking, 'used_to');
});
