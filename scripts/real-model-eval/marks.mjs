/**
 * The marks test: does the AI use the five bands fairly? It sends eight invented
 * answers through the app's own speaking and writing code. Only the marking is
 * asked for real in speaking; its other checks get an empty answer and cost
 * nothing. In writing every check is real, because the app can raise the
 * Language mark after them: the test judges the mark that the learner sees.
 */
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { validateSpeakingFeedback, validateWritingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { diagnoseSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { parseJsonObjectFromText } from '../../lib/b1b2/groq-json.ts';
import { missingMarks, readMark, withMissingMarks } from '../../lib/b1b2/model-marks.mjs';
import { talkPartLabel } from '../../lib/b1b2/talk-length.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import { createBudget, PRICES, safeError, STOP_MESSAGES } from './budget.mjs';
import { MARKS_ANSWERS } from './marks-answers.mjs';
import { pacedCompletion } from './rate-limit.mjs';

export const BUDGET_USD = 0.3;
const MODEL = 'openai/gpt-oss-120b';
const WEEK = 1;
// The learner's own Week 1 tasks.
const { speaking: TALK, writing: TEXT } = weekDetails.weeks.find(({ number }) => number === WEEK);
const AREAS = {
  speaking: ['grammar_and_vocabulary', 'discourse_management'],
  writing: ['content', 'communicative_achievement', 'organisation', 'language'],
};
const GRAMMAR = { speaking: 'grammar_and_vocabulary', writing: 'language' };

const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }], usage: { prompt_tokens: 0, completion_tokens: 0 } });
/** Which request is this? Only the first two are about marks. */
const kindOf = ({ messages }) => (messages[0].content.includes('Mark ONLY the areas below') ? 'second ask'
  : messages[0].content.includes('"areas": {') ? 'marking'
    : messages[0].content.startsWith('You are an independent English correction verifier') ? 'second check' : 'other');

const plain = (value) => String(value ?? '').trim().toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ');
const pair = (item) => `${plain(item.original)} → ${plain(item.corrected_sentence)}`;

const listed = (item, result) => ({ original: String(item?.original ?? ''), corrected: String(item?.corrected_sentence ?? ''), category: String(item?.error_category ?? 'none'), result });

/**
 * What happens to each correction that the AI gave: a fixed check removes it,
 * the second AI check removes it, or the learner sees it.
 * @param selectedFor what the fixed checks keep from one correction alone
 * @param shown what is left after the second AI check
 */
function followCorrections(raw, { selectedFor, shown, verification }) {
  const left = new Set(shown.map(pair));
  return raw.map((item) => {
    const { kept: edits, reasons } = selectedFor(item);
    // The app's own rules can add an edit somewhere else in the text.
    const kept = edits.filter((edit) => plain(item?.original).includes(plain(edit.original)) || plain(edit.original).includes(plain(item?.original)));
    const result = !kept.length ? `removed by a fixed check${reasons.length ? ` (${reasons.join(', ')})` : ''}`
      : verification?.failed ? 'not known: the second AI check gave no answer'
        : kept.some((edit) => left.has(pair(edit))) ? 'the learner would see it' : 'removed by the second AI check';
    return listed(item, result);
  });
}

