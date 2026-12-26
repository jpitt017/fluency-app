/**
 * Week 5 grammar with the real models: guesses and reported statements. The
 * invented sentences go through the learner routes' own speaking, writing and
 * typed-answer code. Correct English must stay as it is, and the mistakes must
 * still be corrected. One request at a time, with a budget and a request stop.
 * The Groq call is passed in, so a test can run all of it offline.
 */
import { grammarUseItFeedback } from '../../lib/b1b2/grammar-use-it-feedback.ts';
import { sentenceFeedback } from '../../lib/b1b2/week-sentence-feedback.ts';
import { prioritiseGrammarUseItFeedback } from '../../lib/curriculum/grammar-use-it-priority.mjs';
import { onlySurfaceDifference } from '../../lib/curriculum/answer-feedback.mjs';
import { PAST_RULES, WEEK5_CORRECT, WEEK5_MISSING_IT, WEEK5_MISTAKES } from '../../tests/fixtures/week5-grammar.mjs';
import { WEEK5_LEAVE_ALONE } from '../../tests/fixtures/week5-limits.mjs';
import { createBudget, PRICES, safeError, STOP_MESSAGES } from './budget.mjs';
import { pacedCompletion } from './rate-limit.mjs';
import { speaking, writing } from './task50.mjs';
import { changedSentences } from './task50-report.mjs';

export const BUDGET_USD_PER_RUN = 0.5;
export const MAX_REQUESTS_PER_RUN = 100;
const WEEK = 5;
const same = (text) => ({ text, wanted: text });
const fix = ([text, wanted]) => ({ text, wanted });
const spread = (items, count) => Array.from({ length: count }, (_, at) => items.filter((_item, index) => index % count === at));

/** Each text once as speaking and once as writing. A missing It is a mistake
 * only in writing: people often leave it out when they speak. */
export const WEEK5_TEXTS = [
  ...spread(WEEK5_CORRECT.map(same), 5),
  ...spread([...WEEK5_MISTAKES, ...PAST_RULES, ['She said she is at the cinema last night.', 'She said she was at the cinema last night.']].map(fix), 2),
  // The two "Must be a scam." are in different texts, because a repeated phrase
  // is skipped. "Might be" comes first: after another sentence it can be a note.
  [WEEK5_MISSING_IT[0]].map(fix),
  [WEEK5_MISSING_IT[2], WEEK5_MISSING_IT[1]].map(fix),
  ...spread(WEEK5_LEAVE_ALONE.filter((text) => !WEEK5_CORRECT.includes(text)).map(same), 2),
];
const GUESS = { prompt: 'Look at the situation. Make a guess and give a reason.', target: "must, might or can't for a guess" };
const REPORT = { prompt: 'Your friend told you some news. Say what your friend said.', target: 'said (that) or told + person' };
/** [task, answer, wanted answer] */
export const WEEK5_TYPED = [
  [GUESS, 'It must be a scam because the link looks strange.'], [GUESS, 'She might be driving, so she may not answer.'],
  [GUESS, "It can't be my bank. They never ask for my password."], [GUESS, 'It will be the postman because he comes at ten.'],
  [REPORT, 'She said she is tired.'], [REPORT, 'She said she was tired.'], [REPORT, 'He told me that the train is late.'],
  [GUESS, 'It must to be a scam because the link looks strange.', 'It must be a scam because the link looks strange.'],
  [GUESS, "I don't believe it. It mustn't be true.", "I don't believe it. It can't be true."],
  [GUESS, 'I got a strange message. Must be a scam.', 'I got a strange message. It must be a scam.'],
  [REPORT, 'She said me that she was tired.', 'She told me that she was tired.'], [REPORT, 'She told that it was fake.', 'She said that it was fake.'],
].map(([task, text, wanted = text]) => ({ task, text, wanted }));
/** Vocabulary sentences and rewrites use another prompt. */
export const WEEK5_SENTENCE_ANSWERS = WEEK5_TYPED.filter(({ text }) => /^(?:It must be|It will|She said she is|He told|It must to|She said me)/.test(text));

