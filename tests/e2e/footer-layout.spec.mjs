import { test, expect } from './helpers/isolated-test.mjs';

test.use({ serviceWorkers: 'block' });

for (const [width, height] of [[375, 812], [1280, 600]]) {
  test(`footer links and report launcher remain clickable at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const path of ['/week/1/speaking', '/week/1/writing', '/labs', '/labs/writing?week=1', '/labs/speaking?week=1', '/review', '/teacher', '/privacy', '/terms']) {
      for (const [name, destination] of [['Privacy', '/privacy'], ['Terms', '/terms']]) {
        await page.goto(path);
        const reporter = page.getByRole('button', { name: 'Problem? Tell us' });
        await expect(reporter).toBeVisible();
        const launcherSize = await reporter.boundingBox();
        expect(launcherSize.height).toBeGreaterThanOrEqual(44);
        await reporter.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
        const footer = page.locator('footer');
        await footer.scrollIntoViewIfNeeded();
        for (const label of ['Practice', 'Review', 'Privacy', 'Terms']) {
          const box = await footer.getByRole('link', { name: label, exact: true }).boundingBox();
          expect(box.height, `${label} tap target height on ${path}`).toBeGreaterThanOrEqual(44);
          expect(box.width, `${label} tap target width on ${path}`).toBeGreaterThanOrEqual(44);
        }
        // An ordinary click (not forced) fails if any overlay intercepts it.
        await footer.getByRole('link', { name, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`${destination}$`));
      }
    }
  });
}

test('speaking route wraps, the idle waveform is hidden, and the conversation is usable in a short desktop window', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/labs/speaking?week=1');
  const route = page.getByRole('list', { name: 'Speaking plan' });
  // Task 49 (1.16): one starter per plan point, so each line is short. The
  // check is that a plan line wraps rather than truncating: pin the item to
  // the narrowest width it allows and require it to wrap there.
  const phrase = route.getByText("When I moved / started…, I'd never… before.");
  await expect(phrase).toBeVisible();
  await phrase.evaluate((el) => { el.style.maxWidth = '9rem'; });
  const layout = await phrase.evaluate((el) => ({
    overflow: el.scrollWidth > el.clientWidth,
    textOverflow: getComputedStyle(el).textOverflow,
    whiteSpace: getComputedStyle(el).whiteSpace,
    height: el.getBoundingClientRect().height,
    lineHeight: parseFloat(getComputedStyle(el).lineHeight),
  }));
  expect(layout.overflow).toBe(false);
  expect(layout.textOverflow).not.toBe('ellipsis');
  expect(layout.whiteSpace).toBe('normal');
  expect(layout.height).toBeGreaterThan(layout.lineHeight);
  await expect(page.locator('#speaking canvas[aria-label="Live audio waveform"]')).toBeHidden();
  await expect(page.locator('#speaking').getByRole('button', { name: 'Start recording' })).toBeVisible();
  await page.goto('/labs/pronunciation?week=1');
  await expect(page.getByText("This week's pronunciation focus: Word stress", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/labs/discuss?week=1');
  const conversation = page.getByLabel('Conversation', { exact: true });
  await expect(conversation).toBeVisible();
  expect((await conversation.boundingBox()).height).toBeGreaterThanOrEqual(240);
});