async function mark(create, answer) {
  const answers = {};
  const groq = { chat: { completions: { create: async (params) => {
    const kind = kindOf(params);
    const real = answer.skill === 'writing' || (kind === 'second check' && answer.level === 'strong');
    if ((kind === 'other' || kind === 'second check') && !real) return reply({ corrections: [] });
    // The backup model is not part of this test, so its marks are never counted.
    if (params.model !== MODEL) throw new Error('The backup model is not part of this test.');
    const result = await create(params);
    if (kind === 'other' || kind === 'second check') return result;
    // A cut-off answer has no marks here. The report counts it.
    try { answers[kind] = parseJsonObjectFromText(result.choices[0]?.message?.content); } catch { answers.broken = result.choices[0]?.finish_reason ?? 'broken'; }
    return result;
  } } } };
  const brief = weekGrammarBrief(WEEK);
  let error = null;
  let followed = null;
  let final = null;
  let checksFinished = true;
  let given = () => (Array.isArray(answers.marking?.corrections) ? answers.marking.corrections : []);
  const follow = (details) => { if (answer.level === 'strong') followed = followCorrections(given(), details); };
  try {
    if (answer.skill === 'speaking') {
      const { validated, verification } = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: answer.text, prompt: TALK.prompt, targetPhrase: '', weekNumber: WEEK, weekGrammar: brief?.grammarPoints.join('; '), partLabel: talkPartLabel(WEEK) });
      const options = { weekNumber: WEEK, weekGrammar: brief?.grammarPoints.join('; '), question: TALK.prompt };
      follow({ shown: validated.corrections, verification, selectedFor: (item) => ({
        kept: validateSpeakingFeedback({ ...answers.marking, corrections: [item] }, answer.text, options).corrections,
        reasons: Object.keys(diagnoseSpeakingCorrections(answer.text, [item], WEEK).droppedByReason),
      }) });
    } else {
      const grammarCandidates = findWeekGrammarCandidates(answer.text, WEEK, brief?.structures);
      const proposed = await proposeWritingFeedback(groq, { text: answer.text, prompt: TEXT.prompt, targetKeywords: [], targetLevel: 'B1', wordRange: TEXT.words, grammarBrief: brief, grammarCandidates,
        weekGoals: { weekNumber: WEEK, grammar: TEXT.grammar, requiredPoints: TEXT.requiredPoints, readerAndPurpose: TEXT.readerAndPurpose, linkers: TEXT.linkers, featuredWords: TEXT.featuredWords, paragraphPlan: TEXT.planFrame } });
      given = () => proposed.raw.corrections;
      // The same options as the learner's route.
      const options = { weekNumber: WEEK, wordRange: TEXT.words, minWords: TEXT.words[0], targetGrammar: TEXT.grammar, targetLevel: 'B1', prompt: TEXT.prompt,
        requiredPoints: TEXT.requiredPoints, paragraphPlan: TEXT.planFrame, targetLinkers: TEXT.linkers, targetWords: [], weekGrammarCandidates: grammarCandidates.map(({ span }) => span) };
      const proposalsComplete = !proposed.fallbackUsed && !proposed.incomplete;
      const { validated, verification, everyCheckFinished } = await verifiedWritingFeedback(groq, proposed.raw, answer.text, options, { proposalsComplete });
      final = validated.areas;
      checksFinished = everyCheckFinished;
      follow({ shown: validated.allCorrections ?? [], verification, selectedFor: (item) => {
        let kept = [];
        let trace = [];
        validateWritingFeedback({ ...proposed.raw, corrections: [item] }, answer.text, { ...options, onSelectedEdits: (edits) => { kept = edits; }, onEditTrace: (rows) => { trace = rows; } });
        return { kept, reasons: [...new Set(trace.flatMap((row) => Object.keys(row.dropped)))] };
      } });
    }
  } catch (problem) { error = safeError(problem).message; }
  const keys = AREAS[answer.skill];
  const first = answers.marking ?? {};
  const both = withMissingMarks(first, answers['second ask'], keys);
  const fromAi = Object.fromEntries(keys.map((key) => [key, readMark(both.areas[key]?.score ?? both.areas[key]?.mark)]));
  return {
    // Writing: the marks the learner sees. Without the app's checks there is none.
    marks: answer.skill === 'writing' ? Object.fromEntries(keys.map((key) => [key, final?.[key]?.score ?? null])) : fromAi,
    firstGrammar: fromAi[GRAMMAR[answer.skill]],
    checksFinished,
    corrections: answers.marking ? given().length : null,
    ...(answer.level === 'strong' ? { correctionList: followed ?? given().map((item) => listed(item, 'not known: the checks did not finish')) } : {}),
    missingAtFirst: missingMarks(first, keys).length,
    stillMissing: missingMarks(both, keys).length,
    broken: answers.broken ?? null,
    // Only a marking that came back is a result.
    checked: Boolean(answers.marking), error,
  };
}

/** The agreed limits. `rows` has one row for each answer and run. */
export function judge(rows, runs) {
  const problems = [];
  const grammar = (id) => rows.filter((row) => row.id === id).map((row) => row.marks[GRAMMAR[row.skill]]);
  for (const { id, skill, level } of MARKS_ANSWERS) {
    const marks = grammar(id);
    const given = marks.filter((value) => value !== null);
    const say = (text) => problems.push(`${id}: ${text} (${marks.map((value) => value ?? '–').join(', ') || 'no result'})`);
    if (given.length < runs) say('a grammar mark is missing');
    if (level === 'weak' && given.some((value) => value < 1 || value > 2)) say('should get 1 or 2');
    if (level === 'middle') {
      if (given.some((value) => value >= 4)) say('must never get 4 or 5');
      // 2 of 3 runs, or the only run.
      if (given.filter((value) => value === 3).length < Math.ceil(runs * 2 / 3)) say(`should get 3 in at least ${Math.ceil(runs * 2 / 3)} of ${runs}`);
    }
    if (level === 'strong' && given.some((value) => value < 4)) say('should get 4 or 5');
    for (const key of AREAS[skill]) {
      const values = rows.filter((row) => row.id === id).map((row) => row.marks[key]).filter((value) => value !== null);
      if (Math.max(...values) - Math.min(...values) > 1) problems.push(`${id}: ${key} changes by more than 1 between runs (${values.join(', ')})`);
    }
  }
  for (const skill of ['speaking', 'writing']) {
    if (!MARKS_ANSWERS.filter((item) => item.skill === skill && item.level === 'strong').some(({ id }) => grammar(id).includes(5))) problems.push(`${skill}: no strong answer gets a 5 for grammar`);
  }
  return problems;
}

