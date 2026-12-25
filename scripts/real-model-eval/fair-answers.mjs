/**
 * How does the real model judge a correct answer that is not our model answer,
 * and a wrong one? Each invented answer goes once to the same function, model
 * and prompt that the app uses. One request at a time, with a $1 stop.
 */
import { checkRewriteWithAi, REWRITE_CHECK_MODEL } from '../../lib/b1b2/rewrite-ai-check.ts';
import { createBudget, safeError, STOP_MESSAGES } from './budget.mjs';
import { FAIR_ANSWERS } from './fair-answers-fixtures.mjs';
import { pacedCompletion } from './rate-limit.mjs';

export const BUDGET_USD = 1;

/** What the learner would see: right, "correct English, but…", wrong or unchecked. */
const outcomeOf = (verdict) => (!verdict ? 'unchecked' : verdict.fixed ? 'right' : verdict.correctEnglish ? 'other' : 'wrong');

export async function runFairAnswers({ create, limitUsd = BUDGET_USD, pacing = {}, log = () => {}, save = () => {} }) {
  const budget = createBudget(limitUsd);
  const paced = pacedCompletion(budget.guard(create), { intervalMs: 2500, ...pacing });
  const answers = [];
  // The app may try a backup model after broken JSON. Only the usual model is
  // measured here, so such an answer is reported as unchecked.
  const client = { chat: { completions: { create: async (params) => {
    if (params.model !== REWRITE_CHECK_MODEL) throw new Error('The backup model is not part of this test.');
    try { return await paced.call(params); } catch (error) {
      if (safeError(error).status === 429) throw budget.stop('rate_limit');
      throw error;
    }
  } } } };
  for (const item of FAIR_ANSWERS) {
    if (budget.state.stopped) break;
    const row = { ...item, outcome: 'unchecked', reason: null, error: null };
    try {
      const verdict = await checkRewriteWithAi({
        original: item.original, reference: item.reference, category: item.exercise ? 'grammar' : item.practises,
        rewrite: item.answer, exercise: item.exercise,
      }, client);
      row.outcome = outcomeOf(verdict);
      row.reason = verdict?.reason ?? null;
    } catch (error) {
      if (budget.state.stopped) break;
      row.error = safeError(error).message;
    }
    answers.push(row);
    log(`${item.id}: ${row.outcome}`);
    save({ budget: budget.state, answers });
  }
  const complete = !budget.state.stopped && answers.length === FAIR_ANSWERS.length && answers.every((row) => row.outcome !== 'unchecked');
  return { budget: budget.state, answers, complete, report: fairAnswersReport(answers, budget.state) };
}

const cell = (text) => String(text ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ');
const table = (rows) => (rows.length
  ? ['| Type | Question | Our answer | Learner\'s answer | What the model said |', '| --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${[row.kind, row.original, row.reference, row.answer, row.reason ?? row.error ?? 'no answer'].map(cell).join(' | ')} |`)].join('\n')
  : 'None.');

export function fairAnswersReport(answers, budget) {
  const pick = (right, outcome) => answers.filter((row) => row.right === right && row.outcome === outcome);
  const checked = (right) => answers.filter((row) => row.right === right && row.outcome !== 'unchecked').length;
  const unchecked = answers.filter((row) => row.outcome === 'unchecked');
  const refused = pick(true, 'wrong');
  const accepted = pick(false, 'right');
  const sections = [
    ['Correct answers refused', refused],
    ['Wrong answers accepted', accepted],
    ['Correct answers that got "This is correct English, but…" (not marked wrong)', pick(true, 'other')],
    ['Wrong answers that got "This is correct English, but…" (not marked right)', pick(false, 'other')],
    ['Answers the model did not check', unchecked],
  ];
  return [
    '# Fair answers: the real model on 80 invented answers', '',
    ...(budget.stopped ? [`**${STOP_MESSAGES[budget.stopped]}** The results below are only part of the test.`, ''] : []),
    `- Correct answers refused: **${refused.length} of ${checked(true)}**`,
    `- Wrong answers accepted: **${accepted.length} of ${checked(false)}**`,
    `- Not checked: ${unchecked.length}. Not sent: ${FAIR_ANSWERS.length - answers.length}.`,
    `- Cost: **$${budget.spentUsd.toFixed(4)}** of $${budget.limitUsd.toFixed(2)}, ${budget.requests} requests to ${REWRITE_CHECK_MODEL}.`, '',
    ...sections.flatMap(([title, rows]) => [`## ${title}: ${rows.length}`, '', table(rows), '']),
  ].join('\n');
}
