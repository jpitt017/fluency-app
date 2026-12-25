import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { answerReadingAndFinish, canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';

/**
 * On a slow phone the page is on the screen before its scripts run. Words typed
 * in that moment must not be lost, and a button pressed then must do nothing.
 *
 * Each test holds the scripts back and uses the page as the server sent it.
 * The boxes here are still closed then (components/b1b2/ReadyBox.tsx). The
 * plan notes on the speaking page keep the early words instead: their tests are
 * in kept-recording.spec.mjs.
 */
const expect = baseExpect.configure({ timeout: 15_000 });
test.use({ serviceWorkers: 'block' });

const content = (file) => JSON.parse(readFileSync(new URL(`../../supabase-b1-b2/content/curriculum/${file}`, import.meta.url), 'utf8'));
const details = content('weeks-01-04-details.json');
const vocabulary = content('vocabulary-exercises-weeks-01-04-v2.json').weeks.find((entry) => entry.week === 1);
const grammarItems = details.weeks.find((week) => week.number === 1).grammar.practice.items;
const inputQuestions = (skill) => details[skill].weeks.find((entry) => entry.week === 1).questions;

const WORDS = 'my early words';

async function holdScripts(page) {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/_next/static/**/*.js*', async (route) => {
    await held;
    await route.continue().catch(() => {});
  });
  return release;
}

/** Boxes that take typed words. Choices and hidden fields are not typed. */
const TYPED_BOXES = 'main textarea, main select, main input:not([type="radio"], [type="checkbox"], [type="hidden"], [type="range"])';

/** Nothing on the page the server sent can take words yet, and the learner can see why. */
async function expectClosed(page, area) {
  await expect(area.locator('[data-closed-box]:visible').first()).toBeVisible();
  await expect(page.locator(TYPED_BOXES)).toHaveCount(0);
}

/**
 * Open the page with its scripts held back, try the box and the button, then let
 * the scripts run and type. The box keeps the words and nothing was sent early.
 */
async function typeEarly(page, { path, step, box, button, words = WORDS }) {
  const sent = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    // The page itself asks which week is current; that is not an answer.
    if (request.method() === 'POST' && pathname.startsWith('/api/') && pathname !== '/api/week/refresh') sent.push(pathname);
  });
  const release = await holdScripts(page);
  await page.goto(path, { waitUntil: 'commit' });
  await expect(page.locator('[data-practice-step-heading]').first()).toContainText(step);
  await expectClosed(page, page.locator('main'));
  if (button) {
    await expect(button).toBeDisabled();
    await button.click({ force: true });
  }
  release();
  await box.fill(words);
  await page.waitForLoadState('load');
  if (button) await expect(button).toBeEnabled();
  await expect(box).toHaveValue(words);
  return { sent };
}

