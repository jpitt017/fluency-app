import { expect as baseExpect, test } from './helpers/isolated-test.mjs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';
import { PART3_BUCKET } from '../../lib/b1b2/speaking-part3.mjs';
import { canUseReadingGateFixture, signInExistingLearnerForE2E } from './helpers/reading-gate.mjs';
import { openStep, openStepKey, stepInList } from './helpers/phone-steps.mjs';
import { openWeekTask } from './helpers/week-tasks.mjs';

/**
 * A finished step keeps the learner where their new feedback is.
 *
 * The page refreshes after a check, and only then does the step become done.
 * That refresh used to open the next step, so feedback inside the finished step
 * disappeared while the learner was reading it. Every test here waits for the
 * step to be done BEFORE it looks at the feedback: looking sooner passes by
 * luck. Real capture, Storage, RLS and SQL run; only the paid calls are fakes.
 */

const expect = baseExpect.configure({ timeout: 20_000 });
test.use({ serviceWorkers: 'block', viewport: { width: 375, height: 812 } });

const canUseFixture = Boolean(
  process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_SERVICE_ROLE_KEY && canUseReadingGateFixture,
);
const SPEAKING = '[data-step-flow="week-1-speaking"]';
const WRITING = '[data-step-flow="week-1-writing"]';
/** The filled main button (Record has its own blue), not the outlined quiet one. */
const MAIN = /(?:^|\s)bg-(?:primary|indigo-700)(?:\s|$)/;

