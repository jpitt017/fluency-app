/**
 * Task 50: the small model test, all on gpt-oss-120b. (1) 32 saved words, three
 * runs each. (2) The invented correct sentences through the learner routes' own
 * speaking and writing feedback, once. (3) Real mistakes, the same way: are they
 * still corrected? One budget covers all three. Invented and course text only: no Supabase, no cache,
 * no learner text. The Groq call is passed in, so a test can run all of it offline.
 */
import { WORD_MEANING_SETTINGS, readWordMeaning, wordMeaningMessages } from '../../lib/b1b2/word-meaning-prompt.mjs';
import { parseJsonObjectFromText } from '../../lib/b1b2/groq-json.ts';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { talkPartLabel } from '../../lib/b1b2/talk-length.mjs';
import { writingTargetLevelForWeek } from '../../lib/b1b2/feedback-schema.ts';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import syllabus from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };
import { savedWordPlace } from '../../tests/fixtures/saved-words.mjs';
import { TASK50_WORDS } from '../../tests/fixtures/saved-words-task50.mjs';
import { ALL_CORRECT_ENGLISH } from '../../tests/fixtures/correct-english.mjs';
import { TASK50_RULES } from '../../tests/fixtures/task50-rules.mjs';
import { TASK50_RECOVERIES } from '../../tests/fixtures/task50-recoveries.mjs';
import { createBudget, safeError } from './budget.mjs';
import { pacedCompletion } from './rate-limit.mjs';
import { brokenJsonReason, changedSentences, correctEnglishTexts, realSuggestion, sentencesOf, task50Report } from './task50-report.mjs';

export const BUDGET_USD = 2;
export const WORD_MODELS = Object.freeze(['openai/gpt-oss-120b']);
export const WORD_RUNS = 3;
export const CORRECTION_MODEL = 'openai/gpt-oss-120b';
/** Every real mistake from the Task 50 tests: the text and how it must end. */
export const REAL_MISTAKES = [
  ...TASK50_RULES.flatMap((rule) => rule.mistakes.map(([text, from, to]) => ({ group: rule.id, text, wanted: text.replace(from, to) }))),
  ...TASK50_RECOVERIES.flatMap((rule) => rule.fixed.map(([text, , wanted]) => ({ group: rule.id, text, wanted }))),
];
const PROMPT = 'Write or say some sentences about your life, your plans and the place where you live.';

/** The same week grammar the learner routes send. */
const mainGrammar = (number) => syllabus.weeks.find((week) => week.number === number)?.mainGrammar ?? null;