test.describe('typing before the page is ready', () => {
  test.skip(!canUseReadingGateFixture, 'needs the job-local Supabase stack and its user pool');
  let admin;
  let learner;

  test.beforeEach(async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const target = assertE2ESupabaseApiTarget();
    admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
    learner = await acquireTestUser(admin, 'early-typing');
    await signInExistingLearnerForE2E(page, learner);
  });

  test.afterEach(async () => {
    if (learner) await releaseTestUser(admin, learner);
    learner = null;
  });

  async function post(page, path, data) {
    const response = await page.request.post(path, { data });
    expect(response.ok(), `${path} ${JSON.stringify(data)}: ${response.status()}`).toBe(true);
    return response.json();
  }
  const markGrammar = (page, id, answer) => post(page, '/api/week/grammar/mark', { week: 1, id, answer });
  const markWord = (page, id, answer) => post(page, '/api/week/vocabulary/mark', { week: 1, id, answer });

  /** Answer the choices before the first typed grammar box, so the page opens on that box. */
  async function reachGrammarBox(page) {
    for (const item of grammarItems.slice(0, 3)) await markGrammar(page, item.id, item.options[0]);
  }
  async function reachVocabularyBox(page) {
    for (const item of vocabulary.match.items) await markWord(page, item.id, item.meaning);
    for (const item of vocabulary.text.items) await markWord(page, item.id, item.key);
    for (const item of [...vocabulary.chooseVerb.items ?? vocabulary.chooseVerb, ...vocabulary.wordForms.items ?? vocabulary.wordForms]) {
      await markWord(page, item.id, item.options[0]);
    }
  }
  async function reachLastQuestion(page, skill) {
    for (const question of inputQuestions(skill).filter((entry) => entry.options?.length)) {
      await post(page, '/api/week/input/mark', { week: 1, skill, id: question.id, answer: question.options[0] });
    }
  }

  const grammarBox = (page) => page.getByTestId('grammar-practice').getByRole('textbox').first();
  const check = (area) => area.getByRole('button', { name: 'Check', exact: true });

  test('grammar: a typed answer', async ({ page }) => {
    await reachGrammarBox(page);
    const area = page.getByTestId('grammar-practice');
    const { sent } = await typeEarly(page, { path: '/week/1/grammar', step: 'Step 3 of 6', box: grammarBox(page), button: check(area) });
    expect(sent).toEqual([]);
  });

  test('vocabulary: type the word', async ({ page }) => {
    await reachVocabularyBox(page);
    const area = page.getByTestId('vocabulary-practice');
    const { sent } = await typeEarly(page, { path: '/week/1/vocabulary', step: 'Step 6 of 7', box: area.getByRole('textbox').first(), button: check(area) });
    expect(sent).toEqual([]);
  });

  test('vocabulary: your sentences', async ({ page }) => {
    await reachVocabularyBox(page);
    for (const item of vocabulary.typeTheWord.items) await markWord(page, item.id, item.key);
    const area = page.getByTestId('vocabulary-practice');
    const { sent } = await typeEarly(page, { path: '/week/1/vocabulary', step: 'Step 7 of 7', box: area.getByRole('textbox').first(), button: check(area) });
    expect(sent).toEqual([]);
  });

  for (const skill of ['reading', 'listening']) {
    test(`${skill}: a typed answer`, async ({ page }) => {
      await reachLastQuestion(page, skill);
      const area = page.getByTestId(`${skill}-task`);
      const { sent } = await typeEarly(page, { path: `/week/1/${skill}`, step: 'Step 2 of 3', box: area.getByRole('textbox').first(), button: check(area) });
      expect(sent).toEqual([]);
    });
  }

  test('reading: after you read', async ({ page }) => {
    await answerReadingAndFinish(page, 1);
    const area = page.getByTestId('reading-task');
    const box = area.getByRole('region', { name: 'After you read' }).getByRole('textbox');
    await typeEarly(page, { path: '/week/1/reading', step: 'Step 3 of 3', box });
    await expect(area.getByText('Saved to your account.')).toBeVisible();
    await page.reload();
    await expect(box).toHaveValue(WORDS);
  });

  const extraMinutes = (page) => {
    const card = page.getByTestId('extra-input');
    return {
      card,
      note: card.getByLabel('What was it about? (optional)'),
      minutes: card.getByRole('spinbutton', { name: 'Minutes' }),
      add: card.getByRole('button', { name: 'Add minutes' }),
    };
  };

  test('dashboard: extra minutes', async ({ page }) => {
    const { card, note, minutes, add } = extraMinutes(page);
    const release = await holdScripts(page);
    await page.goto('/dashboard', { waitUntil: 'commit' });
    await expect(card.getByRole('heading')).toBeVisible();
    await expectClosed(page, card);
    release();
    await minutes.fill('25');
    await note.fill(WORDS);
    await page.waitForLoadState('load');
    await add.click();
    await expect(card.getByRole('list', { name: 'This week' })).toContainText(WORDS);
    await page.reload();
    await expect(card.getByRole('list', { name: 'This week' }).getByRole('listitem')).toHaveCount(1);
    await expect(card.getByRole('list', { name: 'This week' })).toContainText(`Listening or watching · 25 min${WORDS}`);
  });

  test('dashboard: Add minutes pressed early does not load the page again', async ({ page }) => {
    const { card, add } = extraMinutes(page);
    const release = await holdScripts(page);
    await page.goto('/dashboard', { waitUntil: 'commit' });
    await expect(card.getByRole('heading')).toBeVisible();
    await expect(add).toBeDisabled();
    const loads = [];
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) loads.push(frame.url()); });
    await add.click({ force: true });
    await page.waitForTimeout(1_000);
    expect(loads).toEqual([]);
    release();
    await expect(add).toBeEnabled();
    await page.reload();
    await expect(add).toBeEnabled();
    await expect(card.getByRole('list', { name: 'This week' })).toHaveCount(0);
  });

  test('Part 3: my notes', async ({ page }) => {
    // A silent microphone: starting to record is what draws the page again.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
      window.AudioContext = class {
        createAnalyser() { return { fftSize: 64, frequencyBinCount: 32, getByteFrequencyData() {} }; }
        createMediaStreamSource() { return { connect() {} }; }
        close() { return Promise.resolve(); }
      };
      window.MediaRecorder = class {
        static isTypeSupported() { return true; }
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; }
      };
    });
    const area = page.locator('section#discuss');
    const box = area.getByLabel('Part 3 notes');
    const release = await holdScripts(page);
    await page.goto('/labs/discuss?week=1', { waitUntil: 'commit' });
    await area.getByText('My notes ▾').click();
    await expectClosed(page, area);
    release();
    await box.fill(WORDS);
    await page.waitForLoadState('load');
    await area.getByRole('button', { name: 'Record your first answer', exact: true }).click();
    await expect(area.getByRole('button', { name: 'Stop recording', exact: true })).toBeVisible();
    await expect(box).toHaveValue(WORDS);
  });

  test('newer words win over a saved first try, and an early Check does not use the second try', async ({ page }) => {
    await reachGrammarBox(page);
    const first = grammarItems[3];
    expect((await markGrammar(page, first.id, 'old answer')).retry).toBe(true);
    const area = page.getByTestId('grammar-practice');
    const { sent } = await typeEarly(page, { path: '/week/1/grammar', step: 'Step 3 of 6', box: grammarBox(page), button: check(area) });
    expect(sent).toEqual([]);
    const [request] = await Promise.all([page.waitForRequest('**/api/week/grammar/mark'), check(area).click()]);
    expect(request.postDataJSON().answer).toBe(WORDS);
  });

  test('vocabulary: an early Check on saved gaps does not use the second try', async ({ page }) => {
    for (const item of vocabulary.match.items) await markWord(page, item.id, item.meaning);
    // Every gap gets a wrong first try: each word is right for another gap.
    const { items } = vocabulary.text;
    for (const [index, item] of items.entries()) {
      expect((await markWord(page, item.id, items[(index + 1) % items.length].key)).retry).toBe(true);
    }
    const area = page.getByTestId('vocabulary-practice');
    const sent = [];
    page.on('request', (request) => { if (request.url().includes('/api/week/vocabulary/mark')) sent.push(request.postDataJSON()); });
    const release = await holdScripts(page);
    await page.goto('/week/1/vocabulary', { waitUntil: 'commit' });
    await expect(page.locator('[data-practice-step-heading]').first()).toContainText('Step 3 of 7');
    const button = area.getByRole('button', { name: 'Check', exact: true }).first();
    await expect(button).toBeDisabled();
    await button.click({ force: true });
    release();
    await expect(button).toBeEnabled();
    expect(sent).toEqual([]);
  });

  test('all 32 weeks: no typed box is open in the page the server sends', async ({ page }) => {
    // Only staff can open the weeks that are still drafts.
    const { error } = await admin.from('profiles').update({ role: 'teacher' }).eq('id', learner.id);
    expect(error).toBeNull();
    const tasks = ['grammar', 'vocabulary', 'reading', 'listening'];
    const paths = Array.from({ length: 32 }, (_, index) => index + 1)
      .flatMap((week) => [...tasks.map((task) => `/week/${week}/${task}`), `/labs/discuss?week=${week}`]);
    const closedOn = [];
    const open = [];
    await page.goto('/dashboard');
    for (let start = 0; start < paths.length; start += 8) {
      await Promise.all(paths.slice(start, start + 8).map(async (path) => {
        const response = await page.request.get(path);
        expect(response.status(), path).toBe(200);
        const html = await response.text();
        const found = await page.evaluate(([text, selector]) => {
          const sent = new DOMParser().parseFromString(text, 'text/html');
          return { open: sent.querySelectorAll(selector).length, closed: sent.querySelectorAll('[data-closed-box]').length };
        }, [html, TYPED_BOXES]);
        if (found.open) open.push(path);
        if (found.closed) closedOn.push(path);
      }));
    }
    expect(open).toEqual([]);
    // Weeks 5-32 use the same boxes; most are still drafts without written tasks.
    for (const week of [1, 2, 3, 4]) for (const task of tasks) expect(closedOn).toContain(`/week/${week}/${task}`);
    console.log('CLOSED', closedOn.sort().join(' '));
  });

  // The browser itself can put unsaved words back into a box when a page is
  // opened again. They are old, and may be from before "Delete my data".
  test('words the browser kept from an earlier visit do not come back', async ({ page }) => {
    await reachGrammarBox(page);
    await answerReadingAndFinish(page, 1);
    const old = 'deleted old words';
    const places = [
      ['/week/1/grammar', () => page.locator('[data-testid="grammar-practice"] input[type="text"], [data-testid="grammar-practice"] input:not([type]), [data-testid="grammar-practice"] textarea')],
      ['/dashboard', () => page.locator('[data-testid="extra-input"] input[type="text"]')],
      ['/labs/discuss?week=1', () => page.locator('[aria-label="Part 3 notes"]')],
    ];
    for (const [path, boxes] of places) {
      await page.unroute('**/_next/static/**/*.js*');
      await page.goto(path);
      await expect(boxes().first()).toBeAttached();
      await page.waitForLoadState('networkidle');
      // Type into every box, open or in a closed step, as a learner could over a visit.
      await boxes().evaluateAll((elements, words) => elements.forEach((element) => {
        const proto = element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, words);
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }), old);
      const release = await holdScripts(page);
      await page.reload({ waitUntil: 'commit' });
      await page.locator('main').first().waitFor();
      await page.waitForTimeout(500);
      const early = await page.locator('main input, main textarea').evaluateAll((elements) => elements.map((element) => element.value));
      release();
      await page.waitForLoadState('networkidle');
      const later = await boxes().evaluateAll((elements) => elements.map((element) => element.value));
      expect.soft({ path, early: early.filter((value) => value === old).length, later: later.filter((value) => value === old).length })
        .toEqual({ path, early: 0, later: 0 });
    }
  });
});
