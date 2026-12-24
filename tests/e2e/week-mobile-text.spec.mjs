import { openInputQuestions, openInputAfter } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';

// This spec checks page layout, not offline behavior. Block the app's service
// worker so WebKit does not report cross-origin errors while opening a page.
test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

/**
 * The reading text and the listening transcript reach a phone.
 *
 * The reported bug: signed in on a phone, /week/1/reading showed
 * "Before you read" and "Words to know" and then the questions — no reading
 * text anywhere, and no control that offered it. The passage was a fixed
 * overlay opened by a floating button, and that button only rendered while the
 * question column was on screen, so a learner who arrived at the top of the
 * task had nothing to tap. Desktop was unaffected: there the passage is the
 * left column and always on the page.
 *
 * These tests pin what a learner actually gets for every authored week, on the
 * engines and widths the report names: Android Chrome and iPhone WebKit at
 * 375 px (the narrowest phone in use) and 430 px (the widest), plus a desktop
 * column. Each case opens the page through the dashboard's own hashes.
 *
 * They sign in as nobody: preparation, passage and listening support are shown
 * to a guest on the pilot weeks, so the layout can be checked without a learner
 * row. The transcript itself stays gated (the server withholds it until every
 * listening question has a saved answer); what is checked here is that the
 * button which opens the transcript area is visible, reachable and works on a
 * phone, which is what the overlay broke.
 */

const details = JSON.parse(
  readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'),
);

/** Phone widths from the report: 375 px (small) to 430 px (large). */
const PHONE_WIDTHS = [375, 430];
const PHONE_HEIGHT = 780;
const DESKTOP = { width: 1280, height: 800 };

/** iPhones and small Androids; the two phone cases run in both engines. */
const phoneProject = (name) => name !== 'desktop-chromium';

/**
 * The opening of the week's passage, from the authored text.
 *
 * Taken from the same JSON the page renders, collapsed to single spaces because
 * the rendered text is one `whitespace-pre-line` paragraph; cut at a word
 * boundary so a partial word can never make the match fail.
 */
function passageOpening(week) {
  const passage = details.reading.weeks.find((item) => item.week === week);
  if (!passage) throw new Error(`no authored reading for week ${week}`);
  return passage.text.replace(/\s+/g, ' ').trim().slice(0, 48).replace(/\s\S*$/, '');
}

const weeks = details.reading.weeks.map((week) => week.week);

/**
 * A stub recorder, so the phone layout can be driven without a microphone.
 *
 * The capture path (save, Storage, server check) is covered with the real
 * service-key fixtures in week-speaking-feedback.spec.mjs; here the question is
 * only whether the phone can reach and use the recorder at all.
 */
async function fakeMicrophone(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
    });
    window.MediaRecorder = class {
      static isTypeSupported(type) { return type.startsWith('audio/webm'); }
      constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['synthetic recording'], { type: 'audio/webm' }) });
        this.onstop?.();
      }
    };
  });
}

/**
 * A new page for each width, all left open until the test ends.
 *
 * Next prefetches the links that scroll into view, such as the footer's. Opening
 * the next width in the same page cut those requests off, and WebKit reports a
 * cut-off request as a page error ("due to access control checks"). It depended
 * only on how fast the requests finished. Nothing is cut off now, so every page
 * error left is a real one.
 */
async function openPhonePage(context, width, problems, prepare = async () => {}) {
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(error.message));
  await prepare(page);
  await page.setViewportSize({ width, height: PHONE_HEIGHT });
  return page;
}