async function fakeMicrophone(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
    window.AudioContext = class {
      constructor() { this.state = 'running'; }
      createAnalyser() { return { fftSize: 64, frequencyBinCount: 32, getByteFrequencyData() {} }; }
      createMediaStreamSource() { return { connect() {} }; }
      close() { this.state = 'closed'; return Promise.resolve(); }
    };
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

const AREAS = {
  grammar_and_vocabulary: { score: 4, strength: 'Clear past simple verbs.', improvement: 'Add present perfect.' },
  discourse_management: { score: 4, strength: 'A clear order.', improvement: 'Use although.' },
  pronunciation: null,
  interactive_communication: null,
};

async function fakeTalkCheck(page, admin, userId) {
  await page.route('**/api/week/speaking/check', async (route) => {
    const { takeId } = route.request().postDataJSON();
    const take = await admin.from('week_speaking_takes').select('kind').eq('id', takeId).eq('user_id', userId).single();
    if (take.error) throw take.error;
    const checkId = randomUUID();
    const reserved = await admin.rpc('reserve_week_speaking_check', { p_user_id: userId, p_take_id: takeId, p_check_id: checkId });
    if (reserved.error) throw reserved.error;
    const first = take.data.kind === 'first';
    const transcript = first ? 'I worked in a shop and then I moved to a new city.' : "Since then, I've made friends.";
    const feedback = {
      transcript,
      improvedResponse: "I worked in a shop. Since then, I've met friendly neighbours.",
      highlights: [{ substring: "Since then, I've", label: 'Present perfect', explanation: 'Connects the past change to now.' }],
      wordsToBetter: { text: "Since then, I've made good friends.", changes: [{ before: 'made friends', after: 'made good friends', reason: 'Add one detail.' }] },
      showExampleFirst: false,
      areas: AREAS,
      cuePoints: [],
      fluency: { wordCount: 22, seconds: 31, wordsPerMinute: 43, pauses: 1 },
      soundTips: [],
    };
    const finished = await admin.rpc('finish_week_speaking_check', {
      p_user_id: userId, p_check_id: checkId, p_status: 'succeeded', p_transcript: transcript, p_feedback: feedback,
    });
    if (finished.error || !finished.data) throw finished.error || new Error('Could not finish the fake check');
    await route.fulfill({ status: 200, json: { ...feedback, takeId, weekRecorded: first ? true : null } });
  });
}

/** Two invented Week 1 discussions: the decision was checked (A), and it was not (B). */
const PARTNER_TURN = { role: 'assistant', content: "That's a good point, but it can be boring." };
const discussion = (...turns) => turns.flatMap((content) => [PARTNER_TURN, { role: 'user', content }]);
const EXAMPLES = {
  A: discussion('I think we can do it online from home.', 'I think we can do it in person with a group. So, shall we go with the group?'),
  B: discussion('I think we can do it online from home. Or we can do it in person with a group.', 'OK, I agree. The group is the best.'),
};

/** Part 3 feedback as the evaluate route builds and saves it, with the advice in the score cards too. */
function part3Result(conversation) {
  const part3Feedback = buildPart3Feedback({ conversation, options: ['do it online from home', 'do it in person with a group'] });
  const area = { score: 3, strength: part3Feedback.strength, improvement: part3Feedback.nextStep };
  return {
    summary: part3Feedback.strength, nextStep: part3Feedback.nextStep, part3Feedback, partType: 'discuss_and_decide',
    improvedResponse: '', wordsToBetter: null, highlights: [], showExampleFirst: false, tips: [],
    interaction: { followUp: part3Feedback.questionsAsked > 0, disagreement: true },
    areas: { ...AREAS, discourse_management: { ...area, improvement: part3Feedback.discourseTip }, interactive_communication: area },
  };
}

/** One agreed turn, then saved feedback: the same rows the real routes write. */
async function fakeDiscussion(page, admin, userId, example = null) {
  const state = {};
  await page.route('**/api/speaking/part3/turn', async (route) => {
    const turnId = randomUUID();
    const reserved = await admin.rpc('reserve_speaking_part3_turn', { p_user_id: userId, p_week_number: 1, p_turn_id: turnId, p_extension: 'webm' });
    if (reserved.error || !reserved.data?.path) throw reserved.error || new Error('Could not reserve the turn');
    const uploaded = await admin.storage.from(PART3_BUCKET).upload(reserved.data.path, Buffer.from('synthetic'), { contentType: 'audio/webm' });
    if (uploaded.error) throw uploaded.error;
    const transcript = 'I agree. Which one do you prefer?';
    const reply = "So we've agreed: the food market. Tap “Finish and get feedback” when you're ready.";
    const finished = await admin.rpc('finish_speaking_part3_upload', { p_user_id: userId, p_turn_id: turnId, p_success: true, p_transcript: transcript, p_reply: reply });
    if (finished.error || finished.data !== true) throw finished.error || new Error('Could not finish the turn');
    state.path = reserved.data.path;
    await route.fulfill({ status: 200, json: {
      turnId, turnIndex: Number(reserved.data.turnIndex), weekNumber: 1, href: `/api/speaking/part3/recording/${turnId}`, transcript, reply, countsAsEnglish: true,
    } });
  });
  await page.route('**/api/speaking/evaluate', async (route) => {
    const { transcript } = route.request().postDataJSON();
    const feedback = example ? part3Result(EXAMPLES[example]) : {
      summary: 'You reached a clear decision.', nextStep: 'Ask your partner for a reason.', improvedResponse: transcript,
      wordsToBetter: null, highlights: [], showExampleFirst: false, tips: [], areas: AREAS,
      interaction: { followUp: true, disagreement: true }, partType: 'discuss_and_decide',
      // Saved in the older wording, with counts: the page must not show them.
      part3Feedback: {
        ...buildPart3Feedback({ conversation: [{ role: 'user', content: 'I think the food market is best.' }], options: ['a food market', 'museum'] }),
        phraseLine: "You used: I think ×1; That's a good point, but ×0 / Try next time: “It is best” → “So, shall we go with the food market?”",
      },
    };
    const inserted = await admin.from('speaking_attempts').insert({
      user_id: userId, week_number: 1, source: 'week', audio_path: state.path, mime_type: 'audio/webm', duration_seconds: 18,
      transcript, word_count: 7, fluency: 4, lexical_range: 4, grammar_accuracy: 4, coherence: 4, feedback, status: 'evaluated',
    }).select('id').single();
    if (inserted.error) throw inserted.error;
    await route.fulfill({ status: 200, json: {
      ...feedback, attemptId: inserted.data.id, discussionSaved: true, weekRecorded: true, transcript,
      feedback: feedback.summary, strengths: [], improvements: [], corrections: [], errorPatterns: [], soundTips: [], newBadges: [],
    } });
  });
}

/**
 * The page has refreshed and the flow has reacted to the finished step: the
 * step is in this browser's history, and the frame in which the flow used to
 * open the next step has passed.
 */
async function waitUntilStepFinished(page, flow, storageKey, key) {
  await expect.poll(() => page.evaluate((name) => JSON.parse(localStorage.getItem(name) ?? '[]'), storageKey)).toContain(key);
  await page.evaluate(() => new Promise((resolve) => {
    let frames = 0;
    const tick = () => { frames += 1; if (frames >= 5) resolve(true); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }));
}

/** The first line of the new feedback is on screen, below the sticky header. */
async function expectFeedbackStartOnScreen(page, line) {
  await expect(line).toBeInViewport();
  await expect.poll(async () => {
    const [box, header] = await Promise.all([line.boundingBox(), page.getByRole('banner').boundingBox()]);
    return box.y >= header.y + header.height;
  }).toBe(true);
}

async function withLearner(page, name, body) {
  test.skip(!canUseFixture, 'Isolated E2E Supabase admin credentials are unavailable.');
  test.setTimeout(180_000);
  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, name);
  try {
    await signInExistingLearnerForE2E(page, learner);
    await body(admin, learner);
  } finally { await releaseTestUser(admin, learner.id); }
}

/** Record and check try 1; its feedback is the next step, so the flow opens it. */
async function openSpeakingWithTry1Checked(page, admin, learner) {
  await fakeMicrophone(page);
  await fakeTalkCheck(page, admin, learner.id);
  await page.goto('/week/1/speaking');
  await openWeekTask(page, 'speaking-practice');
  const flow = page.locator(SPEAKING);
  await openStep(flow, 'try1');
  const try1 = flow.locator('[data-step-key="try1"]');
  await try1.getByRole('button', { name: 'Record try 1', exact: true }).click();
  await try1.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await try1.getByRole('button', { name: 'Keep and check this recording', exact: true }).click();
  await waitUntilStepFinished(page, flow, 'fluency:steps:week-1-speaking', 'try1');
  await expect.poll(() => openStepKey(flow)).toBe('feedback');
  await expect(flow.locator('[data-step-key="feedback"]').getByText('Your first recording counts for Week 1.')).toBeVisible();
  return flow;
}

test('finishing Part 3 keeps its feedback open, and Next becomes the main button', async ({ page }) => {
  await withLearner(page, 'stay-part3', async (admin, learner) => {
    await fakeDiscussion(page, admin, learner.id);
    const flow = await openSpeakingWithTry1Checked(page, admin, learner);
    await openStep(flow, 'part3');
    const part3 = flow.locator('[data-step-key="part3"]');
    const next = flow.getByRole('button', { name: 'Next: Compare with the model' });
    await expect(next).not.toHaveClass(MAIN);
    await part3.getByRole('button', { name: 'Record your first answer', exact: true }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const finish = part3.getByRole('button', { name: 'Finish and get feedback', exact: true });
    await expect(finish).toHaveClass(MAIN);
    await finish.click();
    for (const label of ['I spoke clearly', 'I reacted to my partner', "I used this week's phrases"]) {
      await part3.getByRole('group', { name: label }).getByRole('button').first().click();
    }
    await part3.getByRole('button', { name: 'See my feedback', exact: true }).click();

    await waitUntilStepFinished(page, flow, 'fluency:steps:week-1-speaking', 'part3');
    expect(await openStepKey(flow)).toBe('part3');
    await expect(part3.getByText('Discussion finished and saved.')).toBeVisible();
    await expectFeedbackStartOnScreen(page, part3.getByText('Your self-check'));
    // The main advice is on the first screen; the other ideas are in More feedback.
    const main = part3.getByRole('region', { name: 'One thing to try next time' });
    await expect(main).toContainText('Ask your partner for a reason.');
    const more = part3.getByRole('button', { name: 'More feedback' });
    if ((await more.getAttribute('aria-expanded')) !== 'true') await more.click();
    const partner = part3.getByRole('region', { name: 'Talking with your partner' });
    await expect(partner.getByText('You used: “I think”.', { exact: true })).toBeVisible();
    await expect(partner).toContainText('From your turns: You talked about the food market.');
    await expect(partner.getByText('You asked your partner a follow-up question — that kept the conversation going.')).toBeVisible();
    await expect(partner.getByText("You answered your partner's disagreement and kept the discussion friendly.")).toBeVisible();
    await expect(part3.getByRole('region', { name: 'More ideas for next time' }).getByRole('listitem')).toHaveText([
      'You said “It is best”. You can also say “So, shall we go with the food market?”',
      'Compare your option with another one and say which is better.',
    ]);
    await expect(part3.locator('#more-feedback-content')).not.toContainText(/×|→|Try next time|Tip:|Discourse tip|ecision checked|Next time,/);
    // Next is the one main button now.
    await expect(next).toHaveClass(MAIN);
    await expect(finish).not.toHaveClass(MAIN);
    await expect(await stepInList(flow, 'Part 3')).toHaveAccessibleName(/, done$/);

    // The learner moves on when they choose to. A reload opens the next unfinished step.
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect.poll(() => openStepKey(flow)).toBe('feedback');
    await flow.getByRole('button', { name: 'Next: Record try 2' }).click();
    await expect.poll(() => openStepKey(flow)).toBe('try2');
    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect.poll(() => openStepKey(flow)).toBe('model');
  });
});

test('at 390 px the first line of new Part 3 feedback is below the top bar, and stays there', async ({ page }) => {
  await withLearner(page, 'stay-part3-phone', async (admin, learner) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fakeDiscussion(page, admin, learner.id);
    const flow = await openSpeakingWithTry1Checked(page, admin, learner);
    await openStep(flow, 'part3');
    const part3 = flow.locator('[data-step-key="part3"]');
    const next = flow.getByRole('button', { name: 'Next: Compare with the model' });
    await expect(next).not.toHaveClass(MAIN);
    await part3.getByRole('button', { name: 'Record your first answer', exact: true }).click();
    await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
    const finish = part3.getByRole('button', { name: 'Finish and get feedback', exact: true });
    await expect(finish).toHaveClass(MAIN);
    await finish.click();
    for (const label of ['I spoke clearly', 'I reacted to my partner', "I used this week's phrases"]) {
      await part3.getByRole('group', { name: label }).getByRole('button').first().click();
    }
    await part3.getByRole('button', { name: 'See my feedback', exact: true }).click();

    await waitUntilStepFinished(page, flow, 'fluency:steps:week-1-speaking', 'part3');
    expect(await openStepKey(flow)).toBe('part3');
    await expect(part3.getByText('Discussion finished and saved.')).toBeVisible();
    await expectFeedbackStartOnScreen(page, part3.getByText('Your self-check'));
    // The saved recordings arrive under the feedback a moment later. They must not move it.
    await expect(flow.getByTestId('week-saved-speaking')).toBeAttached();
    await page.waitForTimeout(500);
    await expectFeedbackStartOnScreen(page, part3.getByText('Your self-check'));
  });
});

/** Only for the pictures: the fixed bars would cover some lines. */
const NO_BARS = 'header, .sticky, .fixed { visibility: hidden !important; }';

/** The words on screen for example A or B, on the first screen and in More feedback. */
async function expectExample(part3, example, shots) {
  const main = part3.getByRole('region', { name: 'One thing to try next time' });
  await expect(main).toHaveCount(1);
  await expect(main).toContainText(example === 'A'
    ? 'Ask for your partner’s opinion more often, for example “What do you think?” or “Which one would you choose?”'
    : 'Before you finish, suggest one choice and check that your partner agrees, for example “So, shall we go with …?”');
  await expect(part3.getByRole('button', { name: 'More feedback' })).toHaveAttribute('aria-expanded', 'false');
  await expect(part3.getByRole('region', { name: 'More ideas for next time' })).toBeHidden();
  if (process.env.PILOT_SHOTS) await main.locator('xpath=..').screenshot({ path: `${process.env.PILOT_SHOTS}/${shots}-first.png`, style: NO_BARS });
  await part3.getByRole('button', { name: 'More feedback' }).click();
  const partner = part3.getByRole('region', { name: 'Talking with your partner' });
  await expect(partner).toContainText('You talked about doing it online from home and doing it in person with a group.');
  await expect(partner).toContainText("You answered your partner's disagreement and kept the discussion friendly.");
  await expect(partner.getByText('You checked the decision with your partner.')).toHaveCount(example === 'A' ? 1 : 0);
  await expect(partner.getByText('You asked your partner a follow-up question — that kept the conversation going.')).toHaveCount(example === 'A' ? 1 : 0);
  await expect(part3.getByRole('region', { name: 'More ideas for next time' }).getByRole('listitem')).toHaveText([
    ...(example === 'A' ? ["You said “I think we can do it online from home”. You can also say “That's a good point, but we can do it online from home.”"] : []),
    'Say which option suits the goal best and give one short reason.',
  ]);
  await expect(part3.locator('#more-feedback-content')).not.toContainText(/→|Try next time|Tip:|Next step:\s*(?:Ask for|Before you|Next time)|check the decision/);
  if (process.env.PILOT_SHOTS) await main.locator('xpath=..').screenshot({ path: `${process.env.PILOT_SHOTS}/${shots}-more.png`, style: NO_BARS });
}

async function finishDiscussion(part3) {
  await part3.getByRole('button', { name: 'Record your first answer', exact: true }).click();
  await part3.getByRole('button', { name: 'Stop recording', exact: true }).click();
  await part3.getByRole('button', { name: 'Finish and get feedback', exact: true }).click();
  for (const label of ['I spoke clearly', 'I reacted to my partner', "I used this week's phrases"]) {
    await part3.getByRole('group', { name: label }).getByRole('button').first().click();
  }
  await part3.getByRole('button', { name: 'See my feedback', exact: true }).click();
}

for (const [example, what] of [['A', 'checked'], ['B', 'did not check']]) {
  test(`Part 3 shows one main piece of advice when the learner ${what} the decision`, async ({ page }) => {
    await withLearner(page, `part3-advice-${example.toLowerCase()}`, async (admin, learner) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await fakeDiscussion(page, admin, learner.id, example);
      const flow = await openSpeakingWithTry1Checked(page, admin, learner);
      await openStep(flow, 'part3');
      const part3 = flow.locator('[data-step-key="part3"]');
      await finishDiscussion(part3);
      await expectExample(part3, example, `20-part3-${example}`);
    });
  });
}

