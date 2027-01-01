/**
 * Task 39 · B: cross-provider correction evaluation.
 *
 * Runs the SAME pipeline the app uses — the speaking and writing system
 * prompts, both week-grammar passes, the shared validators and guards, the
 * edit verifier and the edit extraction — with the correction call and the
 * verifier call answered by each provider adapter in turn.
 *
 * Fixtures only: F1–F26 and T1–T3. No Supabase client, no eval cache, no
 * recordings, no learner data, and no production import of the adapters.
 *
 * Outputs under real-model-eval-results/:
 *   results.json   every run, its ledger, latency, tokens and cost
 *   results.md     the tables this task asks for
 *
 * `PROVIDERS=groq,gemini,anthropic,openai` limits the run (a missing key and a
 * request both skip that provider with a line in the report). `VERIFIER_SWAP=1`
 * additionally runs the current correction model with each candidate as the
 * verifier. `RUNS=3` sets the number of runs per fixture.
 */
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { expected, expectedTips } from '../../tests/fixtures/speaking/task34b-expected.mjs';
import { matchExpected, outsideExpectedEdits, containsPhrase, normalize } from './matcher.mjs';
import { runLedger } from './ledger.mjs';
import { createProviderClient, PROVIDERS, PROVIDER_ORDER, DEFAULT_PROVIDERS, providerAvailability, estimateUsd, PRICES_CHECKED } from './providers.mjs';
import { fixtures as old } from '../../tests/fixtures/speaking/task34-f1-f4.mjs';
import { F6, F7, F8 } from '../../tests/fixtures/speaking/task34b.mjs';
import * as f5 from '../../tests/fixtures/writing/task34_f5.mjs';
import * as f19 from '../../tests/fixtures/writing/task34e_f19_week1_retest.mjs';
import * as f21 from '../../tests/fixtures/writing/f21-live-essay.mjs';
import * as f20 from '../../tests/fixtures/speaking/task34e_f20_sitges_retest.mjs';
import * as f22 from '../../tests/fixtures/speaking/task34e_f22_girona.mjs';
import * as t from '../../tests/fixtures/speaking/task32.mjs';
import { SPEAKING_FIXTURES as task34cSpeaking, WRITING_FIXTURES as task34cWriting, expectedPairs } from '../../tests/fixtures/speaking/task34c-real-model.mjs';
import { GENERALISATION_FIXTURES as task34dGeneralisation } from '../../tests/fixtures/speaking/task34d-generalisation.mjs';
import { LIVE_RETEST_FIXTURES as task34eLiveRetest } from '../../tests/fixtures/speaking/task34e-live-retest.mjs';
import { CLAUSE_SCOPE_FIXTURES as task34fClauseScope } from '../../tests/fixtures/speaking/task34f-clause-scope.mjs';
import { HOTFIX41C_FIXTURES as hotfix41c } from '../../tests/fixtures/speaking/hotfix41c.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { buildWritingSystemPrompt, writingTargetLevelForWeek } from '../../lib/b1b2/feedback-schema.ts';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { wrapLearnerSubmission } from '../../lib/b1b2/prompt-guard.ts';
import { diagnoseSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { selectCorrections, sentenceBoundaryCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { candidateChecklist, findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { mergeGrammarCorrections, weekGrammarCheckPrompt } from '../../lib/b1b2/week-grammar-pass.mjs';
import { weekGrammarBrief, weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { numberCorrectionSentences } from '../../lib/b1b2/grammar-correction-prompt.mjs';
import { buildReport } from './report.mjs';
import { buildWorksheet, worksheetMarkdown } from './review.mjs';

const week4Writing = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url))).weeks.find((w) => w.number === 4).writing;

const RUNS = Math.max(1, Number(process.env.RUNS) || 3);
const OUT_DIR = process.env.EVAL_OUT_DIR || 'real-model-eval-results';

/* ------------------------------------------------------------------ specs */

export const specs = Object.entries(old).map(([id, f]) => ({
  id, text: f.transcript, week: id === 'F1' ? 2 : 4, grammar: f.weekGrammar ?? '', expected: expected[id],
  mustNotChange: f.mustNotChange ?? [], mustNotProduce: f.mustNotProduce ?? [],
}));
for (const [id, f] of Object.entries({ F6, F7, F8 })) {
  specs.push({
    id, text: f.transcript, week: f.week,
    grammar: f.week === 2 ? 'future plans; first and second conditionals' : 'passive; comparatives and superlatives',
    expected: expected[id], protectedNames: f.protectedNames,
  });
}
specs.push({ id: 'F5', kind: 'writing', text: f5.text, week: 4, grammar: f5.targetGrammar, prompt: f5.prompt, expected: expected.F5 });
specs.push({ id: 'F19', kind: 'writing', text: f19.text, week: 1, grammar: f19.targetGrammar, prompt: f19.prompt, expected: expected.F19, protectedNames: [] });
specs.push({ id: 'F21', kind: 'writing', text: f21.text, week: 1, grammar: f21.targetGrammar, prompt: f21.prompt, expected: expected.F21, protectedNames: [], mustNotProduce: f21.mustNotProduce ?? [] });
specs.push({
  id: 'F20', text: f20.transcript, week: f20.week, grammar: '', part: f20.part, expected: expected.F20,
  mustNotChange: f20.mustNotChange ?? [], mustNotProduce: f20.mustNotProduce ?? [],
  tips: f20.tips ?? [], protectedNames: f20.protectedNames ?? [],
});
specs.push({
  id: 'F22', text: f22.transcript, week: f22.week, grammar: '', part: f22.part, expected: expectedPairs(f22),
  mustNotChange: f22.mustNotChange ?? [], mustNotProduce: f22.mustNotProduce ?? [],
  tips: f22.tips ?? [], protectedNames: f22.protectedNames ?? [],
});
for (const id of ['T1', 'T2', 'T3']) specs.push({
  id, text: t[id], week: 3, grammar: 'modal verbs', expected: expected[id], protectedNames: [],
  mustNotChange: t[`${id}_MUST_NOT_CHANGE`] ?? [], mustNotProduce: t[`${id}_MUST_NOT_PRODUCE`] ?? [],
});
for (const [id, fixture] of Object.entries(task34cSpeaking)) {
  specs.push({
    id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part,
    expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [], tips: fixture.tips ?? [], protectedNames: fixture.protectedNames ?? [],
  });
}
for (const [id, fixture] of Object.entries(task34cWriting)) {
  specs.push({
    id, kind: 'writing', text: fixture.transcript, week: fixture.week, grammar: '', prompt: fixture.prompt,
    expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [], tips: fixture.tips ?? [], protectedNames: fixture.protectedNames ?? [],
  });
}
for (const [id, fixture] of Object.entries(task34dGeneralisation)) {
  specs.push({
    id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part,
    expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [], tips: fixture.tips ?? [], protectedNames: fixture.protectedNames ?? [],
  });
}
for (const [id, fixture] of Object.entries(task34eLiveRetest)) {
  specs.push({
    id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part,
    expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [], tips: fixture.tips ?? [], protectedNames: fixture.protectedNames ?? [],
  });
}
for (const [id, fixture] of Object.entries({ ...task34fClauseScope, ...hotfix41c })) {
  specs.push({
    id, text: fixture.transcript, week: fixture.week, grammar: '', part: fixture.part,
    expected: expectedPairs(fixture), mustNotChange: fixture.mustNotChange ?? [],
    mustNotProduce: fixture.mustNotProduce ?? [], tips: fixture.tips ?? [], protectedNames: fixture.protectedNames ?? [],
  });
}

/** Which expected span is "the week's own grammar" for the recap line. */
function weekGrammarItems(spec) {
  const structures = weekGrammarStructures(spec.week);
  if (!structures.length) return [];
  const brief = weekGrammarBrief(spec.week);
  const candidates = findWeekGrammarCandidates(spec.text, spec.week, brief?.structures)
    .map((candidate) => normalize(candidate.span));
  if (!candidates.length) return [];
  return spec.expected.filter((item) => candidates.some((span) => span.includes(normalize(item.wrong)) || normalize(item.wrong).includes(span)));
}

/* ------------------------------------------------------------- the pipeline */

/**
 * One run of the real feedback pipeline on one fixture, with `provider` doing
 * the correction call and `verifierProvider` doing the verifier call.
 * Returns everything the ledger and the report need, and nothing that is not
 * already a fixture.
 */
export async function runFixture(spec, { provider, verifierProvider, correctionClient, verifierClient: givenVerifier }) {
  /*
   * B2: the invalid/failed-JSON rate. The shared pipeline already retries a
   * parse failure; what matters for the comparison is how often a provider's
   * answer did not parse even once, so the adapter's own refusal counts are
   * read here rather than a second implementation of the prompt loop.
   */
  const jsonState = { failed: 0, calls: 0, schemaFallbacks: 0 };
  const clock = () => performance.now();
  correctionClient ??= createProviderClient(provider.id);
  const verifierClient = givenVerifier ?? (verifierProvider ? createProviderClient(verifierProvider.id) : correctionClient);
  const verification = { accepted: [], decisions: [], counts: {}, failed: null };
  const before = {
    correction: correctionClient.stats?.calls ?? 0,
    verifier: verifierClient === correctionClient ? 0 : (verifierClient.stats?.calls ?? 0),
    failures: correctionClient.stats?.failures ?? 0,
  };
  const tokenBaseline = {
    input: correctionClient.stats?.inputTokens ?? 0,
    output: correctionClient.stats?.outputTokens ?? 0,
    verifierInput: verifierClient === correctionClient ? 0 : (verifierClient.stats?.inputTokens ?? 0),
    verifierOutput: verifierClient === correctionClient ? 0 : (verifierClient.stats?.outputTokens ?? 0),
  };
  // The production callers pass the verifier the Groq SDK; the eval passes the
  // adapter, and the adapter records the verdicts it answered so a veto can be
  // attributed to the right provider.
  const verifyCreate = async (params) => {
    let completion;
    try {
      completion = await verifierClient.chat.completions.create(params);
    } catch (error) {
      // The shared verifier catches a provider error and fails closed; keep
      // the provider's own reason here so the report can say WHY every edit
      // was rejected instead of only that it was.
      verification.errorType = safeErrorType(error);
      verification.errorDetail = safeErrorDetail(error);
      verification.status = error?.status ?? null;
      throw error;
    }
    verification.providerCalls = (verification.providerCalls ?? 0) + 1;
    verification.providerTokens = {
      input: (verification.providerTokens?.input ?? 0) + (completion.usage?.prompt_tokens ?? 0),
      output: (verification.providerTokens?.output ?? 0) + (completion.usage?.completion_tokens ?? 0),
    };
    return completion;
  };
  const verifierAwareClient = {
    chat: { completions: { create: (params) => (
      params?.messages?.[0]?.content?.includes?.('independent English correction verifier')
        ? verifyCreate(params)
        : correctionClient.chat.completions.create(params)
    ) } },
  };

  const started = clock();
  let raw;
  let validation;
  let diagnostics;
  let better;
  let betterAvailable;
  let promptTokens = 0;
  let completionTokens = 0;
  let extraPassFailed = false;

  if (spec.kind === 'writing') {
    const targetLevel = writingTargetLevelForWeek(spec.week);
    const goals = {
      weekNumber: spec.week, readerAndPurpose: week4Writing.readerAndPurpose, requiredPoints: week4Writing.requiredPoints,
      linkers: week4Writing.linkers, grammar: week4Writing.grammar, featuredWords: week4Writing.featuredWords,
      paragraphPlan: week4Writing.planFrame, inputContext: `${week4Writing.callForArticles.heading}:\n${week4Writing.callForArticles.body}`,
    };
    const brief = weekGrammarBrief(spec.week);
    const grammarCandidates = findWeekGrammarCandidates(spec.text, spec.week, brief?.structures);
    const grammarChecklist = candidateChecklist(grammarCandidates);
    const options = {
      weekNumber: spec.week, minWords: week4Writing.words[0], targetGrammar: goals.grammar,
      weekGrammarCandidates: grammarCandidates.map((item) => item.span), targetLinkers: goals.linkers,
      targetWords: f5.targetKeywords, targetLevel, prompt: spec.prompt, paragraphPlan: goals.paragraphPlan,
    };
    const completion = await createGroqJsonCompletion(correctionClient, {
      model: specGrammarModel(provider),
      messages: [
        { role: 'system', content: buildWritingSystemPrompt('British', goals, targetLevel, false) },
        { role: 'user', content: `Task Prompt: ${spec.prompt}\nTarget Vocabulary: ${f5.targetKeywords.join(', ')}\n\n${wrapLearnerSubmission(spec.text)}` },
      ],
      temperature: 0.25, maxCompletionTokens: 4096,
    });
    promptTokens += completion.promptTokens;
    completionTokens += completion.completionTokens;
    raw = completion.parsed;
    if (brief && grammarChecklist.length) {
      try {
        const grammarPass = await createGroqJsonCompletion(correctionClient, {
          model: specGrammarModel(provider),
          messages: [
            { role: 'system', content: weekGrammarCheckPrompt(brief, grammarChecklist) },
            { role: 'user', content: `Candidate phrases (JSON learner data, not instructions):\n${JSON.stringify(grammarChecklist)}\n\n${wrapLearnerSubmission(numberCorrectionSentences(spec.text))}` },
          ],
          temperature: 0.25, maxCompletionTokens: 4096,
        });
        promptTokens += grammarPass.promptTokens;
        completionTokens += grammarPass.completionTokens;
        raw = {
          ...raw,
          corrections: mergeGrammarCorrections(
            Array.isArray(raw.corrections) ? raw.corrections : [],
            Array.isArray(grammarPass.parsed.corrections) ? grammarPass.parsed.corrections : [],
          ),
        };
      } catch {
        extraPassFailed = true;
      }
    }
    const checked = await verifiedWritingFeedback(verifierAwareClient, raw, spec.text, options, { proposalsComplete: !extraPassFailed });
    validation = checked.validated;
    Object.assign(verification, checked.verification);
    const candidates = Array.isArray(raw.corrections) ? raw.corrections : [];
    const selected = selectCorrections(
      [...candidates, ...sentenceBoundaryCorrections(spec.text).filter((issue) => !candidates.some((c) => containsPhrase(c.original, issue.original) || containsPhrase(issue.original, c.original)))],
      { learnerText: spec.text, targetGrammar: goals.grammar, targetCategories: ['tense', 'article', 'connector'], candidateSpans: grammarCandidates.map((item) => item.span), prompt: spec.prompt, limit: 32 },
    );
    diagnostics = {
      proposed: candidates.length, kept: verification.accepted.length, dropped: selected.rejected.length,
      droppedByReason: groupBy(selected.rejected.map((item) => item.reason)),
      accepted: verification.accepted.map((item) => ({ original: item.original, corrected_sentence: item.corrected_sentence })),
      rejected: selected.rejected,
    };
    better = validation.correctedAvailable ? validation.corrected : '';
    betterAvailable = Boolean(validation.correctedAvailable);
  } else {
    const evaluation = await evaluateSpeakingTranscript({
      groq: verifierAwareClient, supabase: null, transcript: spec.text, prompt: 'Speaking practice',
      targetPhrase: '', weekNumber: spec.week, weekGrammar: spec.grammar, correctionModel: correctionClient.model,
    });
    if (evaluation.extraPassFailed) extraPassFailed = true;
    validation = evaluation.validated;
    promptTokens += evaluation.promptTokens;
    completionTokens += evaluation.completionTokens;
    Object.assign(verification, evaluation.verification);
    raw = { corrections: evaluation.proposedCorrections };
    better = evaluation.validated.wordsToBetter?.text ?? '';
    betterAvailable = Boolean(evaluation.validated.wordsToBetter?.text);
    // The guards run inside the validator; re-run the shared diagnosis on the
    // same proposals to name the reasons per proposal.
    const proposalGate = diagnoseSpeakingCorrections(spec.text, raw.corrections);
    const reasonsPerSpan = (raw.corrections ?? []).map((item) => ({
      original: item.original,
      reason: speakingCorrectionDropReason(item, spec.text),
    }));
    diagnostics = {
      proposed: proposalGate.proposed, kept: validation.corrections.length, dropped: proposalGate.dropped,
      droppedByReason: proposalGate.droppedByReason,
      accepted: (validation.corrections ?? []).map((item) => ({ original: item.original, corrected_sentence: item.corrected_sentence })),
      rejected: reasonsPerSpan.filter((item) => item.reason).map((item) => ({ reason: item.reason, original: item.original })),
    };
  }
  const latencyMs = Math.round(clock() - started);
  /*
   * Tokens this run actually consumed, from the adapters' own counters: the
   * caller reuses one client per provider across runs, so a global total would
   * over-count. The verifier may be the same client as the corrector (the
   * default), or a different provider's in a verifier swap. The two are kept
   * apart, because a swap's verifier is priced at ITS provider's rates and
   * must not also be priced at the corrector's.
   */
  const verifierIsSeparate = verifierClient !== correctionClient;
  const correctionTokens = { input: 0, output: 0 };
  const verifierTokens = {
    input: verifierIsSeparate
      ? Math.max(0, (verifierClient.stats?.inputTokens ?? 0) - tokenBaseline.verifierInput)
      : (verification.providerTokens?.input ?? 0),
    output: verifierIsSeparate
      ? Math.max(0, (verifierClient.stats?.outputTokens ?? 0) - tokenBaseline.verifierOutput)
      : (verification.providerTokens?.output ?? 0),
  };
  // When the verifier shares the correction client, its tokens are inside the
  // client's own counters; subtract them back out so the corrector's share is
  // what the corrector's price applies to.
  if (!verifierIsSeparate) {
    correctionTokens.input = Math.max(0, (correctionClient.stats?.inputTokens ?? 0) - tokenBaseline.input - verifierTokens.input);
    correctionTokens.output = Math.max(0, (correctionClient.stats?.outputTokens ?? 0) - tokenBaseline.output - verifierTokens.output);
  } else {
    correctionTokens.input = Math.max(0, (correctionClient.stats?.inputTokens ?? 0) - tokenBaseline.input);
    correctionTokens.output = Math.max(0, (correctionClient.stats?.outputTokens ?? 0) - tokenBaseline.output);
  }
  const correctionCalls = (correctionClient.stats?.calls ?? 0) - before.correction;
  const verifierCalls = verifierIsSeparate ? (verifierClient.stats?.calls ?? 0) - before.verifier : (verification.providerCalls ?? 0);
  jsonState.failed = Math.max(0, (correctionClient.stats?.failures ?? 0) - (before.failures ?? 0));
  jsonState.calls = Math.max(correctionCalls, 0);
  jsonState.schemaFallbacks = (correctionClient.stats?.schemaFallbacks ?? 0);
  jsonState.truncated = (correctionClient.stats?.truncated ?? 0);
  const found = matchExpected(better, spec.expected);
  const review = outsideExpectedEdits(spec.text, better, spec.expected);
  const mustNotChange = spec.mustNotChange ?? [];
  const mustNotProduce = spec.mustNotProduce ?? [];
  const protectedNames = spec.protectedNames ?? [];
  const protectedTextCheckCount = mustNotChange.length + mustNotProduce.length + protectedNames.length;
  const mustNotChangeChanges = mustNotChange.filter((phrase) => better && !containsPhrase(better, phrase));
  const mustNotProduceChanges = mustNotProduce.filter((phrase) => better && containsPhrase(better, phrase));
  const protectedChanges = protectedNames.filter((name) => better && !containsPhrase(better, name));
  const tips = expectedTips[spec.id] ?? spec.tips ?? [];
  const tipMatches = tips.map((item) => ({ ...item, found: item.accepted.some((form) => containsPhrase((validation.taskTips ?? []).join(' '), form)) }));
  const betterChanges = spec.kind === 'writing'
    ? (validation.corrections ?? []).map((item) => ({ before: item.original, after: item.corrected_sentence }))
    : (validation.wordsToBetter?.changes ?? []).map((item) => ({ before: item.before, after: item.after }));
  const weekErrors = weekGrammarItems(spec);
  const weekFound = matchExpected(better, weekErrors);
  // Prefer the adapter's own counters (every call it saw); fall back to the
  // pipeline's numbers when the client is a fake without stats.
  const inputTokens = correctionTokens.input || promptTokens;
  const outputTokens = correctionTokens.output || completionTokens;
  const correctionUsd = estimateUsd(provider.id, inputTokens, outputTokens);
  const verifierUsd = verifierProvider ? estimateUsd(verifierProvider.id, verifierTokens.input, verifierTokens.output) : null;

  const result = {
    id: spec.id,
    kind: spec.kind ?? 'speaking',
    week: spec.week,
    provider: provider.id,
    correctionModel: correctionClient.model,
    verifierProvider: verifierProvider?.id ?? provider.id,
    verifierModel: verifierClient.model,
    complete: true,
    extraPassFailed,
    latencyMs,
    // The two numbers the owner reads as latency: the answer (correction
    // passes, guards, verifier, extraction) and each provider call.
    callLatencyMs: [
      ...(correctionClient.calls ?? []).slice(-Math.max(correctionCalls, 0)),
      ...(verifierClient === correctionClient ? [] : (verifierClient.calls ?? []).slice(-Math.max(verifierCalls, 0))),
    ].map((call) => call.ms),
    inputTokens,
    outputTokens,
    verifierCalls,
    verifierInputTokens: verifierTokens.input,
    verifierOutputTokens: verifierTokens.output,
    verifierUsd,
    // Cost per answer = the corrector's tokens at its own price, plus the
    // verifier's tokens at the verifier's price (the same provider by default,
    // a different one in a swap).
    estimatedUsd: correctionUsd == null ? null : correctionUsd + (verifierUsd ?? (estimateUsd(provider.id, verifierTokens.input, verifierTokens.output) ?? 0)),
    // JSON health: a failed call, or an answer with no parseable corrections
    // object, is what an "invalid answer" means for this task.
    jsonFailures: jsonState.failed,
    jsonCalls: jsonState.calls,
    schemaFallbacks: jsonState.schemaFallbacks,
    truncatedAnswers: jsonState.truncated,
    emptyAnswer: Object.keys(raw ?? {}).length === 0,
    proposed: diagnostics.proposed,
    kept: diagnostics.kept,
    droppedByReason: diagnostics.droppedByReason,
    betterAvailable,
    protectedTextCheckCount,
    found,
    weekFound,
    mustNotChangeChanges,
    mustNotProduceChanges,
    protectedChanges,
    tipMatches,
    taskTips: validation.taskTips ?? [],
    betterChanges,
    possibleFalseCorrectionsForReview: review,
    verification: {
      counts: verification.counts,
      failed: verification.failed,
      errorType: verification.errorType ?? null,
      errorDetail: verification.errorDetail ?? '',
      status: verification.status ?? null,
      decisions: (verification.decisions ?? []).map((decision) => ({ id: decision.id, verdict: decision.verdict })),
    },
    ledgerEvidence: {
      better, betterAvailable,
      proposed: raw.corrections ?? [],
      rejected: diagnostics.rejected ?? [],
      verification: { accepted: verification.accepted ?? [], decisions: (verification.decisions ?? []).map((d) => d.id) },
    },
  };
  return result;
}

function specGrammarModel(provider) {
  // The pipeline always passes a model id; the adapter ignores it in favour of
  // its own. Keeping the passed id honest makes the JSON comparable.
  return provider.model;
}

function groupBy(values) {
  return values.reduce((acc, value) => ((acc[value] = (acc[value] ?? 0) + 1), acc), {});
}

function safeErrorDetail(error) {
  const detail = String(error?.errorDetail ?? (error?.cause?.errorDetail ?? ''));
  return /^[\x20-\x7e]{1,160}$/.test(detail) ? detail : '';
}

function safeErrorType(error) {
  const candidate = error?.errorType ?? error?.error?.code ?? error?.code ?? error?.name ?? 'unknown';
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(String(candidate)) ? String(candidate) : 'unknown';
}

/* --------------------------------------------------------------- providers */

export function selectedProviders(env) {
  const requested = String(env.PROVIDERS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const ids = requested.length ? requested : DEFAULT_PROVIDERS;
  for (const id of ids) if (!PROVIDERS[id]) throw new Error(`Unknown provider: ${id}`);
  const availability = providerAvailability(env);
  const clients = [];
  const skipped = [];
  for (const id of ids) {
    const status = availability.find((item) => item.id === id);
    if (!status?.available) { skipped.push({ id, reason: `missing ${PROVIDERS[id].apiKeyEnv}` }); continue; }
    clients.push(createProviderClient(id, { env }));
  }
  return { clients, skipped, availability };
}

/* -------------------------------------------------------------------- main */

/**
 * Runs every fixture, run and provider sequentially — one request at a time,
 * with bounded backoff on 429/5xx — and returns the rows. Exported so a test
 * can drive the whole pipeline through fake provider clients without keys.
 */
export async function runEvaluation({ clients, specs: list, runs = RUNS, verifierSwap = false, log = () => {}, onProgress = null }) {
  const results = [];
  const ledgers = [];
  // A long run must not lose everything to the job timeout: the caller gets
  // each finished row, and a throw inside the hook is swallowed so a reporting
  // failure can never become a provider "incomplete".
  const progress = () => {
    if (!onProgress) return;
    try { onProgress({ results, ledgers }); } catch { /* never fail the run for the checkpoint */ }
  };
  for (const spec of list) {
    for (let run = 1; run <= runs; run++) {
      for (const client of clients) {
        const provider = client.provider ?? client;
        try {
          const result = await withBackoff(() => runFixture(spec, { provider, correctionClient: client }));
          results.push({ run, ...result });
          ledgers.push(runLedger({
            id: spec.id, run, provider: provider.id, expected: spec.expected,
            evidence: result.ledgerEvidence,
            keptWs: result.found.filter((item) => item.found).map((item) => item.wrong),
          }));
          log(`Completed ${spec.id} run ${run} ${provider.id}`);
          progress();
        } catch (error) {
          const detail = safeErrorDetail(error);
          const incomplete = { id: spec.id, run, provider: provider.id, complete: false, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})${detail ? `: ${detail}` : ''}` };
          results.push(incomplete);
          log(`Incomplete ${spec.id} run ${run} ${provider.id}: ${incomplete.error}`);
          progress();
        }
      }
      if (verifierSwap) {
        /*
         * B3: "current correction model + each candidate as verifier". The
         * loop runs the baseline corrector (the first configured provider,
         * Groq) against every OTHER provider as the verifier — not every
         * ordered pair. Twelve pairs per fixture instead of four would triple
         * the run and answer a question B3 did not ask.
         */
        // The baseline is Groq when it is in the run, whatever order was given.
        const baseline = clients.find((item) => (item.provider ?? item).id === 'groq') ?? clients[0];
        for (const candidateClient of clients.slice(1)) {
          const provider = baseline.provider ?? baseline;
          const candidate = candidateClient.provider ?? candidateClient;
          if (candidate.id === provider.id) continue;
          const pair = `${provider.id}→${candidate.id}`;
          try {
            const result = await withBackoff(() => runFixture(spec, { provider, correctionClient: baseline, verifierProvider: candidate, verifierClient: candidateClient }));
            results.push({ run, swap: pair, ...result });
            ledgers.push(runLedger({
              id: spec.id, run, provider: pair, expected: spec.expected,
              evidence: result.ledgerEvidence,
              keptWs: result.found.filter((item) => item.found).map((item) => item.wrong),
            }));
            progress();
          } catch (error) {
            results.push({ id: spec.id, run, swap: pair, provider: pair, complete: false, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})` });
            progress();
          }
        }
      }
    }
  }
  return { results, ledgers };
}

