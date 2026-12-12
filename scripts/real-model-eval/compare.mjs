#!/usr/bin/env node
/** Fixture-only comparison of the correction pass, not a production model switch. */
import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import Groq from 'groq-sdk';
import { GRAMMAR_CORRECTION_PROMPT, numberCorrectionSentences } from '../../lib/b1b2/grammar-correction-prompt.mjs';
import { wrapLearnerSubmission } from '../../lib/b1b2/prompt-guard.ts';
import { parseJsonObjectFromText } from '../../lib/b1b2/groq-json.ts';
import { validateSpeakingFeedback, validateWritingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { diagnoseSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { selectCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { fixtures as old } from '../../tests/fixtures/speaking/task34-f1-f4.mjs';
import { F6, F7, F8 } from '../../tests/fixtures/speaking/task34b.mjs';
import { expected } from '../../tests/fixtures/speaking/task34b-expected.mjs';
import * as f5 from '../../tests/fixtures/writing/task34_f5.mjs';
import * as t from '../../tests/fixtures/speaking/task32.mjs';
import { matchExpected, outsideExpectedEdits } from './matcher.mjs';
import { pacedCompletion } from './rate-limit.mjs';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
let requestMs = 0;
const pacing = pacedCompletion(async params => {
  const started = performance.now();
  try { return await sdk.chat.completions.create(params); }
  finally { requestMs += performance.now() - started; }
});
// USD per million tokens; Groq model documentation, 11 December 2026.
// No caching discount or retry overhead is assumed in the successful-call estimate.
const models = [
  { id: 'openai/gpt-oss-20b', input: 0.17, output: 0.36 },
  { id: 'openai/gpt-oss-120b', input: 0.33, output: 0.71 },
  { id: 'qwen/qwen3.8-27b', input: 0.80, output: 4.00 },
];
const fixtures = Object.entries(old).map(([id, f]) => ({ id, text: f.transcript, week: id === 'F1' ? 2 : 4, grammar: f.weekGrammar ?? '', expected: expected[id] }));
for (const [id, f] of Object.entries({ F6, F7, F8 })) fixtures.push({ id, text: f.transcript, week: f.week, grammar: f.week === 2 ? 'future plans; first and second conditionals' : 'passive; comparatives and superlatives', expected: expected[id] });
fixtures.push({ id: 'F5', kind: 'writing', text: f5.text, week: 4, grammar: f5.targetGrammar, prompt: f5.prompt, expected: expected.F5 });
for (const id of ['T1', 'T2', 'T3']) fixtures.push({ id, text: t[id], week: 3, grammar: 'modal verbs', expected: expected[id] });
const rows = [];
for (const spec of fixtures) for (const model of models) for (let run = 1; run <= 3; run++) {
  const beforeMs = requestMs, before = { ...pacing.stats };
  try {
    const response = await pacing.call({ model: model.id, messages: [
      { role: 'system', content: GRAMMAR_CORRECTION_PROMPT },
      { role: 'user', content: wrapLearnerSubmission(numberCorrectionSentences(spec.text)) },
    ], temperature: 0.25, max_completion_tokens: 4096, reasoning_effort: 'low', include_reasoning: false, response_format: { type: 'json_object' } });
    const raw = parseJsonObjectFromText(response.choices[0]?.message?.content);
    const candidates = Array.isArray(raw.corrections) ? raw.corrections : [];
    let text, kept, dropped;
    if (spec.kind === 'writing') {
      const result = validateWritingFeedback(raw, spec.text, { weekNumber: spec.week, targetGrammar: spec.grammar, prompt: spec.prompt });
      const selected = selectCorrections(candidates, { learnerText: spec.text, targetGrammar: spec.grammar, prompt: spec.prompt, limit: 32 });
      text = result.correctedAvailable ? result.corrected : '';
      kept = selected.accepted.length; dropped = selected.rejected.length;
    } else {
      const result = validateSpeakingFeedback(raw, spec.text, { weekNumber: spec.week, weekGrammar: spec.grammar });
      const diagnostic = diagnoseSpeakingCorrections(spec.text, candidates);
      text = result.wordsToBetter?.text ?? '';
      kept = result.corrections.length; dropped = diagnostic.dropped;
    }
    const matched = matchExpected(text, spec.expected);
    const review = outsideExpectedEdits(spec.text, text, spec.expected);
    const inputTokens = response.usage?.prompt_tokens ?? 0, outputTokens = response.usage?.completion_tokens ?? 0;
    rows.push({ fixture: spec.id, model: model.id, run, proposed: candidates.length, kept, dropped, found: matched.filter(item => item.found).length, total: matched.length, matched, better: text, outsideSpanEditsForReview: review, latencyMs: Math.round(requestMs - beforeMs), inputTokens, outputTokens, estimatedUsd: (inputTokens * model.input + outputTokens * model.output) / 1e6 });
  } catch (error) {
    rows.push({ fixture: spec.id, model: model.id, run, incomplete: true, status: error?.status ?? 'invalid response', latencyMs: Math.round(requestMs - beforeMs) });
  }
  rows.at(-1).retried = pacing.stats.retried - before.retried;
  rows.at(-1).failedCalls = pacing.stats.failed - before.failed;
  console.log(`Completed ${spec.id} ${model.id} run ${run}`);
}
const lines = ['# Correction-only model comparison', '', 'The same correction-only prompt and production validators were used for each model. This is not the complete feedback pipeline and does not authorise a production model change. Kept is the final validated correction count; dropped counts rejected proposals, which may have yielded salvaged edits, so those counts do not form a balanced ledger. An unavailable Better counts as zero only when the call and validation completed. Outside-span edits are candidates for human review, not confirmed false corrections. Exact accepted forms can undercount valid alternatives.', '', 'Latency excludes the deliberate pacing delay. Approximate cost uses uncached list prices (USD per million input/output tokens): 20B $0.17/$0.36; 120B $0.33/$0.71; Qwen $0.80/$4.00. Source: https://console.groq.com/docs/models (11 December 2026). Qwen is a preview model. Costs exclude failed calls, cached-token discounts and other feedback passes.', '', '| Fixture | Model | Run | Proposed / kept / dropped | Found in Better | Outside-span edits for review | Latency ms | Input / output tokens | Est. USD | Retries / failed |', '|---|---|---:|---|---:|---|---:|---:|---:|---|'];
for (const r of rows) lines.push(`| ${r.fixture} | ${r.model} | ${r.run} | ${r.incomplete ? 'incomplete' : `${r.proposed} / ${r.kept} / ${r.dropped}`} | ${r.incomplete ? '—' : `${r.found}/${r.total}`} | ${r.incomplete ? `error ${r.status}` : r.outsideSpanEditsForReview.map(e => `${e.before || '∅'} → ${e.after || '∅'}`).join('; ').replaceAll('|', '/') || 'none'} | ${r.latencyMs} | ${r.incomplete ? '—' : `${r.inputTokens} / ${r.outputTokens}`} | ${r.estimatedUsd == null ? '—' : r.estimatedUsd.toFixed(6)} | ${r.retried} / ${r.failedCalls} |`);
lines.push('', '## Averages over completed calls', '', '| Model | Completed | Mean latency ms | Mean input / output tokens | Mean estimated USD/answer |', '|---|---:|---:|---:|---:|');
for (const model of models) {
  const complete = rows.filter(r => r.model === model.id && !r.incomplete);
  const avg = key => complete.reduce((sum, r) => sum + r[key], 0) / (complete.length || 1);
  lines.push(`| ${model.id} | ${complete.length}/${fixtures.length * 3} | ${complete.length ? Math.round(avg('latencyMs')) : '—'} | ${complete.length ? `${Math.round(avg('inputTokens'))} / ${Math.round(avg('outputTokens'))}` : '—'} | ${complete.length ? avg('estimatedUsd').toFixed(6) : '—'} |`);
}
mkdirSync('model-comparison-results', { recursive: true });
writeFileSync('model-comparison-results/results.json', JSON.stringify({ generatedAt: new Date().toISOString(), rows, calls: pacing.stats, prices: models }, null, 2));
writeFileSync('model-comparison-results/results.md', lines.join('\n') + '\n');
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
if (rows.some(r => r.incomplete)) process.exitCode = 1;
