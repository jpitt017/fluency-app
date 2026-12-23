import { readFileSync } from 'node:fs';
import { expect, test } from './helpers/isolated-test.mjs';
import { deriveWeekParticipleBases, participleCheckItems } from '../../lib/curriculum/participle-practice.mjs';
import { acceptedParticipleForms, participleFor } from '../../lib/curriculum/past-participles.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const weekOneCheck = participleCheckItems(1, deriveWeekParticipleBases(details.weeks[0].grammar.practice.items));

async function fits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

const card = (scope, id) => scope.locator(`article[data-participle-item="${id}"]`);
const check = (scope) => scope.getByRole('button', { name: 'Check', exact: true });

test('375px: week 1 shows the five-item participle check, fits, and leaks no answer before checking', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/week/1');

  const verbFormsStep = page.getByRole('button', { name: /Verb forms/ });
  await expect(verbFormsStep).toBeVisible();
  await expect(page.getByRole('region', { name: 'Verb forms', exact: true })).toHaveCount(0, 'the check is hidden on earlier steps');
  await verbFormsStep.click();
  const region = page.getByRole('region', { name: 'Verb forms', exact: true });
  await expect(region).toHaveCount(1);
  await expect(region).toBeVisible();
  await expect(region.locator('article[data-participle-item]')).toHaveCount(weekOneCheck.length);

  // Before any check, a gap card shows the blank and the base cue only: the
  // participle itself must not be anywhere in the card's DOM text.
  const firstItem = weekOneCheck.find((item) => item.type === 'gap');
  const first = card(region, firstItem.id);
  await expect(first).toContainText(firstItem.prompt);
  const firstText = (await first.textContent()) ?? '';
  for (const form of acceptedParticipleForms(participleFor(firstItem.base))) {
    if (form === firstItem.base) continue;
    expect(firstText.toLowerCase()).not.toContain(form);
  }
  await expect(region).toContainText('Sign in to check and save your answers.');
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
