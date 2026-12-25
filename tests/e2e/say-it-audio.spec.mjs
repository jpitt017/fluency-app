import { COURSE_AUDIO } from '../../lib/curriculum/course-audio-address.mjs';
import { createReadingLearner, canUseReadingGateFixture, removeReadingLearner } from './helpers/reading-gate.mjs';
import { expect, test } from './helpers/isolated-test.mjs';

const CLIP = `${COURSE_AUDIO}weeks-01-04/ai-trial/`;
const CHECK_AUDIO = { 1: [true, false], 2: [true, true], 3: [true, true], 4: [true, true] };

test('Listen and say: Listen, Slow and the quick checks in Weeks 1–4, on a phone', async ({ page }) => {
  test.skip(!canUseReadingGateFixture, 'Needs a signed-in test learner');
  test.setTimeout(150_000);
  // Fake audio: nothing is downloaded, from the live site or anywhere else.
  await page.addInitScript(() => {
    window.played = [];
    window.audioFails = false;
    window.Audio = class {
      constructor(src) { this.src = src; this.currentTime = 0; }
      pause() {}
      async play() {
        window.played.push({ src: this.src, rate: this.playbackRate });
        if (window.audioFails) throw new DOMException('no source', 'NotSupportedError');
      }
    };
  });
  await page.setViewportSize({ width: 375, height: 667 });
  const { admin, user } = await createReadingLearner(page, 'say-it-audio');
  try {
    for (const week of [1, 2, 3, 4]) {
      const response = await page.goto(`/week/${week}/grammar`);
      const html = await response.text();
      expect(html).not.toContain('audioText');
      expect(html).not.toMatch(/say-it-w\d-c\d/);
      await page.getByRole('button', { name: 'All steps' }).click();
      await page.getByRole('button', { name: /^2\. Learn it/ }).click();
      const panel = page.getByTestId('say-it');
      const title = panel.locator('summary');
      await expect(title).toContainText('Listen and say');
      await title.click();
      await expect(panel.getByText('AI voice')).toBeVisible();

      const lines = panel.locator('ul > li');
      await expect(lines).toHaveCount(6);
      for (let index = 0; index < 6; index += 1) {
        await page.evaluate(() => { window.played = []; });
        await lines.nth(index).getByRole('button', { name: /^Listen/ }).click();
        await lines.nth(index).getByRole('button', { name: /^Slow/ }).click();
        const played = await page.evaluate(() => window.played);
        expect(played.map((item) => item.src)).toEqual(Array(2).fill(`${CLIP}say-it-w${week}-s${index + 1}.mp3`));
        expect(played[1].rate).toBeLessThan(played[0].rate);
      }

      const checks = panel.getByRole('region', { name: 'Quick check' }).locator('[data-answer-item]');
      await expect(checks).toHaveCount(2);
      for (const index of [0, 1]) {
        const listen = checks.nth(index).getByRole('button', { name: /^Listen/ });
        await expect(listen).toHaveCount(CHECK_AUDIO[week][index] ? 1 : 0);
        if (!CHECK_AUDIO[week][index]) continue;
        await page.evaluate(() => { window.played = []; });
        await listen.click();
        await checks.nth(index).getByRole('button', { name: /^Slow/ }).click();
        const address = `/api/week/grammar/say-it-audio?week=${week}&id=W${week}-S${index + 1}`;
        expect((await page.evaluate(() => window.played)).map((item) => item.src)).toEqual([address, address]);
      }

      // A clip that cannot load says so, and everything else still works.
      await page.evaluate(() => { window.audioFails = true; });
      await lines.first().getByRole('button', { name: /^Listen/ }).click();
      await expect(lines.first().getByRole('status')).toHaveText('This audio could not play. Please try again later.');
      if (process.env.SAY_IT_SHOTS) await lines.first().screenshot({ path: `${process.env.SAY_IT_SHOTS}/week-${week}-audio-failed.png` });
      await page.evaluate(() => { window.audioFails = false; });
      await lines.first().getByRole('button', { name: /^Listen/ }).click();
      await expect(lines.first().getByRole('status')).toHaveCount(0);
      if (process.env.SAY_IT_SHOTS) await panel.screenshot({ path: `${process.env.SAY_IT_SHOTS}/week-${week}.png`, style: 'header, [aria-label="Grammar navigation"] { visibility: hidden !important; }' });

      const check = checks.last();
      // Marking needs an open week. Each page load works the week out again, so
      // open it for this local test account just before the answer is sent.
      const opened = await admin.from('profiles').update({ current_week: week }).eq('id', user.id);
      expect(opened.error).toBeNull();
      await check.getByRole('radio').first().check({ force: true });
      await check.getByRole('button', { name: 'Check' }).click();
      await expect(check.getByRole('status')).toBeVisible();
      if (process.env.SAY_IT_SHOTS) await check.screenshot({ path: `${process.env.SAY_IT_SHOTS}/week-${week}-checked.png` });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  } finally {
    await removeReadingLearner(admin, user);
  }
});