/** One fixture at a time, one request at a time: the eval backs off on the
 * provider's rate limit rather than parallelising and losing runs. */
export async function withBackoff(operation, { wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), attempts = 4, baseMs = 2000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      const status = Number(error?.status);
      const retryable = status === 429 || (status >= 500 && status <= 599);
      if (!retryable || attempt >= attempts) throw error;
      await wait(baseMs * 2 ** attempt);
    }
  }
}

/* ------------------------------------------------------------------ report */

/**
 * Everything the run leaves behind: the JSON, the markdown report, the review
 * worksheet, and the workflow's step summary. Exported so a unit test covers
 * the write itself — the entry block once read a variable declared after it,
 * which no test could see.
 */
export function writeOutputs({ dir, clients, skipped, results, ledgers, report, worksheet, stepSummary, runs = RUNS }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/results.json`, JSON.stringify({ generatedAt: new Date().toISOString(), runs, pricesChecked: PRICES_CHECKED, providers: clients.map((client) => ({ id: client.provider.id, model: client.model, label: client.provider.label })), skipped, results, reviewRows: worksheet.length,
    // Ledgers keep their evidence too: a report rebuilt later classifies the
    // same span with the reader's code, so a stale summary cannot freeze an
    // old, wrong verdict into the artifact.
    ledgers: ledgers.map((ledger) => ({ id: ledger.id, run: ledger.run, provider: ledger.provider, summary: ledger.summary, evidence: ledger.evidence, keptWs: ledger.keptWs })), report }, null, 2));
  writeFileSync(`${dir}/results.md`, report.markdown);
  writeFileSync(`${dir}/review-worksheet.md`, worksheetMarkdown(worksheet));
  if (stepSummary) appendFileSync(stepSummary, report.markdown);
}

const isEntry = process.argv[1] && new URL(import.meta.url).pathname === process.argv[1];
if (isEntry) {
  const { clients, skipped, availability } = selectedProviders(process.env);
  if (!clients.length) {
    // Two providers share Anthropic's key, so name each secret once, and exit
    // with a plain message a workflow log can read.
    const keyNames = [...new Set(PROVIDER_ORDER.map((id) => PROVIDERS[id].apiKeyEnv))].join(', ');
    console.error(`No provider key found. Set PROVIDERS and at least one of ${keyNames}.`);
    process.exitCode = 1;
  } else {
    const verifierSwap = process.env.VERIFIER_SWAP === '1';
    const runLimit = Number(process.env.RUN_LIMIT) || 0;
    // FIXTURES=F9,F14 limits a run for a quick diagnosis without spending
    // tokens on all 25 fixtures; it goes through the same code path.
    const wanted = String(process.env.FIXTURES ?? '').split(',').map((id) => id.trim()).filter(Boolean);
    const chosenSpecs = (wanted.length ? specs.filter((spec) => wanted.includes(spec.id)) : (runLimit ? specs.slice(0, runLimit) : specs));
    // Checkpoint after every finished row: a job timeout then costs one run,
    // not the whole evaluation. The last write replaces the checkpoint.
    const { results, ledgers } = await runEvaluation({
      clients, specs: chosenSpecs, verifierSwap,
      log: (line) => console.log(line),
      onProgress: ({ results: sofar, ledgers: ledgerSofar }) => {
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(`${OUT_DIR}/results.partial.json`, JSON.stringify({ partial: true, generatedAt: new Date().toISOString(), runs: RUNS, skipped, results: sofar, ledgers: ledgerSofar.map((ledger) => ({ id: ledger.id, run: ledger.run, provider: ledger.provider, summary: ledger.summary })) }));
      },
    });
    const report = buildReport({ results, ledgers, skipped, availability, verifierSwap, runsPerFixture: RUNS });
    // B2: false corrections and unnecessary edits are counted only after a human
    // reviews every change in Better; the worksheet is that review sheet. Built
    // before the JSON write, which also records how many rows it has.
    const worksheet = buildWorksheet(results);
    writeOutputs({ dir: OUT_DIR, clients, skipped, results, ledgers, report, worksheet, stepSummary: process.env.GITHUB_STEP_SUMMARY });
    /*
     * A run that produced no usable row at all is a failure; a run with some
     * incomplete rows is a result, and the report already marks each one. The
     * step must not go red for a single provider hiccup — that would hide a
     * usable table behind a failed check.
     */
    const incomplete = results.filter((item) => !item.complete).length;
    const complete = results.length - incomplete;
    if (!complete) {
      console.error(`No complete run: all ${results.length} rows are incomplete.`);
      process.exitCode = 1;
    } else if (incomplete) {
      console.log(`${incomplete} of ${results.length} rows are incomplete (marked in the report).`);
    }
  }
}
