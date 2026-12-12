#!/usr/bin/env node
/** Fixture-only evaluation. No Supabase client, cache, recordings or learner data. */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import Groq from 'groq-sdk';
import { performance } from 'node:perf_hooks';
import { expected, expectedTips } from '../../tests/fixtures/speaking/task34b-expected.mjs';
import { matchExpected, outsideExpectedEdits, containsPhrase } from './matcher.mjs';
import { pacedCompletion } from './rate-limit.mjs';
import { fixtures as old } from '../../tests/fixtures/speaking/task34-f1-f4.mjs';
import { F6, F7, F8 } from '../../tests/fixtures/speaking/task34b.mjs';
import * as f5 from '../../tests/fixtures/writing/task34_f5.mjs';
import * as t from '../../tests/fixtures/speaking/task32.mjs';
import { part3QualityFixture } from '../../tests/fixtures/speaking/part3-quality.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { buildWritingSystemPrompt, writingTargetLevelForWeek } from '../../lib/b1b2/feedback-schema.ts';
import { createGroqJsonCompletion } from '../../lib/b1b2/groq-json.ts';
import { readFileSync } from 'node:fs';
const week4Writing = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url))).weeks.find(w => w.number === 4).writing;
import { wrapLearnerSubmission } from '../../lib/b1b2/prompt-guard.ts';
import { diagnoseSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { selectCorrections, sentenceBoundaryCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { requestPartnerCompletion, requestPartnerWithFallback, PARTNER_MODEL } from '../../lib/b1b2/partner-completion.mjs';
import { agreementReply, isAgreementSummary, recastPartnerReply } from '../../lib/b1b2/part3-partner-behaviour.mjs';
import { safeChatReply } from '../../lib/b1b2/chat-language.mjs';
import { helpfulPart3Fallback, isGenericPart3Fallback, part3RetryInstruction, shouldRetryPart3Fallback } from '../../lib/b1b2/part3-feedback.mjs';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const requestTimes = [];
const pacing = pacedCompletion(async params => {
  const start = performance.now();
  try { return await sdk.chat.completions.create(params); }
  finally { requestTimes.push({ model: params.model, ms: performance.now() - start }); }
});
const client = { chat: { completions: { create: pacing.call } } };
const model = 'openai/gpt-oss-120b';
const partnerModel = process.env.PARTNER_MODEL || PARTNER_MODEL;
const comparePartners = process.env.PART3_COMPARE_ONLY === '1';
const specs = Object.entries(old).map(([id, f]) => ({ id, text: f.transcript, week: id === 'F1' ? 2 : 4, grammar: f.weekGrammar ?? '', expected: expected[id] }));
for (const [id, f] of Object.entries({ F6, F7, F8 })) specs.push({ id, text: f.transcript, week: f.week, grammar: f.week === 2 ? 'future plans; first and second conditionals' : 'passive; comparatives and superlatives', expected: expected[id], protectedNames: f.protectedNames });
specs.push({ id: 'F5', kind: 'writing', text: f5.text, week: 4, grammar: f5.targetGrammar, prompt: f5.prompt, expected: expected.F5 });
for (const id of ['T1', 'T2', 'T3']) specs.push({ id, text: t[id], week: 3, grammar: 'modal verbs', expected: expected[id], protectedNames: [] });
const normalized = s => String(s ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
const includes = (text, part) => normalized(text).includes(normalized(part));
const safeErrorType = error => {
  const candidate = error?.errorType ?? error?.error?.code ?? error?.error?.error?.code ?? error?.code ?? error?.name ?? 'unknown';
  return /^[a-zA-Z0-9_.-]{1,80}$/.test(String(candidate)) ? String(candidate) : 'unknown';
};
const group = reasons => reasons.reduce((a, r) => ((a[r] = (a[r] ?? 0) + 1), a), {});

async function feedback(spec) {
  let raw;
  let validation;
  let diagnostics;
  let fallbackUsed = false;
  let verification;
  if (spec.kind === 'writing') {
    const targetLevel = writingTargetLevelForWeek(spec.week);
    const goals = { weekNumber: spec.week, readerAndPurpose: week4Writing.readerAndPurpose, requiredPoints: week4Writing.requiredPoints, linkers: week4Writing.linkers, grammar: week4Writing.grammar, featuredWords: week4Writing.featuredWords, paragraphPlan: week4Writing.planFrame, inputContext: `${week4Writing.callForArticles.heading}:\n${week4Writing.callForArticles.body}` };
    const options = { weekNumber: spec.week, minWords: week4Writing.words[0], targetGrammar: goals.grammar, targetLinkers: goals.linkers, targetWords: f5.targetKeywords, targetLevel, prompt: spec.prompt, paragraphPlan: goals.paragraphPlan };
    const completion = await createGroqJsonCompletion(client, { model, fallbackModel: 'openai/gpt-oss-20b', messages: [
      { role: 'system', content: buildWritingSystemPrompt('British', goals, targetLevel, false) },
      { role: 'user', content: `Task Prompt: ${spec.prompt}\nTarget Vocabulary: ${f5.targetKeywords.join(', ')}\n\n${wrapLearnerSubmission(spec.text)}` },
    ], temperature: 0.25, maxCompletionTokens: 4096 });
    fallbackUsed = Boolean(completion.fallbackUsed);
    raw = completion.parsed;
    const checked = await verifiedWritingFeedback(client, raw, spec.text, options);
    validation = checked.validated;
    verification = checked.verification;
    const candidates = Array.isArray(raw.corrections) ? raw.corrections : [];
    const selected = selectCorrections([...candidates, ...sentenceBoundaryCorrections(spec.text).filter(issue => !candidates.some(c => includes(c.original, issue.original) || includes(issue.original, c.original)))], { learnerText: spec.text, targetGrammar: goals.grammar, targetCategories: ['tense', 'article', 'connector'], prompt: spec.prompt, limit: 32 });
    diagnostics = { proposed: candidates.length, kept: verification.accepted.length, dropped: selected.rejected.length, droppedByReason: group(selected.rejected.map(x => x.reason)), accepted: verification.accepted, rejected: selected.rejected };
  } else {
    const evaluation = await evaluateSpeakingTranscript({ groq: client, supabase: null, transcript: spec.text, prompt: 'Speaking practice', targetPhrase: '', weekNumber: spec.week, weekGrammar: spec.grammar });
    if (evaluation.extraPassFailed) throw Object.assign(new Error('Speaking extra pass incomplete'), { errorType: evaluation.extraPassFailureReason ?? 'extra_pass_unknown' });
    fallbackUsed = Boolean(evaluation.fallbackUsed);
    raw = { corrections: evaluation.proposedCorrections };
    validation = evaluation.validated;
    verification = evaluation.verification;
    const proposalGate = diagnoseSpeakingCorrections(spec.text, raw.corrections);
    diagnostics = { ...proposalGate, proposalGateKept: proposalGate.kept, kept: validation.corrections.length, accepted: validation.corrections };
  }
  const better = spec.kind === 'writing' ? (validation.correctedAvailable ? validation.corrected : '') : validation.wordsToBetter?.text ?? '';
  const found = matchExpected(better, spec.expected);
  const review = outsideExpectedEdits(spec.text, better, spec.expected);
  const protectedChanges = (spec.protectedNames ?? []).filter(name => better && !containsPhrase(better, name));
  const tipMatches = (expectedTips[spec.id] ?? []).map(item => ({ ...item, found: item.accepted.some(form => containsPhrase((validation.taskTips ?? []).join(' '), form)) }));
  return { id: spec.id, fallbackUsed, verification: { counts: verification.counts, failed: verification.failed }, tipMatches, taskTips: validation.taskTips ?? [], proposed: diagnostics.proposed, kept: diagnostics.kept, dropped: diagnostics.dropped, droppedByReason: diagnostics.droppedByReason, found, better, betterAvailable: Boolean(better), possibleFalseCorrectionsForReview: review, protectedChanges, rawCorrections: raw.corrections ?? [], validatedCorrections: validation.corrections, diagnostics };
}

const conversationScripts = [
  part3QualityFixture.learnerTurns,
  ['Which option would you choose and why?', 'I prefer the museum because it is indoors.', 'The beach would be more relaxing, what do you think?', 'I disagree because the weather may be bad.', 'What about the historic town?', 'Can we compare it with the coastal walk?', 'Shall we choose the museum?', "Yes, let's agree on the museum."],
  ['What do you think of the beach?', 'I like the street market because we can eat together.', 'The museum may be too quiet.', 'I disagree, the coastal walk is more enjoyable.', 'Would the historic town suit the group?', 'Which would you choose?', 'We should decide together now.', "Yes, let's agree on the beach."],
];
async function conversation(turns, index, selectedModel = partnerModel) {
  const timeOffset = requestTimes.length;
  const options = part3QualityFixture.options, decisionTask = 'Agree on one.';
  const system = buildPartnerSystemPrompt({ week: 2, scenario: 'Choose a day trip for a group.', targetPhrase: "I think · That's a good point, but · So, shall we go with", discussOptions: options, discussDecision: decisionTask });
  const history = [];
  let partnerFallbacks = 0;
  for (const transcript of turns) {
    const promptMessages = [...history.map(m => ({ role: m.role, content: m.role === 'assistant' ? m.content : wrapLearnerSubmission(m.content) })), { role: 'user', content: wrapLearnerSubmission(transcript) }];
    const complete = async content => {
      const params = { model: selectedModel, messages: [{ role: 'system', content }, ...promptMessages], temperature: 0.65, max_completion_tokens: 1024, reasoning_effort: 'low', include_reasoning: false };
      if (comparePartners) return requestPartnerCompletion(client.chat.completions.create, params);
      const result = await requestPartnerWithFallback(client.chat.completions.create, params);
      if (result.fallbackUsed) partnerFallbacks++;
      return result.completion;
    };
    let completion = await complete(system);
    const agreed = agreementReply({ transcript, messages: history, options, decisionTask });
    const recast = recastPartnerReply({ transcript, options });
    let reply = safeChatReply(agreed || recast || completion.choices[0]?.message?.content, 2);
    if (!agreed && !recast && shouldRetryPart3Fallback({ reply, learnerTurn: transcript, history })) {
      completion = await complete(`${system}\n\n${part3RetryInstruction({ learnerTurn: transcript, options, history })}`);
      reply = safeChatReply(completion.choices[0]?.message?.content, 2);
      if (isGenericPart3Fallback(reply)) reply = safeChatReply(helpfulPart3Fallback({ learnerTurn: transcript, options, history }), 2);
    }
    if (!agreed && isAgreementSummary(reply)) reply = safeChatReply(helpfulPart3Fallback({ learnerTurn: transcript, options, history }), 2);
    history.push({ role: 'user', content: transcript }, { role: 'assistant', content: reply });
  }
  const replies = history.filter(x => x.role === 'assistant').map(x => x.content);
  const final = replies.at(-1) ?? '';
  return { id: `Part3-${index + 1}`, partnerModel: selectedModel, partnerFallbacks, latencyMs: requestTimes.slice(timeOffset).map(x => Math.round(x.ms)), history, checks: { clarificationAtMostOnce: replies.filter(x => /could you tell me a little more/i.test(x)).length <= 1, disagreement: replies.some(x => /\bbut\b/i.test(x)), decision: replies.some(x => /shall we|let'?s (?:choose|go|agree)/i.test(x)), endedAfterAgreement: /finish and get feedback/i.test(final) && !final.includes('?'), answersQuestions: 'manual review required' } };
}

const requested = new Set(String(process.env.EVAL_FIXTURES ?? '').split(',').map(value => value.trim()).filter(Boolean));
if ([...requested].some(id => !specs.some(spec => spec.id === id))) throw new Error('Unknown evaluation fixture');
const results = [];
for (const spec of specs.filter(item => !comparePartners && (!requested.size || requested.has(item.id)))) for (let run = 1; run <= 3; run++) {
  const before = { ...pacing.stats };
  try { results.push({ run, ...await feedback(spec) }); }
  catch (error) { results.push({ id: spec.id, run, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})` }); }
  results.at(-1).calls = Object.fromEntries(Object.keys(before).map(key => [key, pacing.stats[key] - before[key]]));
  console.log(`Completed ${spec.id} run ${run}`);
}
for (const partner of (comparePartners ? ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'] : [partnerModel])) for (let i = 0; !requested.size && i < conversationScripts.length; i++) for (let run = 1; run <= 3; run++) {
  const before = { ...pacing.stats };
  try { results.push({ run, ...await conversation(conversationScripts[i], i, partner) }); }
  catch (error) { results.push({ id: `Part3-${i + 1}`, partnerModel: partner, run, error: `incomplete (type ${safeErrorType(error)}, status ${error?.status ?? 'none'})` }); }
  results.at(-1).calls = Object.fromEntries(Object.keys(before).map(key => [key, pacing.stats[key] - before[key]]));
  console.log(`Completed Part3-${i + 1} run ${run}`);
}
const lines = ['# Real-model fixture evaluation', '', 'ERRORS: target ≥80% found in Better in at least two of three complete runs. Found means the wrong span is absent and an accepted form is present, ignoring case, punctuation and contractions. Outside-span edits are candidates requiring human review, not confirmed false corrections. Kept counts are final validated corrections (writing includes deterministic items); drop reasons count rejected proposals, some of which may have yielded salvaged edits, so the figures are not a balanced edit ledger. Errors mean incomplete, not zero.', '', '| Fixture | Run | Model | Proposed | Kept | Dropped by reason | Expected in Better | Outside-span changes to review | Retried / failed calls |', '|---|---:|---|---:|---:|---|---:|---|---|'];
for (const r of results.filter(x => !x.id.startsWith('Part3'))) lines.push(`| ${r.id} | ${r.run} | ${r.error ? '—' : r.fallbackUsed ? '20B fallback' : '120B'} | ${r.proposed ?? '—'} | ${r.kept ?? '—'} | ${r.error ? `INCOMPLETE: ${r.error.replaceAll('|', '/')}` : JSON.stringify(r.droppedByReason)} | ${r.found ? `${r.found.filter(x => x.found).length}/${r.found.length}` : '—'} | ${r.possibleFalseCorrectionsForReview ? r.possibleFalseCorrectionsForReview.map(e => `${e.before || '∅'} → ${e.after || '∅'}`).join('; ').replaceAll('|', '/') || 'none' : '—'} | ${r.calls.retried} / ${r.calls.failed} |`);
lines.push('', '## Verification drops', '', '| Fixture | Run | Original already correct | Correction incorrect | Meaning changed | Provider error drops | Unverifiable drops | Blocked groups | Verifier failed |', '|---|---:|---:|---:|---:|---:|---:|---:|---|', ...results.filter(r => !r.id.startsWith('Part3')).map(r => `| ${r.id} | ${r.run} | ${r.verification?.counts.original_correct ?? '—'} | ${r.verification?.counts.corrected_incorrect ?? '—'} | ${r.verification?.counts.meaning_changed ?? '—'} | ${r.verification?.counts.provider_error ?? '—'} | ${r.verification?.counts.unverifiable ?? '—'} | ${r.verification?.counts.overlap_group ?? 0} | ${r.verification?.failed ?? 'incomplete'} |`));
lines.push('', `Calls: ${pacing.stats.calls}; retried: ${pacing.stats.retried}; failed: ${pacing.stats.failed}; feedback runs using fallback: ${results.filter(r => r.fallbackUsed).length}.`, '', '## Tips for this task', '', '| Fixture | Run | Tips shown | Expected tips found |', '|---|---:|---|---:|', ...results.filter(x => !x.id.startsWith('Part3')).map(r => `| ${r.id} | ${r.run} | ${r.error ? 'INCOMPLETE' : (r.taskTips ?? []).join('; ').replaceAll('|', '/') || 'none'} | ${r.error ? '—' : `${(r.tipMatches ?? []).filter(t => t.found).length}/${(r.tipMatches ?? []).length}`} |`), '', '## Part 3', '', '| Script | Model | Run | Clarification ≤1 | Disagreement | Decision | Ends after agreement | Answers questions | Mean call ms |', '|---|---|---:|---|---|---|---|---|---:|');
for (const r of results.filter(x => x.id.startsWith('Part3'))) lines.push(`| ${r.id} | ${r.partnerModel ?? partnerModel} | ${r.run} | ${r.checks?.clarificationAtMostOnce ?? 'error'} | ${r.checks?.disagreement ?? 'error'} | ${r.checks?.decision ?? 'error'} | ${r.checks?.endedAfterAgreement ?? 'error'} | ${r.checks?.answersQuestions ?? r.error} | ${r.latencyMs?.length ? Math.round(r.latencyMs.reduce((a, b) => a + b, 0) / r.latencyMs.length) : '—'} |`);
if (comparePartners) {
  lines.push('', '## Question turns for manual answer review', '');
  for (const r of results.filter(x => x.history)) {
    lines.push(`### ${r.id} ${r.partnerModel} run ${r.run}`, '');
    for (let i = 0; i < r.history.length - 1; i += 2) if (r.history[i].content.includes('?')) lines.push(`- Q: ${r.history[i].content}  A: ${r.history[i + 1].content}`);
    lines.push('');
  }
}
mkdirSync('real-model-eval-results', { recursive: true });
writeFileSync('real-model-eval-results/results.json', JSON.stringify({ generatedAt: new Date().toISOString(), model, callStats: pacing.stats, results }, null, 2));
writeFileSync('real-model-eval-results/results.md', lines.join('\n') + '\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (results.some(x => x.error)) process.exitCode = 1;