const cellText = (value) => String(value).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '–';

/** The answers are invented, so their words can be in the report and the log. */
function strongCorrections(rows) {
  const strong = rows.filter((row) => row.correctionList);
  const clean = strong.filter((row) => row.checked && !row.correctionList.length);
  return ['### Corrections for the strong answers', '',
    "These are the AI's own corrections, before the app's checks. The last column says what happens next.", '',
    '| Answer | Run | Original | Corrected | Category | Then |', '|---|---|---|---|---|---|',
    ...strong.flatMap((row) => row.correctionList.map((item) => `| ${row.id} | ${row.run} | ${[item.original, item.corrected, item.category, item.result].map(cellText).join(' | ')} |`)),
    ...clean.map((row) => `| ${row.id} | ${row.run} | no corrections | – | – | – |`), ''];
}

function reportOf({ rows, runs, budget, problems, complete }) {
  const tokens = Object.entries(budget.byModel);
  const cell = (value) => (value === null || value === undefined ? '–' : value);
  return [
    '## Marks test: eight invented answers', '',
    budget.stopped ? `**${STOP_MESSAGES[budget.stopped]}**\n` : '',
    complete ? (problems.length ? `**${problems.length} problem(s).**` : '**All marks are inside the agreed limits.**') : '**Not complete: this is not a result.**', '',
    ...problems.map((problem) => `- ${problem}`), '',
    "Grammar is the mark that is judged. In writing it is the final mark, after the app's checks. In speaking it is the AI's own mark, because the other speaking checks are not run here.", '',
    '| Answer | Run | Grammar | First mark from the AI | Other marks | Corrections | Marks missing at first | Still missing | Note |', '|---|---|---|---|---|---|---|---|---|',
    ...rows.map((row) => `| ${row.id} | ${row.run} | ${cell(row.marks[GRAMMAR[row.skill]])} | ${cell(row.firstGrammar)} | ${Object.entries(row.marks).filter(([key]) => key !== GRAMMAR[row.skill]).map(([key, value]) => `${key} ${cell(value)}`).join(', ')} | ${cell(row.corrections)} | ${row.missingAtFirst} | ${row.stillMissing} | ${[row.broken && `answer not readable (${row.broken})`, !row.checked && 'not marked', !row.checksFinished && 'a check did not finish, so the mark could not go up', row.error].filter(Boolean).join('; ').replace(/[|\n]/g, ' ')} |`), '',
    ...strongCorrections(rows),
    '### Tokens used', '', '| Model | Requests | Tokens in | Tokens out | Cost |', '|---|---|---|---|---|',
    ...tokens.map(([model, row]) => `| ${model} | ${row.requests} | ${row.input} | ${row.output} | $${row.usd.toFixed(4)} |`),
    `\nTotal: ${tokens.reduce((sum, [, row]) => sum + row.input + row.output, 0)} tokens, $${budget.spentUsd.toFixed(4)} of the $${budget.limitUsd.toFixed(2)} limit, ${runs} run(s).`, '',
  ].join('\n');
}

export async function runMarks({ create, runs = 1, pacing = {}, log = () => {}, save = () => {} }) {
  const budget = createBudget(BUDGET_USD);
  const paced = pacedCompletion(budget.guard(create), { intervalMs: 2500, ...pacing });
  const call = async (params) => {
    if (!PRICES[params.model]) throw new Error('This model is not part of this test.');
    try { return await paced.call(params); } catch (error) {
      if (safeError(error).status === 429) throw budget.stop('rate_limit');
      throw error;
    }
  };
  const rows = [];
  for (let run = 1; run <= runs; run += 1) {
    for (const answer of MARKS_ANSWERS) {
      if (budget.state.stopped) break;
      const result = await mark(call, answer);
      rows.push({ id: answer.id, skill: answer.skill, level: answer.level, run, ...result });
      log(`run ${run}, ${answer.id}: ${Object.values(result.marks).map((value) => value ?? '–').join(' ')}`);
      save({ budget: budget.state, rows });
    }
  }
  const complete = !budget.state.stopped && rows.length === runs * MARKS_ANSWERS.length && rows.every((row) => row.checked);
  const problems = judge(rows, runs);
  return { rows, runs, problems, complete, passed: complete && !problems.length, budget: budget.state, report: reportOf({ rows, runs, budget: budget.state, problems, complete }) };
}
