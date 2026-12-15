import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildReport } from '../../scripts/real-model-eval/report.mjs';

const run = (overrides = {}) => ({
  id: 'F22', kind: 'speaking', week: 4, provider: 'gemini', correctionModel: 'gemini-2.5-flash',
  verifierProvider: 'gemini', verifierModel: 'gemini-2.5-flash', complete: true,
  latencyMs: 2000, inputTokens: 1000, outputTokens: 300, estimatedUsd: 0.001,
  proposed: 3, kept: 2, droppedByReason: { unexplained_change: 1 }, betterAvailable: true, protectedTextCheckCount: 3,
  found: [{ wrong: 'is hold', accepted: ['is held'], found: true }, { wrong: 'views is', accepted: ['views are'], found: false }],
  weekFound: [{ wrong: 'is hold', accepted: ['is held'], found: true }],
  mustNotChangeChanges: [], protectedChanges: [], tipMatches: [{ wrong: 'About the past', accepted: ['In the past'], found: true }],
  taskTips: ['In the past, ...'], betterChanges: [{ before: 'is hold', after: 'is held' }],
  possibleFalseCorrectionsForReview: [], verification: { counts: {}, failed: false, decisions: [] },
  ...overrides,
});

function reportFor(results) {
  const ledgers = results.filter((row) => row.complete).map((row) => ({
    id: row.id, run: row.run, provider: row.provider,
    rows: row.found.map((item) => ({ id: row.id, run: row.run, provider: row.provider, wrong: item.wrong, outcome: item.found ? 'kept' : 'model_proposed_none' })),
    summary: {},
  }));
  return buildReport({ results, ledgers, availability: [
    { id: 'gemini', label: 'Google Gemini Flash', model: 'gemini-2.5-flash', available: true },
    { id: 'anthropic', label: 'Anthropic Claude Haiku 4.5', model: 'claude-haiku-4-5', available: false },
  ], skipped: [{ id: 'anthropic', reason: 'missing ANTHROPIC_API_KEY' }], runsPerFixture: 3 });
}

test('the report names the skipped provider with its missing key', () => {
  const { markdown } = reportFor([run({ run: 1 })]);
  assert.match(markdown, /Anthropic Claude Haiku 4\.5 \| claude-haiku-4-5 \| skipped: missing ANTHROPIC_API_KEY/);
});

test('per-provider totals, week grammar, tips, must-not-change and cost are summed from the runs', () => {
  const { markdown } = reportFor([run({ run: 1 }), run({ run: 2 }), run({ run: 3, mustNotChangeChanges: ['big tour groups'] })]);
  const cell = markdown.split('\n').find((line) => line.startsWith('| gemini |'));
  assert.ok(cell, 'gemini row');
  const cells = cell.split('|').map((value) => value.trim());
  // Provider, fixtures at target, errors found, week grammar, tips, protected violations, unobserved checks, invalid, median, p95, tokens, cost/answer, cost/month
  assert.equal(cells[2], '0/1'); // every expected error was never fixed in 2 of 3 runs
  // Two expected spans per run, one fixed: 3 of 6 over the three runs.
  assert.equal(cells[3], '3/6');
  assert.equal(cells[4], '3/3');
  assert.equal(cells[5], '3/3');
  assert.equal(cells[6], '1');
  assert.equal(cells[7], '0/9');
  assert.equal(cells[8], '0/3');
  assert.match(markdown, /Est\. USD per learner\/month \(30 answers\)/);
  assert.match(markdown, /Median call ms \| p95 call ms/);
  assert.match(markdown, /Invalid JSON calls/);
});

test('must-not-produce breaches count as protected-text violations in the report', () => {
  const { markdown } = reportFor([run({ run: 1, mustNotProduceChanges: ['people need to use'] })]);
  assert.match(markdown, /MUST NOT PRODUCE: people need to use/);
  const providerRow = markdown.split('\n').find((line) => line.startsWith('| gemini |'));
  const cells = providerRow.split('|').map((value) => value.trim());
  assert.equal(cells[6], '1');
  assert.equal(cells[7], '0/3');
  assert.match(markdown, /Protected-text violations \| Unobserved \/ unknown protected checks \| Invalid\/incomplete runs/);
  assert.match(markdown, /Protected-text violations \| Unobserved protected checks \| Unknown protection runs/);
});

