/** Task 49, session B: wording, times and small fixes (one test per item). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { ADULT_COURSE_TEXT } from '../../lib/auth/adult-confirmation.mjs';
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

test('7.2, 7.21, 7.22, 7.24, 7.67: the privacy page says who does what, in B1 English', () => {
  const privacy = read('src/app/privacy/page.tsx');
  assert.match(privacy, />In short</);
  for (const label of ['What we collect', 'How long we keep it', 'How to delete it']) assert.ok(privacy.includes(label), label);
  // The page follows the real setting: Groq is "the backup" only while Google comes first.
  assert.match(privacy, /googleFirst = transcriptionProvider\(process\.env\) === 'gemini'/);
  assert.match(privacy, /up to 55 days to check for misuse/);
  // The course audio comes from ElevenLabs, as the generator's own setting says.
  assert.match(read('scripts/lib/course-audio/tts.mjs'), /TTS_PROVIDER = 'elevenlabs'/);
  assert.match(privacy, /<strong>ElevenLabs:<\/strong> Made the course audio/);
  assert.doesNotMatch(privacy, /OpenAI/);
  // The app's own retention periods did not change.
  assert.match(privacy, /older than 12 months/);
  assert.match(privacy, /after 90 days without use/);
  for (const page of ['privacy', 'terms']) assert.match(read(`src/app/${page}/page.tsx`), /Last updated: 18 December 2026/);
  assert.doesNotMatch(privacy, /\[(?:name|email|controller)|TODO|placeholder/i, 'no placeholder is ever published (7.23)');
});

test('7.3: adults-only text on registration', () => {
  assert.equal(ADULT_COURSE_TEXT, 'This course is for adults (18+).');
  assert.match(read('src/app/login/page.tsx'), /\{?ADULT_COURSE_TEXT\}?/);
});

test('7.8: the delete dialog has the agreed words, accepts any capitals and starts on Cancel', () => {
  const dialog = read('components/b1b2/DeleteDataButton.tsx');
  assert.match(dialog, /Delete all your learning data\?/);
  assert.match(dialog, /This deletes your recordings, your writing, your answers, your review cards and your feedback\./);
  assert.match(dialog, />Type DELETE to confirm</);
  assert.match(dialog, /typed\.trim\(\)\.toUpperCase\(\) === 'DELETE'/);
  assert.match(dialog, /autoFocus\s+disabled=\{busy\}\s+onClick=\{close\}/);
  assert.match(dialog, /\{hasSubscription && <> If you pay/);
  assert.match(dialog, /'Your data has been deleted\.'/);
  assert.doesNotMatch(dialog, /SRS|Stripe|<code|AI feedback logs/);
  // The list in the dialog names each kind of data the deletion covers.
  const tables = read('scripts/lib/test-user.mjs');
  for (const table of ['speaking_attempts', 'writing_submissions', 'week_input_answers', 'vocab_cards', 'learner_errors']) assert.ok(tables.includes(table), table);
});
