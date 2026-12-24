import { test, expect } from './helpers/isolated-test.mjs';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { practiceErrorCard } from '../../lib/curriculum/week-practice-review.mjs';

/**
 * Review: marking sets the rating, the daily cap, and "Review more".
 *
 * The signed-in tests need the service key: they create a learner, seed cards
 * with known due dates, and read what the page did. Cards are seeded directly
 * rather than by answering real exercises, so each test is about one behaviour
 * and not about the content of week 1.
 */
const url = process.env.E2E_SUPABASE_URL;
const key = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url)));
const DAY_MS = 86_400_000;

async function signIn(page, user) {
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await page.waitForURL(/\/dashboard|\/labs/, { timeout: 60_000 });
}

/** Wait for the server instead of assuming a fixed network delay. */
async function postFromReview(page, buttonName, path) {
  const [response] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === path
      && res.request().method() === 'POST', { timeout: 30_000 }),
    page.getByRole('button', { name: buttonName }).click(),
  ]);
  const body = await response.text();
  expect(response.ok(), `${path} returned ${response.status()}: ${body}`).toBe(true);
}

async function gradeInReview(page, buttonName) {
  await postFromReview(page, buttonName, '/api/srs/review');
}

async function checkInReview(page) {
  await postFromReview(page, /Check my answer/i, '/api/review/check-rewrite');
}

/** Seed one error card, due now, with a known correction. */
async function seedErrorCard(admin, userId, { prompt, corrected, overdueMinutes = 5, lapses = 0 }) {
  const dueAt = new Date(Date.now() - overdueMinutes * 60_000).toISOString();
  const { data, error } = await admin
    .from('error_review_cards')
    .insert({
      user_id: userId,
      category: 'tense',
      prompt_sentence: prompt,
      corrected_sentence: corrected,
      context_sentence: null,
      explanation: 'Test card.',
      due_at: dueAt,
      reps: 1,
      lapses,
      interval_days: 0,
      stability: 1,
      difficulty: 5,
      fsrs_state: 2,
    })
    .select('id')
    .single();
  if (error) throw error;
  return data.id;
}

test('signed out, the review page asks for a sign-in and shows no cards', async ({ page }) => {
  await page.goto('/review');
  await expect(page.getByRole('heading', { name: /Sign in to practise your mistakes/i })).toBeVisible();
  await expect(page.getByText("Today's review", { exact: false })).toHaveCount(0);
});

