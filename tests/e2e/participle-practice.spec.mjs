import { expect, test } from './helpers/isolated-test.mjs';
import { acceptedParticipleForms, participleFor } from '../../lib/curriculum/past-participles.mjs';

async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

const card = (scope, id) => scope.locator(`article[data-participle-item="${id}"]`);
const check = (scope) => scope.getByRole('button', { name: 'Check', exact: true });

test('375px: Verb forms is in Practice, not in the week, fits, and leaks no answer before checking', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/week/1/grammar');
  await page.getByRole('button', { name: 'All steps', exact: true }).click();
  await expect(page.getByRole('button', { name: /^2\. Learn it/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Verb forms/ })).toHaveCount(0);

  await page.goto('/labs');
  await page.locator('[data-practice-card="verb-forms"]').click();
  const section = page.locator('section#verb-forms');
  await section.getByRole('button', { name: 'Start verb practice', exact: true }).click();
  const cards = section.locator('article[data-participle-item]');
  await expect(cards).toHaveCount(10);

  // Before any check, a gap card shows the blank and the base cue only: the
  // participle itself must not be anywhere in the card's DOM text.
  const gaps = await cards.evaluateAll((nodes) => nodes
    .filter((node) => node.querySelector('input:not([type="radio"])') && /___/.test(node.textContent))
    .map((node) => ({ id: node.dataset.participleItem, text: node.textContent.toLowerCase() })));
  expect(gaps.length).toBeGreaterThan(0);
  for (const { id, text } of gaps) {
    const base = /^pp-(.+)-g-\d+$/.exec(id)[1];
    for (const form of acceptedParticipleForms(participleFor(base))) {
      if (form !== base) expect(text, id).not.toMatch(new RegExp(`\\b${form}\\b`));
    }
  }
  await fits(page);
});

test('375px: labs verb forms — gap gets a hint-only first try, choose is final at once, fix it accepts the corrected sentence', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/labs#verb-forms');

  const section = page.locator('section#verb-forms');
  await expect(section).toBeVisible();
  await section.getByRole('radio', { name: 'go – went – gone', exact: true }).click();
  await section.getByRole('button', { name: 'Start verb practice', exact: true }).click();

  // Gap fill (be): a wrong first try is a retry with the group hint only.
  const gap = card(section, 'pp-be-g-0');
  await expect(gap).toBeVisible();
  await expect(gap).toContainText('Have you ever ___ (be) to London?');
  await gap.getByLabel('Your answer', { exact: true }).fill('was');
  await check(gap).click();
  await expect(gap).toContainText('Not quite. Try again.');
  await expect(gap).toContainText('Hint: this verb changes like go – went – gone. The participle often ends in -n.');
  expect((await gap.textContent()) ?? '').not.toMatch(/\bbeen\b/i);
  // Second try: correct, marked with help, and the three forms appear.
  await gap.getByLabel('Your answer', { exact: true }).fill('been');
  await check(gap).click();
  await expect(gap).toContainText('Correct with help');
  await expect(gap).toContainText('be → was / were → been');

  // Choose (do): final on the first check, even when wrong.
  const choose = card(section, 'pp-do-c-1');
  await expect(choose).toBeVisible();
  await choose.getByRole('radio', { name: 'did', exact: true }).click();
  await check(choose).click();
  await expect(choose).toContainText('Did is the past simple. After have, use the participle: done.');
  await expect(choose).toContainText('Have you done your homework?');
  expect((await choose.textContent()) ?? '').not.toContain('Try again');
  await expect(choose.getByRole('radio', { name: 'done', exact: true })).toBeDisabled();

  // Fix it (go): the planted "went" is replaced by the corrected sentence.
  const fix = card(section, 'pp-go-f-2');
  await expect(fix).toBeVisible();
  await expect(fix).toContainText("He's went to the shops.");
  await fix.getByLabel('Your answer', { exact: true }).fill("He's gone to the shops. He'll be back soon.");
  await check(fix).click();
  await expect(fix).toContainText('Correct');

  await expect(section).toContainText('3 of 10 done');
  await fits(page);
});