test('Part 3 in Practice has the same feedback layout', async ({ page }) => {
  await withLearner(page, 'part3-practice', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await fakeMicrophone(page);
    const turnId = randomUUID();
    await page.route('**/api/speaking/part3/turn', (route) => route.fulfill({ status: 200, json: {
      turnId, turnIndex: 1, weekNumber: 1, href: `/api/speaking/part3/recording/${turnId}`,
      transcript: 'So, shall we go with the group?', reply: "So we've agreed: the group. Tap “Finish and get feedback” when you're ready.", countsAsEnglish: true, turnsRemaining: 11,
    } }));
    await page.route('**/api/speaking/evaluate', (route) => route.fulfill({ status: 200, json: {
      ...part3Result(EXAMPLES.A), attemptId: randomUUID(), discussionSaved: true, weekRecorded: null, transcript: 'So, shall we go with the group?',
      feedback: '', strengths: [], improvements: [], corrections: [], errorPatterns: [], soundTips: [], newBadges: [],
    } }));
    await page.goto('/labs/discuss?week=1');
    const part3 = page.locator('section#discuss');
    await finishDiscussion(part3);
    await expectExample(part3, 'A', '21-part3-practice');
  });
});

test('checking try 2 keeps its feedback open, and Next becomes the main button', async ({ page }) => {
  await withLearner(page, 'stay-try2', async (admin, learner) => {
    const flow = await openSpeakingWithTry1Checked(page, admin, learner);
    await flow.getByRole('button', { name: 'Next: Record try 2' }).click();
    await expect.poll(() => openStepKey(flow)).toBe('try2');
    const try2 = flow.locator('[data-step-key="try2"]');
    await expect(flow.getByRole('button', { name: 'Next: Part 3' })).not.toHaveClass(MAIN);
    await expect(try2.getByRole('button', { name: 'Record try 2', exact: true })).toHaveClass(MAIN);
    await try2.getByRole('button', { name: 'Record try 2', exact: true }).click();
    await try2.getByRole('button', { name: 'Stop recording', exact: true }).click();

    await waitUntilStepFinished(page, flow, 'fluency:steps:week-1-speaking', 'try2');
    expect(await openStepKey(flow)).toBe('try2');
    await expect(try2.getByRole('heading', { name: 'Try 1', exact: true })).toBeVisible();
    await expectFeedbackStartOnScreen(page, try2.getByText('Good:'));
    await expect(try2.getByTestId('improved-answer-card')).toBeInViewport();
    await expect(flow.getByRole('button', { name: 'Next: Part 3' })).toHaveClass(MAIN);
    await expect(try2.getByRole('button', { name: 'Record try 3', exact: true })).not.toHaveClass(MAIN);

    await page.reload();
    await openWeekTask(page, 'speaking-practice');
    await expect.poll(() => openStepKey(flow)).toBe('part3');
  });
});