test('protected checks with no Better text are unobserved, not a clean result', async () => {
  const row = run({ run: 1, betterAvailable: false, protectedTextCheckCount: 2 });
  const { markdown } = reportFor([row]);
  assert.match(markdown, /unverified \(2 protected checks unobserved\)/);
  const { recommendation } = await import('../../scripts/real-model-eval/report.mjs');
  const text = recommendation([row], ['gemini']);
  assert.match(text, /2 of 2 configured checks were unobserved/);
  assert.doesNotMatch(text, /best recall with zero human-labelled protected-text violations/);
});

test('a fixture passes at two of three runs and the per-fixture table says so', () => {
  const ok = (run) => run;
  const { markdown } = reportFor([ok(run({ run: 1 })), ok(run({ run: 2 })), run({ run: 3, found: [{ wrong: 'is hold', accepted: ['is held'], found: false }] })]);
  assert.match(markdown, /\| F22 \| 1\/2 · 1\/2 · 0\/1 → below target \|/);
});

test('incomplete runs are called incomplete and never counted as zero', () => {
  const { markdown } = reportFor([run({ run: 1 }), { id: 'F22', run: 2, provider: 'gemini', complete: false, error: 'incomplete (type rate_limit, status 429)' }]);
  assert.match(markdown, /1\/2 \|/); // one complete run of two
  assert.match(markdown, /incomplete/);
});

test('the diagnosis section reports a pipeline-first fixture with its reasons', () => {
  const results = [
    run({ run: 1, provider: 'groq', found: [{ wrong: 'is hold', accepted: ['is held'], found: false }] }),
    run({ run: 1, provider: 'gemini', found: [{ wrong: 'is hold', accepted: ['is held'], found: false }] }),
  ];
  const ledgers = results.map((row) => ({
    id: row.id, run: row.run, provider: row.provider,
    rows: [{ id: row.id, run: row.run, provider: row.provider, wrong: 'is hold', outcome: row.provider === 'groq' ? 'validator_dropped' : 'verifier_dropped' }],
    summary: {},
  }));
  const { markdown, pipelineFirst } = buildReport({ results, ledgers, availability: [], skipped: [], runsPerFixture: 1 });
  assert.deepEqual(pipelineFirst, ['F22']);
  assert.match(markdown, /\*\*Pipeline first:\*\* F22/);
  assert.match(markdown, /\| F22 \| groq \| 1 \| 0 \| 0 \| 0 \| 1 \| 0 \| 0 \| 0 \| 0 \|/);
});