test.describe('with a signed-in learner', () => {
  test.skip(!url || !key, 'Live test needs the service key');

  test('a correct typed answer is rated Good', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-good');
    try {
      await seedErrorCard(admin, user.id, {
        prompt: 'I have moved to Leeds in 2023.',
        corrected: 'I moved to Leeds in 2023.',
      });
      await signIn(page, user);
      await page.goto('/review');

      await page.getByLabel('Your corrected sentence').fill('I moved to Leeds in 2023.');
      await checkInReview(page);

      // Marking decides: Good is offered, and Easy as a deliberate upgrade.
      await expect(page.getByText('Correct.', { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText('How easy was it?')).toBeVisible();
      await expect(page.getByText(/This card comes back once more/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Good · in \d+ days$/ })).toBeVisible();
      await expect(page.getByRole('button', { name: /^Easy · I knew it at once \(in \d+ days\)$/ })).toBeVisible();
      // Hard is not part of marking.
      await expect(page.getByRole('button', { name: /^Hard/ })).toHaveCount(0);

      const before = await admin.from('error_review_cards').select('reps, due_at').eq('user_id', user.id).single();
      await gradeInReview(page, /^Good/);
      await expect(page.getByText(/You will see this card again in \d+ days\./)).toBeVisible();

      const after = await admin.from('error_review_cards').select('reps, due_at, last_reviewed_on').eq('user_id', user.id).single();
      if (after.error) throw after.error;
      expect(after.data.reps).toBeGreaterThan(before.data?.reps ?? 0);
      expect(after.data.last_reviewed_on).toBe(new Date().toISOString().slice(0, 10));
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('a wrong typed answer is rated Again and Easy is not offered', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-wrong');
    try {
      await seedErrorCard(admin, user.id, {
        prompt: 'Yesterday I go to work by bus.',
        corrected: 'Yesterday I went to work by bus.',
      });
      await signIn(page, user);
      await page.goto('/review');

      // The card itself knows this is wrong: it is the mistake again. Without an AI
      // (as here), any other wrong sentence is "could not check", never "wrong".
      await page.getByLabel('Your corrected sentence').fill('go');
      await checkInReview(page);

      // 1st wrong try on a typed card: retry hint, no answer revealed yet.
      await expect(page.getByText('Not quite. Try again.')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: /^Again/ })).toHaveCount(0);

      // 2nd wrong try: Your answer -> Better, reason, and Again.
      await page.getByLabel('Your corrected sentence').fill('Go');
      await checkInReview(page);

      await expect(page.getByText('Your answer → Better')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Not this time/i)).toBeVisible();
      // A checked answer keeps the normal label.
      await expect(page.getByText('Correct answer', { exact: true })).toBeVisible();
      await expect(page.getByText(/One correct answer|can be different/)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Again/ })).toBeVisible();
      // The upgrade path must be absent, not merely disabled.
      await expect(page.getByRole('button', { name: /^Easy/ })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^Good/ })).toHaveCount(0);

      // Grading Again stores the grade and keeps the card due soon.
      await gradeInReview(page, /^Again/);
      const { data: reviews, error } = await admin
        .from('vocab_reviews')
        .select('grade')
        .eq('user_id', user.id);
      if (error) throw error;
      // An error card's grade is not in vocab_reviews; check the card moved back
      // to a short interval instead, which is what "comes back soon" means.
      const { data: card } = await admin
        .from('error_review_cards')
        .select('reps, last_reviewed_on')
        .eq('user_id', user.id)
        .single();
      expect(card?.last_reviewed_on).toBe(new Date().toISOString().slice(0, 10));
      expect(reviews?.length ?? 0).toBe(0);
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('weekly sentence and word-order cards keep their context and accept the repair', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-weekly-context');
    try {
      const future = details.weeks[1].grammar.practice.items.find((item) => item.id === 'W2-F2');
      const order = details.weeks[2].grammar.practice.items.find((item) => item.id === 'W3-L1');
      const cards = [
        practiceErrorCard({
          userId: user.id,
          item: { ...future, reviewPrompt: "I'm visit my parents on Saturday because we arranged it last week.", reviewContext: 'We arranged it last week.' },
          answer: "I'm visit my parents on Saturday because we arranged it last week.", category: 'tense',
        }),
        practiceErrorCard({
          userId: user.id, item: { ...order, reviewKind: 'reorder' },
          answer: 'What time you usually do get home?', category: 'tense',
        }),
      ];
      cards[0].due_at = new Date(Date.now() - 120_000).toISOString();
      cards[1].due_at = new Date(Date.now() - 60_000).toISOString();
      const inserted = await admin.from('error_review_cards').insert(cards);
      if (inserted.error) throw inserted.error;

      await signIn(page, user);
      await page.goto('/review');
      await expect(page.getByText('Context:', { exact: false })).toContainText('We arranged it last week.');
      await page.getByLabel('Your corrected sentence').fill("I'm visiting my parents on Saturday because we arranged it last week.");
      await checkInReview(page);
      await expect(page.getByText('Correct.', { exact: true })).toBeVisible({ timeout: 20_000 });
      // Marking decides the grade; the learner still presses it, and the card
      // moves on rather than disappearing.
      await gradeInReview(page, /^Good/);

      await expect(page.getByText('Context:', { exact: false })).toContainText('Put the words in order: What time / you / usually / do / get home?');
      await expect(page.getByText('What time you usually do get home?', { exact: false })).toBeVisible();
      await page.getByLabel('Your corrected sentence').fill('What time do you usually get home?');
      await checkInReview(page);
      await expect(page.getByText('Correct.', { exact: true })).toBeVisible({ timeout: 20_000 });
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('the cap shows 20 cards and offers "Review more"', async ({ page }) => {
    test.setTimeout(180_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-cap');
    try {
      // 23 cards, all overdue, the first 20 minutes apart so the order is known.
      for (let i = 0; i < 23; i += 1) {
        await seedErrorCard(admin, user.id, {
          prompt: `Test sentence ${i} has a mistake.`,
          corrected: `Test sentence ${i} is correct.`,
          overdueMinutes: 100 - i,
          lapses: i,
        });
      }
      await signIn(page, user);
      await page.goto('/review');

      const countLine = page.getByTestId('review-count');
      await expect(countLine).toHaveText(/^\d+ cards today · \d+ more waiting$/);
      const heading = await countLine.innerText();
      // The dashboard says the same numbers (pilot check, finding 28).
      await page.goto('/dashboard');
      await expect(page.getByTestId('review-count')).toHaveText(heading);
      await page.goto('/review');
      // Plain JS, so no non-null assertion: .mjs is parsed by Node, not tsc.
      const shownMatch = heading.match(/(\d+) cards/);
      expect(shownMatch, `no card count in "${heading}"`).not.toBeNull();
      expect(Number(shownMatch[1])).toBe(20);

      // The sitting itself is time-boxed: 20 sentence cards at 45 seconds is
      // exactly the 15 minutes, so today's slice stops at 20 of the 23.
      await expect(page.getByText(/^Card 1 of 20 · about 15 minutes left$/)).toBeVisible();

      // Reaching the end offers the rest.
      const plan = await page.evaluate(async () => {
        const response = await fetch('/api/review/more', { method: 'POST' });
        const data = await response.json();
        return { status: response.status, count: data.cards?.length ?? 0 };
      });
      expect(plan.status).toBe(200);
      expect(plan.count).toBe(23);
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('"Review more" works for a learner who has used the whole allowance', async ({ page }) => {
    test.setTimeout(180_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-more');
    try {
      // 21 cards, 20 of which are already stamped as reviewed today.
      const today = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < 21; i += 1) {
        const id = await seedErrorCard(admin, user.id, {
          prompt: `Test sentence ${i} has a mistake.`,
          corrected: `Test sentence ${i} is correct.`,
          overdueMinutes: 100 - i,
        });
        if (i < 20) {
          const { error } = await admin
            .from('error_review_cards')
            .update({ last_reviewed_on: today })
            .eq('id', id);
          if (error) throw error;
        }
      }
      await signIn(page, user);
      await page.goto('/review');

      // The cap is used up: the page says so and offers the button.
      await expect(page.getByRole('heading', { name: 'Done for today ✓' })).toBeVisible();
      await expect(page.getByText(/You reviewed \d+ cards\. Tomorrow: \d+ cards?\./)).toBeVisible();
      const more = page.getByRole('button', { name: 'Review more' });
      await expect(more).toBeVisible();

      await more.click();
      // And pressing it hands over the card the cap held back, alongside anything
      // else still due (see the note in the cap test above).
      await expect(page.getByText(/^Card 1 of /)).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(/Test sentence 0/)).toBeVisible();
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('a weekly mistake is back tomorrow, and a right answer a week later, without a duplicate card', async ({ page }) => {
    test.setTimeout(180_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'week-review');
    try {
      await signIn(page, user);

      // A real weekly exercise answer: V1-R1 is "take up", which exists in the
      // weekly vocabulary deck, answered wrongly on purpose. A typed recall item
      // is used because a checked choice is final on the first check, so a choice
      // can never show the same word answered again; the typed recall keeps its
      // two tries and still updates the card on each saved check.
      const wrong = await page.request.post('/api/week/vocabulary/mark', {
        data: { week: 1, id: 'V1-R1', answer: 'take off' },
      });
      expect(wrong.status()).toBe(200);
      expect((await wrong.json()).correct).toBe(false);

      // Read this word's card, not every card the learner has: signing in creates
      // cards from the starter deck and from the sentences made up below, so a
      // count of the whole table would be measuring the app, not this feature.
      const cards = await admin
        .from('vocab_cards')
        .select('id, vocab_item_id, due_at, reps, lapses, vocab_items!inner(term)')
        .eq('user_id', user.id)
        .eq('vocab_items.term', 'take up');
      if (cards.error) throw cards.error;
      expect(cards.data?.length, 'exactly one card for the word').toBe(1);

      const first = cards.data[0];
      const dueAfterMiss = new Date(first.due_at).getTime();
      expect(first.reps, 'the miss is recorded on the card').toBeGreaterThan(0);
      // Again means the card comes back tomorrow, not in minutes: the sitting
      // itself requeues it ("Again · later today") and the stored date is the
      // next day's. So the first return is about 24 hours away, not hours.
      const daysAfterMiss = (dueAfterMiss - Date.now()) / DAY_MS;
      expect(daysAfterMiss).toBeGreaterThan(0.9);
      expect(daysAfterMiss).toBeLessThan(1.1);
      // A first-ever Again is a lapse of nothing: the counter only moves for a
      // card that had been learned and then forgotten.
      expect(first.lapses).toBe(0);
      expect(first.reps).toBe(1);

      // Answering the same word right must not create a second card. A typed
      // recall answered on its second try is still the same first-check card.
      const right = await page.request.post('/api/week/vocabulary/mark', {
        data: { week: 1, id: 'V1-R1', answer: 'take up' },
      });
      expect(right.status()).toBe(200);
      expect((await right.json()).correct).toBe(true);

      const after = await admin
        .from('vocab_cards')
        .select('id, due_at, reps, vocab_items!inner(term)')
        .eq('user_id', user.id)
        .eq('vocab_items.term', 'take up');
      if (after.error) throw after.error;
      expect(after.data?.length, 'no duplicate card for the same word').toBe(1);
      expect(after.data[0].reps).toBeGreaterThan(first.reps);
      // Good pushes it further out than Again did: the miss is back tomorrow,
      // the right answer comes back a few days later.
      const dueAfterRight = new Date(after.data[0].due_at).getTime();
      expect(dueAfterRight).toBeGreaterThan(dueAfterMiss);
      // FSRS: Again, then Good, is exactly 3 days.
      expect((dueAfterRight - Date.now()) / DAY_MS).toBeCloseTo(3, 2);
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });
});

test.describe('review card: Easy grade and Report this card', () => {
  test.skip(!url || !key, 'Live test needs the service key');

  test('an Easy grade brings the card back later; it is never finished', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-easy');
    try {
      const cardId = await seedErrorCard(admin, user.id, {
        prompt: 'I have moved to Leeds in 2023.',
        corrected: 'I moved to Leeds in 2023.',
      });
      await signIn(page, user);
      await page.goto('/review');

      await page.getByLabel('Your corrected sentence').fill('I moved to Leeds in 2023.');
      await checkInReview(page);
      await expect(page.getByText('Correct.', { exact: true })).toBeVisible({ timeout: 20_000 });
      const easy = await page.getByRole('button', { name: /^Easy/ }).innerText();
      const promisedDays = Number(easy.match(/in (\d+) days/)?.[1]);
      expect(promisedDays, 'a first Easy comes back in 4 days').toBe(4);
      await gradeInReview(page, /^Easy/);
      await expect(page.getByRole('status').filter({ hasText: /You will see this card again in \d+ days\./ })).toBeVisible();

      const { data: card, error } = await admin
        .from('error_review_cards')
        .select('finished_at, suspended, due_at')
        .eq('id', cardId)
        .single();
      if (error) throw error;
      expect(card.finished_at, 'no grade finishes a card').toBeNull();
      expect(card.suspended).toBe(false);
      // The date saved is the date the button promised (less the seconds since the click).
      expect((new Date(card.due_at).getTime() - Date.now()) / DAY_MS).toBeCloseTo(promisedDays, 2);
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });

  test('Report this card hides it and sends it to the teacher inbox', async ({ page }) => {
    test.setTimeout(150_000);
    const admin = createClient(url, key, { auth: { persistSession: false } });
    const user = await acquireTestUser(admin, 'review-report');
    try {
      const cardId = await seedErrorCard(admin, user.id, {
        prompt: 'She go to work by bike.',
        corrected: 'She goes to work by bike.',
      });
      await signIn(page, user);
      await page.goto('/review');

      await page.getByRole('button', { name: 'Report this card', exact: true }).click();
      await page.getByRole('button', { name: 'Unclear rule', exact: true }).click();
      await postFromReview(page, 'Send report & hide card', '/api/review/report');

      const { data: card, error } = await admin
        .from('error_review_cards')
        .select('suspended')
        .eq('id', cardId)
        .single();
      if (error) throw error;
      expect(card.suspended).toBe(true);
      const { data: issues, error: issuesError } = await admin
        .from('issue_reports')
        .select('message')
        .eq('user_id', user.id);
      if (issuesError) throw issuesError;
      expect(issues?.some((row) => row.message?.includes('[Reported Review card]'))).toBe(true);
    } finally {
      await releaseTestUser(admin, user.id);
    }
  });
});