test('typing the first key word in the speaking plan does not open the next step', async ({ page }) => {
  await withLearner(page, 'stay-plan', async () => {
    await page.goto('/week/1/speaking');
    await openWeekTask(page, 'speaking-practice');
    const flow = page.locator(SPEAKING);
    await openStep(flow, 'plan');
    const note = flow.locator('[data-step-key="plan"]').getByLabel(/^Your notes: /).first();
    await note.pressSequentially('new');
    await waitUntilStepFinished(page, flow, 'fluency:steps:week-1-speaking', 'plan');
    expect(await openStepKey(flow)).toBe('plan');
    await expect(note).toBeFocused();
    await expect(note).toHaveValue('new');
  });
});

const WRITING_AREAS = Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language']
  .map((key) => [key, { score: 3, strength: 'Clear.', improvement: 'Add one detail.' }]));

async function fakeWritingCheck(page, admin, userId) {
  await page.route('**/api/writing/correct', async (route) => {
    const payload = route.request().postDataJSON();
    const text = String(payload.text);
    const wordCount = text.split(/\s+/).length;
    const feedback = {
      summary: 'Your story is clear.', corrected: text, correctedAvailable: true, b2Upgrades: [], b2Text: text,
      closingNote: '', notes: [], areas: WRITING_AREAS, wordCount, contentCappedUnder100: false, wordCountTip: null,
    };
    const inserted = await admin.from('writing_submissions').insert({
      user_id: userId, source: 'week', week_number: 1, ...(payload.revisedFrom ? { revised_from: payload.revisedFrom } : {}),
      body: text, word_count: wordCount, task_response: 3, organisation: 3, grammar_accuracy: 3, lexical_range: 3, style: 3,
      corrections: [], feedback, status: 'evaluated', ai_model: 'playwright-fixture', evaluated_at: new Date().toISOString(),
    }).select('id').single();
    if (inserted.error) throw inserted.error;
    const marker = await admin.from('week_output_submissions').upsert(
      { user_id: userId, week_number: 1, skill: 'writing' }, { onConflict: 'user_id,week_number,skill' },
    );
    if (marker.error) throw marker.error;
    await route.fulfill({ json: {
      ...feedback, feedback: feedback.summary, corrections: [], submissionId: inserted.data.id, saved: true, savingFailed: false,
      weekRecorded: true, modelAnswer: 'When things changed, I found a new way to feel at home.', passed: Boolean(payload.revisedFrom),
    } });
  });
}