for (const week of weeks) {
  test(`Week ${week} at 375–430 px: the reading text is on the page, not behind a missing button`, async ({ context }, testInfo) => {
    test.skip(!phoneProject(testInfo.project.name), 'Phone layout: covered by the phone projects');
    const problems = [];
    for (const width of PHONE_WIDTHS) {
      const page = await openPhonePage(context, width, problems);
      await page.goto(`/week/${week}/reading`);
      const section = page.locator('#reading-practice');
      // The hash opened the reading task and scrolled to it, as the dashboard
      // links do.
      await expect(section.locator('#reading-practice-body')).not.toHaveAttribute('hidden', '');

      // The text is one tap away: the bar's Next opens it with the questions.
      await openInputQuestions(section);
      const panel = section.getByTestId('reading-text-panel');
      await expect(panel).toBeVisible();
      await expect(panel.getByRole('heading', { name: 'Reading text' })).toBeVisible();
      await expect(panel).toContainText(passageOpening(week));

      // A real box inside the phone's width, not a zero-height or clipped one.
      const box = await panel.boundingBox();
      expect(box, `week ${week} at ${width} px has a laid-out passage`).not.toBeNull();
      expect(box.width).toBeGreaterThan(width * 0.6);
      expect(box.height).toBeGreaterThan(80);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      expect(await panel.evaluate((el) => getComputedStyle(el).position)).toBe('static');

      // There is no overlay button to find, and the old one is gone for good.
      await expect(page.getByTestId('show-reading-text')).toHaveCount(0);

      // Scrolling reaches it and nothing fixed sits over the passage.
      await panel.scrollIntoViewIfNeeded();
      const reach = await panel.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        // The bar with Back and Next is below this point, never over the text above it.
        const bar = document.querySelector('[data-task-bar]').getBoundingClientRect();
        const y = Math.min(rect.bottom, bar.top) - 24;
        const hit = document.elementFromPoint(rect.x + rect.width / 2, y);
        return { onScreen: rect.bottom > 0 && rect.top < window.innerHeight, covered: !el.contains(hit) };
      });
      expect(reach.onScreen, `week ${week} at ${width} px reaches the passage`).toBe(true);
      expect(reach.covered, `week ${week} at ${width} px has nothing over the passage`).toBe(false);

      // The questions follow the passage, one at a time.
      const questions = section.locator('#reading-questions');
      await questions.scrollIntoViewIfNeeded();
      await expect(questions.getByRole('heading', { name: 'Question 1 of 10' })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });

  test(`Week ${week} at 375–430 px: the transcript button is visible and opens the transcript area`, async ({ context }, testInfo) => {
    test.skip(!phoneProject(testInfo.project.name), 'Phone layout: covered by the phone projects');
    const problems = [];
    for (const width of PHONE_WIDTHS) {
      const page = await openPhonePage(context, width, problems);
      await page.goto(`/week/${week}/listening`);
      const section = page.locator('#listening-practice');
      await expect(section.locator('#listening-practice-body')).not.toHaveAttribute('hidden', '');

      await openInputAfter(section);
      // The transcript area is labelled, and the button that opens it is a real
      // button: visible, in the phone's width, and not under the fixed replay
      // bar that sits at the bottom of the screen.
      await expect(section.getByRole('heading', { name: 'Transcript', exact: true })).toBeVisible();
      const transcriptButton = section.getByText('Go further (3–4 min)', { exact: true });
      await expect(transcriptButton).toBeVisible();
      await transcriptButton.scrollIntoViewIfNeeded();
      const buttonBox = await transcriptButton.boundingBox();
      expect(buttonBox.height).toBeGreaterThan(16);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(width + 1);
      const buttonCovered = await transcriptButton.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !el.contains(hit);
      });
      expect(buttonCovered, `week ${week} at ${width} px: nothing covers the transcript button`).toBe(false);

      // One tap opens it, and what it reveals is readable on the phone.
      const transcriptArea = section.locator('details').first();
      await expect(transcriptArea).not.toHaveAttribute('open', '');
      await transcriptButton.click();
      await expect(transcriptArea).toHaveAttribute('open', '');
      const revealed = transcriptArea.locator('div').first();
      await expect(revealed).toBeVisible();
      const revealedBox = await revealed.boundingBox();
      expect(revealedBox.height).toBeGreaterThan(16);
      expect(revealedBox.width).toBeGreaterThan(width * 0.5);
      expect(await revealed.innerText()).toMatch(/transcript/i);
    }
    expect(problems).toEqual([]);
  });

  test(`Week ${week} at 375–430 px: the Part 2 and Part 3 record controls are on the phone`, async ({ context }, testInfo) => {
    test.skip(!phoneProject(testInfo.project.name), 'Phone layout: covered by the phone projects');
    for (const width of PHONE_WIDTHS) {
      const page = await openPhonePage(context, width, [], async (next) => {
        await fakeMicrophone(next);
        // Each width is an independent phone layout pass; the first pass advances
        // the step flow and persists its seen-step history, so clear that history
        // before the page loads rather than letting the 430 px pass start at Part 3.
        await next.addInitScript((storageKey) => {
          try { window.localStorage.removeItem(storageKey); } catch { /* storage unavailable */ }
        }, `fluency:steps:week-${week}-speaking`);
      });
      await page.goto(`/week/${week}/speaking`);
      const section = page.locator('#speaking-practice');

      // Task 27: the phone shows one step at a time, so the record control is
      // reached with the step's own Next button rather than by scrolling.
      const flow = section.locator('[data-step-flow^="week-"][data-step-flow$="-speaking"]');
      await expect(flow).toBeVisible();
      const openKey = () => flow.locator('[data-step-open="true"]').first().getAttribute('data-step-key');
      await expect.poll(openKey).toBe('plan');

      // Part 2: the labelled recorder is in the flow on a phone, whatever step
      // holds it, and it fits the phone's width.
      for (let step = 0; step < 10 && (await openKey()) !== 'try1'; step += 1) {
        await flow.getByRole('button', { name: /^Next: / }).click();
      }
      await expect.poll(openKey).toBe('try1');
      const try1 = flow.locator('[data-step-key="try1"]');
      const part2 = try1.getByRole('heading', { name: '2. Record · 60–90 seconds' });
      await expect(part2).toBeVisible();
      // A signed-out visitor cannot record, but the control is laid out on the
      // phone and named; the recording itself is covered by the signed-in spec.
      await expect(try1.getByRole('button', { name: 'Record try 1', exact: true })).toBeVisible();

      // Part 3 (discuss and decide) has its own recorder, one step further on.
      for (let step = 0; step < 10 && (await openKey()) !== 'part3'; step += 1) {
        await flow.getByRole('button', { name: /^Next: / }).click();
      }
      await expect.poll(openKey).toBe('part3');
      const part3 = flow.locator('[data-step-key="part3"] section[aria-label="Part 3 discuss and decide"]');
      await expect(part3).toBeVisible();
      const part3Record = part3.getByRole('button', { name: 'Record your first answer', exact: true });
      await expect(part3Record).toBeVisible();
      await part3Record.scrollIntoViewIfNeeded();
      const part3Box = await part3Record.boundingBox();
      expect(part3Box.height).toBeGreaterThanOrEqual(40);
      expect(part3Box.x + part3Box.width).toBeLessThanOrEqual(width + 1);
      // One tap reaches the recorder, and the stop control replaces it in the
      // same place. Saving and stopping a recording are covered by the
      // signed-in speaking flow spec.
      await part3Record.click();
      await expect(part3.getByRole('button', { name: 'Stop recording', exact: true })).toBeVisible();
    }
  });

  test(`Week ${week} on a desktop: the passage is the left column and the transcript button is visible`, async ({ page }, testInfo) => {
    test.skip(phoneProject(testInfo.project.name), 'Desktop layout: covered by the desktop project');
    await page.setViewportSize(DESKTOP);
    await page.goto(`/week/${week}/reading`);
    const reading = page.locator('#reading-practice');
    await openInputQuestions(reading);
    const panel = reading.getByTestId('reading-text-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText(passageOpening(week));
    const panelBox = await panel.boundingBox();
    const questionsBox = await reading.getByTestId('reading-question-column').boundingBox();
    expect(panelBox.x).toBeLessThan(questionsBox.x);
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual(questionsBox.x + 1);

    await page.goto(`/week/${week}/listening`);
    const listening = page.locator('#listening-practice');
    await openInputAfter(listening);
    await expect(listening.getByRole('heading', { name: 'Transcript', exact: true })).toBeVisible();
    await expect(listening.getByText('Go further (3–4 min)', { exact: true })).toBeVisible();
  });
}
