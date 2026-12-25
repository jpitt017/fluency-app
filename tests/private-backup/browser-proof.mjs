/**
 * After `local-proof.mjs after`: the real app, started against the restored
 * LOCAL setup. An invented learner signs in on the login page, sees the written
 * work and really plays the recording. Run by hand, like local-proof.mjs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const { anna } = JSON.parse(readFileSync(path.join(process.env.PROOF_DIR, 'state.json'), 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  const page = await browser.newPage({ baseURL: 'http://127.0.0.1:3000' });
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(anna.email);
  await page.getByLabel('Password', { exact: true }).fill('Invented-Learner-1!');
  await Promise.all([page.waitForURL(/\/dashboard|\/labs/, { waitUntil: 'commit' }), page.getByRole('button', { name: /Sign in/i }).click()]);
  console.log('ok  Anna signs in on the login page of the restored app');

  await page.goto('/week/1/grammar');
  await page.getByRole('tab', { name: /Use it/ }).or(page.getByRole('button', { name: /Use it/ })).first().click();
  const written = page.getByText('Invented sentence by anna.').first();
  for (let step = 1; step <= 2 && !(await written.isVisible()); step += 1) await page.locator('button:visible', { hasText: new RegExp(`^${step}$`) }).first().click();
  await written.waitFor({ timeout: 10_000 });
  console.log('ok  she sees the sentence that she wrote before the backup');

  await page.goto('/week/1/speaking');
  const player = page.locator('audio').first();
  await player.waitFor({ state: 'attached' });
  const played = await player.evaluate(async (audio) => {
    await audio.play();
    await new Promise((resolve, reject) => { audio.onended = resolve; audio.onerror = () => reject(new Error('audio error')); setTimeout(() => reject(new Error('did not end')), 10_000); });
    return audio.currentTime;
  });
  assert.ok(played > 1.5, `played only ${played} s`);
  console.log(`ok  she plays her recording to the end (${played.toFixed(1)} seconds)`);
  if (process.env.SCREENSHOT) await page.screenshot({ path: process.env.SCREENSHOT, fullPage: true });
} finally { await browser.close(); }