test('writing: each check opens its own feedback, and ticking one reminder stays in the self-check', async ({ page }) => {
  await withLearner(page, 'stay-writing', async (admin, learner) => {
    await fakeWritingCheck(page, admin, learner.id);
    const history = 'fluency:steps:week-1-writing';
    await page.goto('/week/1/writing');
    await openWeekTask(page, 'writing-practice');
    const flow = page.locator(WRITING);
    await openStep(flow, 'draft1');
    await flow.getByTestId('writing-box').fill('Three years ago I moved to a new city for work. At first I did not know anyone here.');
    await flow.getByRole('button', { name: 'Check and save Draft 1' }).click();
    // Draft 1's feedback is the next step, so the check opens it.
    await waitUntilStepFinished(page, flow, history, 'draft1');
    expect(await openStepKey(flow)).toBe('feedback');
    await expect(flow.getByTestId('writing-feedback')).toBeVisible();

    await flow.getByRole('button', { name: 'Next: Compare with the model' }).click();
    const compare = flow.getByRole('region', { name: 'Compare with the model' });
    await compare.getByRole('button', { name: 'It answers every part of the task.' }).click();
    await compare.getByRole('button', { name: 'It uses linking words to connect ideas.' }).click();
    // Choosing two points is not the end of the step.
    expect(await openStepKey(flow)).toBe('compare');
    await flow.getByRole('button', { name: 'Improve it', exact: true }).click();
    await expect.poll(() => openStepKey(flow)).toBe('selfCheck');

    const boxes = flow.getByRole('region', { name: 'Draft 2 self-check' }).getByRole('checkbox');
    await boxes.first().check();
    await waitUntilStepFinished(page, flow, history, 'selfCheck');
    expect(await openStepKey(flow)).toBe('selfCheck');
    await boxes.nth(1).check();
    await expect(boxes.nth(1)).toBeChecked();

    await flow.getByRole('button', { name: 'Next: Draft 2' }).click();
    await flow.getByTestId('writing-box').fill('Three years ago I moved to a new city for work. At first I did not know anyone here, although I soon met my neighbours.');
    await flow.getByRole('button', { name: 'Check and save Draft 2' }).click();
    // Draft 2's own feedback, not the end screen.
    await expect(flow.getByTestId('revision-complete')).toBeVisible();
    await expect.poll(() => openStepKey(flow)).toBe('feedback');
    await expect(flow.getByRole('tab', { name: /Draft 2/ })).toHaveAttribute('aria-selected', 'true');
    await expect(flow.getByTestId('writing-feedback')).toBeInViewport();

    await page.reload();
    await openWeekTask(page, 'writing-practice');
    await expect.poll(() => openStepKey(flow)).toBe('finish');
  });
});