export async function runTask50({ create, limitUsd = BUDGET_USD, pacing = {}, log = () => {}, save = () => {} }) {
  const budget = createBudget(limitUsd);
  const paced = pacedCompletion(budget.guard(create), { intervalMs: 2500, ...pacing });
  const words = [];
  const english = [];
  const mistakes = [];
  const snapshot = () => ({ budget: budget.state, words, english, mistakes });

  /** Send one request and keep all of the answer, good or broken. */
  async function send(params, calls) {
    if (budget.state.stopped) throw budget.stop(budget.state.stopped);
    const call = { model: params.model, limit: params.max_completion_tokens, asked: params.messages[0].content.slice(0, 60) };
    calls.push(call);
    try {
      const result = await paced.call(params);
      const choice = result.choices?.[0];
      Object.assign(call, { content: choice?.message?.content ?? '', finishReason: choice?.finish_reason ?? null,
        inputTokens: result.usage?.prompt_tokens ?? null, outputTokens: result.usage?.completion_tokens ?? null,
        reasoningTokens: result.usage?.completion_tokens_details?.reasoning_tokens ?? null });
      return result;
    } catch (error) {
      call.error = safeError(error);
      if (call.error.status === 429) throw budget.stop('rate_limit');
      throw error;
    }
  }

  for (let run = 1; run <= WORD_RUNS && !budget.state.stopped; run += 1) {
    for (const item of TASK50_WORDS) for (const model of WORD_MODELS) {
      const { sentence, word } = savedWordPlace(item);
      const row = { run, model, item, raw: null, read: null, error: 'not asked', calls: [] };
      words.push(row);
      if (budget.state.stopped) continue;
      // The app's own request. It would ask again after broken JSON; this test does not.
      const { maxCompletionTokens, reasoningEffort, temperature } = WORD_MEANING_SETTINGS;
      try {
        const result = await send({ model, messages: wordMeaningMessages(sentence, word), temperature, max_completion_tokens: maxCompletionTokens,
          reasoning_effort: reasoningEffort, include_reasoning: false, response_format: { type: 'json_object' } }, row.calls);
        row.raw = parseJsonObjectFromText(result.choices?.[0]?.message?.content);
        row.read = readWordMeaning(row.raw, sentence, word);
        row.error = null;
      } catch {
        row.jsonReason = budget.state.stopped ? null : brokenJsonReason(row.calls[0]);
        row.error = row.jsonReason ? 'broken JSON' : budget.state.stopped ? 'test stopped' : `Groq error ${row.calls[0].error?.status ?? '(no answer)'}`;
      }
      log(`word ${item.tap}, ${model}, run ${run}: ${row.error ?? 'answered'}`);
      save(snapshot());
    }
  }

  async function check(text, skill) {
    const calls = [];
    // Only the present model is measured: the app's smaller backup is refused,
    // and an answer that needed it is reported as incomplete.
    const client = { chat: { completions: { create: async (params) => {
      if (params.model === CORRECTION_MODEL) return send(params, calls);
      calls.push({ model: params.model, backupRefused: true });
      throw new Error('The backup model is not part of this test.');
    } } } };
    const result = { id: text.id, week: text.week, skill, sentences: text.sentences, status: 'not checked', changes: [], suggestions: [], calls };
    const source = text.sentences.join(skill === 'speaking' ? ' ' : '\n');
    try {
      const feedback = skill === 'speaking' ? await speaking(client, source, text.week) : await writing(client, source, text.week);
      Object.assign(result, feedback);
      const reasonFor = (index) => feedback.shown.find((fix) => sentencesOf(text.sentences, fix.before).includes(index))?.reason ?? 'none: changed by the app\'s own clean-up';
      result.changes = changedSentences(text.sentences, feedback.final).map((change) => ({ ...change, reason: reasonFor(change.index) }));
      for (const fix of feedback.shown.filter((entry) => entry.before !== entry.after)) {
        const at = sentencesOf(text.sentences, fix.before);
        if (at.some((index) => result.changes.some((change) => change.index === index))) continue;
        result.changes.push({ index: at[0] ?? null, before: fix.before, after: fix.after, reason: fix.reason, wordsChanged: false, fixOnly: true });
      }
      result.suggestions = feedback.raw.filter(realSuggestion).map((item) => {
        const at = sentencesOf(text.sentences, item.original);
        const wanted = item.corrected_sentence.toLowerCase();
        const reachedLearner = result.changes.some((change) => at.includes(change.index)
          && (change.after.toLowerCase().includes(wanted) || wanted.includes(change.after.toLowerCase())));
        return { original: item.original, corrected: item.corrected_sentence, explanation: item.explanation ?? null, reachedLearner,
          stoppedBy: reachedLearner ? null : skill === 'speaking' ? speakingCorrectionDropReason(item, source) ?? 'a later check or the second opinion' : 'our checks or the second opinion (see the saved file)' };
      });
      // Our own teacher-written rules can also start a change, with no model behind it.
      const suggested = new Set(result.suggestions.flatMap((item) => sentencesOf(text.sentences, item.original)));
      for (const change of result.changes) change.startedBy = suggested.has(change.index) ? 'model' : 'our rule';
      result.status = 'checked';
    } catch (error) {
      result.error = budget.state.stopped ? 'test stopped' : safeError(error).message;
    }
    result.failedCalls = calls.flatMap((call) => {
      if (call.backupRefused) return [];
      const reason = brokenJsonReason(call) ?? (call.error ? `${call.error.message || 'no answer'}` : null);
      return reason ? [reason] : [];
    });
    if (result.status === 'checked' && (result.failedCalls.length || calls.some((call) => call.backupRefused))) result.status = 'partly checked';
    return result;
  }

  const texts = [
    ...correctEnglishTexts(ALL_CORRECT_ENGLISH).map((text) => ({ text, into: english })),
    ...correctEnglishTexts(REAL_MISTAKES.map((item) => item.text), 9).map((text) => ({ text: { ...text, id: text.id.replace('C', 'M') }, into: mistakes })),
  ];
  for (const { text, into } of texts) for (const skill of ['speaking', 'writing']) {
    if (budget.state.stopped) break;
    let result = await check(text, skill);
    // A failed call is repeated once. A result we do not like never is.
    if (result.status !== 'checked' && !budget.state.stopped) {
      const first = result;
      result = await check(text, skill);
      result.firstTry = first;
    }
    into.push(result);
    log(`${text.id} ${skill}: ${result.status}, ${result.changes.length} changed`);
    save(snapshot());
  }

  const report = task50Report({ words, models: WORD_MODELS, runs: WORD_RUNS, english, mistakes, wanted: REAL_MISTAKES, sentenceTotal: ALL_CORRECT_ENGLISH.length, budget });
  const complete = !budget.state.stopped && words.every((row) => !row.error || row.jsonReason) && [...english, ...mistakes].every((item) => item.status === 'checked');
  return { ...snapshot(), report, complete };
}