/** "She said "me too"." is the same correct sentence with quotation marks. */
const ME_TOO = /\bsaid,? ["'“‘]?me (?:too|neither)\b/i;
const letters = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const matches = (after, wanted) => after === wanted || (ME_TOO.test(wanted) && letters(after) === letters(wanted));

/** What the second check said about each edit: read from its request and answer. */
export function secondCheckAnswers(params, result) {
  if (!params.messages[0].content.startsWith('You are an independent English correction verifier')) return [];
  try {
    const user = params.messages[1].content;
    const asked = JSON.parse(user.slice(user.indexOf('\n') + 1)).edits;
    const answers = JSON.parse(result.choices[0].message.content).edits;
    return asked.map(({ id, sentence, original, corrected }) => {
      const answer = answers.find((entry) => entry.id === id) ?? {};
      return { sentence, original, corrected, originalCorrect: answer.original_correct ?? null, correctedCorrect: answer.corrected_correct ?? null, sameMeaning: answer.same_meaning ?? null };
    });
  } catch { return [{ unreadable: true }]; }
}
const inWords = (answer) => (answer.unreadable ? 'the answer was not readable'
  : `“${answer.original}” → “${answer.corrected}”: learner's words correct: ${answer.originalCorrect}, correction correct: ${answer.correctedCorrect}, same meaning: ${answer.sameMeaning}`);

export async function runWeek5({ create, runs = 1, pacing = {}, log = () => {}, save = () => {} }) {
  const budget = createBudget(BUDGET_USD_PER_RUN * runs);
  const paced = pacedCompletion(budget.guard(create), { intervalMs: 2500, ...pacing });
  const rows = [];
  let backupRefused = 0;
  let secondChecks = [];
  const client = { chat: { completions: { create: async (params) => {
    // Only the usual models are measured. A backup with no price is refused.
    if (!PRICES[params.model]) { backupRefused += 1; throw new Error('The backup model is not part of this test.'); }
    if (budget.state.requests >= MAX_REQUESTS_PER_RUN * runs) throw budget.stop('requests');
    try {
      const result = await paced.call(params);
      secondChecks.push(...secondCheckAnswers(params, result));
      return result;
    } catch (error) {
      if (safeError(error).status === 429) throw budget.stop('rate_limit');
      throw error;
    }
  } } } };
  const add = (row) => { rows.push(row); };

  /** One check. What fails is reported as not checked, never as a result. */
  async function check(run, skill, items, ask) {
    if (budget.state.stopped) return;
    secondChecks = [];
    try {
      const results = await ask();
      items.forEach((item, index) => {
        const { after, incomplete, onTarget } = results[index];
        const correct = item.wanted === item.text;
        const ok = matches(after, item.wanted) && (onTarget === undefined || onTarget === correct);
        add({ run, skill, text: item.text, wanted: item.wanted, after, onTarget,
          // Everything the second check read in this sentence; none = it was not asked.
          secondCheck: secondChecks.filter((answer) => answer.unreadable || item.text.includes(answer.sentence) || answer.sentence.includes(item.text)),
          outcome: incomplete && !ok ? 'not checked' : ok ? 'right' : correct ? 'correct English changed' : 'mistake not corrected' });
      });
    } catch (error) {
      for (const item of items) add({ run, skill, text: item.text, wanted: item.wanted, outcome: 'not checked', error: budget.state.stopped ? 'test stopped' : safeError(error).message });
    }
    log(`run ${run}, ${skill}: ${items[0].text}`);
    save({ budget: budget.state, rows });
  }

  for (let run = 1; run <= runs; run += 1) {
    for (const texts of WEEK5_TEXTS) for (const [skill, evaluate] of [['speaking', speaking], ['writing', writing]]) {
      const items = skill === 'speaking' && texts.every(({ text }) => WEEK5_MISSING_IT.some(([missing]) => missing === text)) ? texts.map(({ text }) => same(text)) : texts;
      const sentences = items.map((item) => item.text);
      await check(run, skill, items, async () => {
        const before = backupRefused;
        const feedback = await evaluate(client, sentences.join(skill === 'speaking' ? ' ' : '\n'), WEEK);
        const changes = changedSentences(sentences, feedback.final);
        const incomplete = feedback.unverified || backupRefused > before;
        return sentences.map((text, index) => ({ after: changes.find((change) => change.index === index)?.after ?? text, incomplete }));
      });
    }
    for (const item of WEEK5_TYPED) await check(run, 'typed grammar answer', [item], async () => {
      const result = await grammarUseItFeedback({ ...item.task, kind: 'grammar-use-it', weekNumber: WEEK }, item.text, undefined, 'eval', client);
      if (!result) throw new Error('The model gave no usable answer.');
      const ordered = prioritiseGrammarUseItFeedback({ ...item.task, answer: item.text, feedback: result.feedback, weekNumber: WEEK });
      // The same decision as the route, without the task's own target check.
      const onTarget = !ordered.targetError && !ordered.knownError
        && (result.onTarget || (onlySurfaceDifference(item.text, result.feedback.corrected) && !ordered.hasChanges) || Boolean(ordered.onlyCorrectEnglish));
      return [{ after: onTarget ? item.text : ordered.feedback.corrected, onTarget }];
    });
    for (const item of WEEK5_SENTENCE_ANSWERS) await check(run, 'typed sentence', [item], async () => {
      const result = await sentenceFeedback({ ...item.task, kind: 'vocabulary-sentence', weekNumber: WEEK }, item.text, 'eval', client);
      if (!result) throw new Error('The model gave no usable answer.');
      return [{ after: result.feedback.corrected, onTarget: result.onTarget }];
    });
  }
  const expected = runs * (2 * WEEK5_TEXTS.flat().length + WEEK5_TYPED.length + WEEK5_SENTENCE_ANSWERS.length);
  const complete = !budget.state.stopped && rows.length === expected && rows.every((row) => row.outcome !== 'not checked');
  return { budget: budget.state, rows, complete, report: week5Report(rows, budget.state, { runs, expected }) };
}

const cell = (text) => String(text ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ');

export function week5Report(rows, budget, { runs, expected }) {
  const section = (outcome) => {
    const list = rows.filter((row) => row.outcome === outcome);
    return [`## ${outcome[0].toUpperCase()}${outcome.slice(1)}: ${list.length}`, '', ...(list.length
      ? ['| Run | Where | Sentence | Should be | Result | Marked right | Second check |', '| --- | --- | --- | --- | --- | --- | --- |', ...list.map((row) => `| ${[row.run, row.skill, row.text, row.wanted, row.error ?? row.after, row.onTarget ?? '', /typed/.test(row.skill) ? '' : row.secondCheck?.map(inWords).join('; ') || 'not asked'].map(cell).join(' | ')} |`)]
      : ['None.']), ''];
  };
  return [
    `# Week 5 grammar with the real models: ${runs} run${runs === 1 ? '' : 's'}`, '',
    ...(budget.stopped ? [`**${STOP_MESSAGES[budget.stopped]}** The results below are only part of the test.`, ''] : []),
    `- Right: **${rows.filter((row) => row.outcome === 'right').length} of ${expected}**. Not sent: ${expected - rows.length}.`,
    `- Cost: **$${budget.spentUsd.toFixed(4)}** of $${budget.limitUsd.toFixed(2)}, ${budget.requests} requests.`,
    ...Object.entries(budget.byModel).map(([model, use]) => `- ${model}: ${use.requests} requests, ${use.input} tokens in, ${use.output} tokens out.`), '',
    ...['correct English changed', 'mistake not corrected', 'not checked'].flatMap(section),
  ].join('\n');
}