test('the eval script keeps the production prompt, validator and verifier, and no Supabase', () => {
  const source = readFileSync(new URL('../../scripts/real-model-eval/run-providers.mjs', import.meta.url), 'utf8');
  for (const needle of ["buildWritingSystemPrompt('British'", 'evaluateSpeakingTranscript({', 'verifiedWritingFeedback(', 'weekGrammarCheckPrompt', 'createProviderClient', 'providerAvailability']) {
    assert.ok(source.includes(needle), needle);
  }
  assert.doesNotMatch(source, /createClient|@supabase/);
  assert.match(source, /supabase: null/);
  assert.match(source, /complete: false, error: `incomplete/);
});

test('the recommendation ranks zero must-not-change changes first, then recall, then cost', async () => {
  const { recommendation } = await import('../../scripts/real-model-eval/report.mjs');
  const base = run({ run: 1 });
  const text = recommendation([
    { ...base, provider: 'cheap', found: [{ wrong: 'a', accepted: ['b'], found: false }], estimatedUsd: 0.0001, latencyMs: 500, mustNotChangeChanges: [] },
    { ...base, provider: 'recall-with-edit', found: [{ wrong: 'a', accepted: ['b'], found: true }], estimatedUsd: 0.0001, latencyMs: 500, mustNotChangeChanges: ['big tour groups'] },
    { ...base, provider: 'recall-clean', found: [{ wrong: 'a', accepted: ['b'], found: true }], estimatedUsd: 0.01, latencyMs: 900, mustNotChangeChanges: [] },
  ], ['cheap', 'recall-with-edit', 'recall-clean']);
  const rows = text.split('\n').filter((line) => /^\| \d/.test(line));
  assert.match(rows[0], /recall-clean/);
  assert.match(rows[1], /cheap/); // 0 recall but no changed text, ahead of the one that changed text
  assert.match(rows[2], /recall-with-edit/); // best recall, but it changed must-not-change text
  assert.match(text, /Recommendation:\*\* recall-clean/);
});

test('a provider that changes must-not-change text is never recommended outright', async () => {
  const { recommendation } = await import('../../scripts/real-model-eval/report.mjs');
  const base = run({ run: 1 });
  const text = recommendation([{ ...base, mustNotChangeChanges: ['big tour groups'] }], ['gemini']);
  assert.match(text, /do not switch until the verifier and guards hold protected-text violations to zero/);
});

test('GDPR rows link each provider\'s own pages and the eval says it does not switch production', async () => {
  const { DATA_PROCESSING, TERMS_CHECKED, EU_NOTES } = await import('../../scripts/real-model-eval/data-processing.mjs');
  for (const id of ['groq', 'gemini', 'anthropic', 'openai']) {
    assert.ok(DATA_PROCESSING[id], id);
    assert.ok(DATA_PROCESSING[id].links.length >= 2, id);
    for (const link of DATA_PROCESSING[id].links) assert.match(link, /^https:\/\//, id);
  }
  assert.match(TERMS_CHECKED, /December 2026/);
  assert.ok(EU_NOTES.some((note) => /No provider is switched in production/.test(note)));
});

test('the invalid-JSON column shows failed calls over calls, with a percentage', () => {
  const { markdown } = buildReport({
    results: [{
      id: 'F22', run: 1, provider: 'gemini', complete: true, found: [], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [],
      jsonFailures: 2, jsonCalls: 40, latencyMs: 900, callLatencyMs: [100, 120], inputTokens: 10, outputTokens: 4, estimatedUsd: 0.0001, betterChanges: [],
    }],
    ledgers: [],
    skipped: [],
    availability: [{ id: 'gemini', label: 'Gemini 2.x Flash', model: 'gemini-2.5-flash' }],
    runsPerFixture: 3,
  });
  assert.match(markdown, /\| 2\/40 \(5\.0%\) \|/);
});

test('the verifier-swap table names each pair with its recall, protected edits and cost', () => {
  const { markdown } = buildReport({
    results: [
      { id: 'F22', run: 1, swap: 'groq→gemini', provider: 'groq→gemini', complete: true, found: [{ wrong: 'is hold', found: true }, { wrong: 'was build', found: false }], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [], betterChanges: [], latencyMs: 9000, callLatencyMs: [300], inputTokens: 100, outputTokens: 20, estimatedUsd: 0.0002, verification: { failed: false } },
      { id: 'F22', run: 2, swap: 'groq→gemini', provider: 'groq→gemini', complete: true, found: [{ wrong: 'is hold', found: true }, { wrong: 'was build', found: true }], weekFound: [], tipMatches: [], mustNotChangeChanges: ['big tour groups'], protectedChanges: [], betterChanges: [], latencyMs: 11000, callLatencyMs: [320], inputTokens: 90, outputTokens: 20, estimatedUsd: 0.0001, verification: { failed: true } },
    ],
    ledgers: [], skipped: [], availability: [{ id: 'groq', label: 'Groq', model: 'm' }], verifierSwap: true, runsPerFixture: 3,
  });
  assert.match(markdown, /## Verifier swap/);
  assert.match(markdown, /\| groq→gemini \| 3\/4 \| 1 \| 1\/2 \| 10000 \| 0\.000150 \|/);
});

test('a provider whose verifier failed on most runs is named before the tables', () => {
  const row = (provider, failed) => ({
    id: 'F22', run: 1, provider, complete: true, found: [{ wrong: 'is hold', found: false }], weekFound: [], tipMatches: [],
    mustNotChangeChanges: [], protectedChanges: [], betterChanges: [], latencyMs: 100, callLatencyMs: [50], inputTokens: 10, outputTokens: 5,
    estimatedUsd: 0.0001, verification: { failed },
  });
  const { markdown } = buildReport({
    results: [row('openai', true), row('openai', true), row('groq', false)],
    ledgers: [], skipped: [], availability: [{ id: 'openai', label: 'OpenAI', model: 'm' }], runsPerFixture: 3,
  });
  assert.match(markdown, /## Provider faults, before the numbers/);
  assert.match(markdown, /openai: the verifier failed on 2 of 2 runs/);
  // The healthy provider is not accused.
  assert.doesNotMatch(markdown, /groq: the verifier failed/);
});

test('a verifier fault names the provider reason, not just that it failed', () => {
  const row = (provider) => ({
    id: 'F22', run: 1, provider, complete: true, found: [], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [],
    betterChanges: [], latencyMs: 10, callLatencyMs: [5], inputTokens: 1, outputTokens: 1, estimatedUsd: 0.000001,
    verification: { failed: true, errorType: 'invalid_request_error', errorDetail: 'temperature is deprecated for this model' },
  });
  const { markdown } = buildReport({ results: [row('anthropic')], ledgers: [], skipped: [], availability: [], runsPerFixture: 1 });
  assert.match(markdown, /anthropic: the verifier failed on 1 of 1 runs\*\* \(invalid_request_error: temperature is deprecated for this model\)/);
});