export async function speaking(groq, text, week) {
  const answer = await evaluateSpeakingTranscript({ groq, supabase: null, transcript: text, prompt: PROMPT, targetPhrase: '', weekNumber: week,
    weekGrammar: mainGrammar(week), partLabel: talkPartLabel(week) });
  const { validated, verification } = answer;
  const better = validated.wordsToBetter;
  return {
    final: better?.text ?? (validated.cleanedTranscript || text),
    shown: [...(better?.changes ?? []), ...(validated.tryTwoFixes ?? [])].map(({ before, after, reason }) => ({ before, after, reason })),
    raw: answer.proposedCorrections, unverified: Boolean(verification.unverified), decisions: verification.decisions ?? [],
    // A rewrite, not a correction: saved for reading, never counted.
    improvedAnswer: validated.improvedResponse ?? null,
  };
}

export async function writing(groq, text, week) {
  const targetLevel = writingTargetLevelForWeek(week);
  const grammarBrief = weekGrammarBrief(week);
  const grammarCandidates = findWeekGrammarCandidates(text, week, grammarBrief?.structures);
  const grammar = mainGrammar(week) ?? '';
  const proposed = await proposeWritingFeedback(groq, { text, prompt: PROMPT, targetKeywords: [], targetLevel, wordRange: null, grammarBrief, grammarCandidates, weekGoals: { weekNumber: week, grammar } });
  const { validated, verification, trace } = await verifiedWritingFeedback(groq, proposed.raw, text, {
    weekNumber: week, wordRange: null, targetGrammar: grammar, targetLevel, prompt: PROMPT, weekGrammarCandidates: grammarCandidates.map((item) => item.span), targetWords: [],
  }, { proposalsComplete: !proposed.fallbackUsed && !proposed.incomplete });
  return {
    final: validated.correctedAvailable ? validated.corrected : text,
    shown: [...(validated.allCorrections ?? []), ...(validated.corrections ?? [])].map((item) => ({ before: item.original, after: item.corrected_sentence, reason: item.explanation })),
    raw: proposed.raw.corrections, unverified: Boolean(verification.unverified), decisions: verification.decisions ?? [], trace,
  };
}
