import { openWeekTask, nextStepButton, openLastItem } from './helpers/week-tasks.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import { canUseReadingGateFixture, createReadingLearner, removeReadingLearner } from './helpers/reading-gate.mjs';

// Capture real scroll requests while allowing the browser to scroll normally.
for (const [motion, behavior] of [['no-preference', 'smooth'], ['reduce', 'instant']]) {
  test(`phone keyboard: grammar navigation uses ${behavior} scrolling and focuses the step heading`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: motion });
    await page.addInitScript(() => {
      window.practiceScrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (this.id === 'grammar-practice' || this.id === 'vocabulary-practice') {
          window.practiceScrolls.push({ id: this.id, behavior: options?.behavior, block: options?.block });
        }
        return original.call(this, options);
      };
    });
    await page.goto('/week/1/grammar');
    expect(await page.evaluate(() => window.practiceScrolls)).toEqual([]);
    const grammar = page.getByTestId('grammar-practice');
    // Scroll assertions measure the task panel (the element the app scrolls
    // into view), not the GrammarPractice component inside it.
    const panel = page.locator('#grammar-practice');

    async function activate(button) {
      await button.focus();
      await page.keyboard.press('Enter');
    }
    async function atTop(section) {
      await expect.poll(async () => {
        const [box, header] = await Promise.all([section.boundingBox(), page.locator('header').first().boundingBox()]);
        if (!box || !header) return false;
        const headerBottom = header.y + header.height;
        return box.y >= headerBottom - 2 && box.y < headerBottom + 80;
      }, { timeout: 8000 }).toBe(true);
    }
    async function lastScroll(id) {
      const calls = await page.evaluate(() => window.practiceScrolls);
      return calls.filter((call) => call.id === id).at(-1);
    }

    // See it has three questions; its last one leads to the next step.
    await openLastItem(grammar);
    await activate(nextStepButton(grammar));
    const continueAnyway = grammar.getByRole('button', { name: 'Continue anyway', exact: true });
    if (await continueAnyway.isVisible().catch(() => false)) await activate(continueAnyway);
    await expect(grammar.getByRole('heading', { name: 'Step 2 of 6 · Learn it' })).toBeFocused();
    await atTop(panel);
    expect(await lastScroll('grammar-practice')).toEqual({ id: 'grammar-practice', behavior, block: 'start' });
    // The step list comes next in the tab order, then the item chips.
    await page.keyboard.press('Tab');
    await expect(grammar.getByRole('button', { name: /^(?:All steps|1\. See it.*)$/ })).toBeFocused();
    await activate(grammar.getByRole('button', { name: 'Back to See it', exact: true }));
    await expect(grammar.getByRole('heading', { name: 'Step 1 of 6 · See it' })).toBeFocused();
    await atTop(panel);
    expect(await lastScroll('grammar-practice')).toEqual({ id: 'grammar-practice', behavior, block: 'start' });
  });

  test(`phone keyboard: vocabulary navigation uses ${behavior} scrolling`, async ({ page }) => {
    test.skip(!canUseReadingGateFixture, 'Needs a service-key test learner to open vocabulary');
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: motion });
    await page.addInitScript(() => {
      window.practiceScrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (options) {
        if (this.id === 'vocabulary-practice') {
          window.practiceScrolls.push({ id: this.id, behavior: options?.behavior, block: options?.block });
        }
        return original.call(this, options);
      };
    });
    const { admin, user } = await createReadingLearner(page, `practice-navigation-${motion}`);
    try {
      await page.goto('/week/1');
      expect(await page.evaluate(() => window.practiceScrolls)).toEqual([]);
      // Open vocabulary by its row toggle: the accordion must not scroll the
      // page on its own, so the first recorded scroll stays the learner's.
      await openWeekTask(page, 'vocabulary-practice');
      const vocabulary = page.getByRole('region', { name: 'Vocabulary practice', exact: true });

      async function activate(button) {
        await button.focus();
        await page.keyboard.press('Enter');
      }
      async function atTop() {
        await expect.poll(async () => {
          const [box, header] = await Promise.all([vocabulary.boundingBox(), page.locator('header').first().boundingBox()]);
          if (!box || !header) return false;
          const headerBottom = header.y + header.height;
          return box.y >= headerBottom - 2 && box.y < headerBottom + 80;
        }, { timeout: 8000 }).toBe(true);
      }
      async function lastScroll() {
        const calls = await page.evaluate(() => window.practiceScrolls);
        return calls.filter((call) => call.id === 'vocabulary-practice').at(-1);
      }

      await activate(vocabulary.getByRole('button', { name: 'Next words' }));
      await expect(vocabulary.getByText('Page 2 of', { exact: false })).toBeVisible();
      await expect(vocabulary.getByRole('heading', { name: 'Step 1 of 7 · Words' })).toBeFocused();
      await atTop();
      expect(await lastScroll()).toEqual({ id: 'vocabulary-practice', behavior, block: 'start' });
      await page.keyboard.press('Tab');
      // The step list comes next in the tab order; Next stays in the bar.
      await expect(vocabulary.getByRole('button', { name: 'All steps', exact: true })).toBeFocused();

      while (await vocabulary.getByRole('button', { name: 'Next words' }).isVisible()) {
        await activate(vocabulary.getByRole('button', { name: 'Next words' }));
      }
      await activate(nextStepButton(vocabulary));
      await expect(vocabulary.getByRole('heading', { name: 'Step 2 of 7 · Match' })).toBeFocused();
      await atTop();
      expect(await lastScroll()).toEqual({ id: 'vocabulary-practice', behavior, block: 'start' });
      await activate(vocabulary.getByRole('button', { name: 'Back to Words', exact: true }));
      await expect(vocabulary.getByRole('heading', { name: 'Step 1 of 7 · Words' })).toBeFocused();
      await atTop();
      expect(await lastScroll()).toEqual({ id: 'vocabulary-practice', behavior, block: 'start' });
    } finally {
      await removeReadingLearner(admin, user);
    }
  });
}
