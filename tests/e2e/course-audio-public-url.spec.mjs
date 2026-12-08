import { test, expect } from './helpers/isolated-test.mjs';

/**
 * 0106 drops the "public read course audio" SELECT policy from storage.objects
 * (it let anyone LIST every object in the bucket). Playback does not depend on
 * any storage policy: course-audio is a public bucket, so the audio element
 * fetches by public URL with no session at all. The CI seed (scripts/seed-e2e-supabase.mjs)
 * uploads e2e-fixtures/week-1-silence.wav before this suite runs, so this test
 * fetches the exact public URL pattern the app builds in lib/b1b2/audio.ts
 * (/storage/v1/object/public/course-audio/<key>) and expects the WAV bytes,
 * with no auth headers of any kind.
 */
const supabaseUrl = process.env.E2E_SUPABASE_URL;

test('course audio still plays by public URL with no session after the listing-policy drop', async () => {
  test.skip(!supabaseUrl, 'E2E_SUPABASE_URL is not set');
  const publicUrl = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/public/course-audio/e2e-fixtures/week-1-silence.wav`;
  const response = await fetch(publicUrl);
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type') ?? '').toMatch(/audio|octet-stream/i);
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(bytes.length).toBeGreaterThan(44);
  expect(bytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
});
