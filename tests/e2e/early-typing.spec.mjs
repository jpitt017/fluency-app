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
 * A typed box is either still closed, or it keeps every word.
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

/** The learner taps a box and types, if it is open. */
async function typeIfOpen(box, words) {
  if (!(await box.isVisible()) || !(await box.isEditable())) return false;
  await box.fill(words);
  return true;
}

/**
 * Open the page with its scripts held back, type, press the button, then let
 * the scripts run. Afterwards the box holds the words and nothing was sent.
 */
async function typeEarly(page, { path, step, box, button, words = WORDS }) {
  const sent = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD' && new URL(request.url()).pathname.startsWith('/api/')) sent.push(new URL(request.url()).pathname);
  });
  const release = await holdScripts(page);
  await page.goto(path, { waitUntil: 'commit' });
  await expect(page.locator('[data-practice-step-heading]').first()).toContainText(step);
  const typed = await typeIfOpen(box, words);
  if (button && await button.count()) await button.click({ force: true, timeout: 2_000 }).catch(() => {});
  release();
  if (!typed) await box.fill(words);
  await page.waitForLoadState('load');
  if (button) await expect(button).toBeEnabled();
  await expect(box).toHaveValue(words);
  return { typed, sent };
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
    const typed = await typeIfOpen(minutes, '25') && await typeIfOpen(note, WORDS);
    release();
    if (!typed) {
      await minutes.fill('25');
      await note.fill(WORDS);
    }
    await page.waitForLoadState('load');
    await add.click();
    await expect(card.getByRole('list', { name: 'This week' })).toContainText(WORDS);
    const saved = await admin.from('extra_input_log').select('minutes, note').eq('user_id', learner.id);
    expect(saved.error).toBeNull();
    expect(saved.data).toEqual([{ minutes: 25, note: WORDS }]);
  });

  test('dashboard: Add minutes pressed early does not load the page again', async ({ page }) => {
    const { card, minutes, add } = extraMinutes(page);
    const release = await holdScripts(page);
    await page.goto('/dashboard', { waitUntil: 'commit' });
    await expect(card.getByRole('heading')).toBeVisible();
    await typeIfOpen(minutes, '25');
    const loads = [];
    page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) loads.push(frame.url()); });
    await add.click({ force: true, timeout: 2_000, noWaitAfter: true }).catch(() => {});
    await page.waitForTimeout(1_000);
    expect(loads).toEqual([]);
    release();
    await expect(add).toBeEnabled();
    const saved = await admin.from('extra_input_log').select('id').eq('user_id', learner.id);
    expect(saved.data).toEqual([]);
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
    const typed = await typeIfOpen(box, WORDS);
    release();
    if (!typed) await box.fill(WORDS);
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
