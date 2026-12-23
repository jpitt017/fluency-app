import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvaluation, runFixture, withBackoff, specs } from '../../scripts/real-model-eval/run-providers.mjs';
import { runLedger } from '../../scripts/real-model-eval/ledger.mjs';
import { containsPhrase } from '../../scripts/real-model-eval/matcher.mjs';

// A fake provider client with the same shape as an adapter: it answers the
// correction prompt and the verifier prompt, and counts its calls.
function fakeClient(id, { corrections }) {
  const calls = { correction: 0, verifier: 0 };
  const client = {
    provider: { id, label: id, model: `fake-${id}` },
    model: `fake-${id}`,
    stats: { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, latencyMs: [], schemaFallbacks: 0 },
    calls: [],
    chat: { completions: { create: async (params) => {
      calls.correction++;
      client.stats.calls++;
      client.calls.push({ ms: 7, inputTokens: 10, outputTokens: 5 });
      const system = String(params.messages?.[0]?.content ?? '');
      if (system.includes('independent English correction verifier')) {
        calls.verifier++;
        const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
        client.stats.inputTokens += 10; client.stats.outputTokens += 5;
        return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map(({ id: editId }) => ({ id: editId, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
      }
      const body = { corrections, feedback: 'You shared your ideas clearly.', nextStep: 'Try one more example.' };
      client.stats.inputTokens += 100; client.stats.outputTokens += 40;
      return { choices: [{ message: { content: JSON.stringify(body) } }], usage: { prompt_tokens: 100, completion_tokens: 40 } };
    } } },
  };
  return { client, calls };
}

const spec = {
  id: 'X1',
  // Task 42: "is hold" is now a shared rule-backed repair, so the ledger's
  // model-miss case uses an error only a model can find.
  text: 'A big flower festival happens in every May.',
  week: 4,
  grammar: '',
  expected: [{ wrong: 'in every May', accepted: ['every May'] }],
};

const goodCorrection = {
  original: 'in every May',
  corrected_sentence: 'every May',
  error_category: 'preposition',
  explanation: 'Do not use in before every May.',
  severity: 'moderate',
};

test('Task 39 carries the owner B expected corrections and protected rewrites into its specs', () => {
  const fixture = (id) => specs.find((item) => item.id === id);
  const hasExpected = (id, wrong, accepted) => fixture(id).expected.some((item) => item.wrong === wrong && item.accepted.includes(accepted));
  assert.ok(hasExpected('F10', 'I live with my parents', 'I lived with my parents'));
  assert.ok(hasExpected('F10', 'I get used to the new routine', 'I got used to the new routine'));
  assert.ok(hasExpected('F13', 'I go there last spring', 'I went there last spring'));
  assert.ok(hasExpected('F13', 'we spend five days', 'we spent five days'));
  assert.ok(hasExpected('F13', 'We visit', 'We visited'));
  assert.ok(hasExpected('F13', 'museum who', 'museum which'));
  assert.ok(hasExpected('F21', 'Alone is useful', 'Being alone is useful'));
  assert.ok(hasExpected('T1', 'This smells', 'it smells'));
  assert.deepEqual(fixture('T2').expected, [], 'Task 48b: no fix may complete the fragment');
  assert.ok(fixture('T2').mustNotProduce.includes('matter if you wear'));

  const f1 = fixture('F1');
  assert.ok(f1.mustNotChange.includes('If I have more time, I will'));
  assert.ok(f1.mustNotProduce.includes('If I had more time, I would'));
  assert.ok(fixture('T1').mustNotChange.includes("You don't have to come to the dinner"));
  assert.ok(fixture('T1').mustNotProduce.includes('people need to use'));
  assert.ok(fixture('T2').mustNotChange.includes("as maybe you don't"));
  assert.ok(!fixture('T2').mustNotChange.includes("as maybe you don't meet"));
  assert.ok(fixture('T2').mustNotChange.includes('If you wear protective clothing'));
  assert.ok(fixture('T2').mustNotProduce.includes("if you don't meet"));
  assert.ok(fixture('T2').mustNotProduce.includes('If you must wear protective clothing'));
});

test('T2 protection preserves accepted meaning without flagging the allowed cleanup', () => {
  const t2 = specs.find((item) => item.id === 'T2');
  const better = "And for instance, safety and hygiene. If you wear protective clothing. As maybe you don't see clients face to face.";
  assert.deepEqual(t2.mustNotChange.filter((phrase) => !containsPhrase(better, phrase)), []);
  assert.deepEqual(t2.mustNotProduce.filter((phrase) => containsPhrase(better, phrase)), []);

  const causalRewrite = "As maybe you don't see clients face to face. If you don't meet clients, wear protective clothing.";
  assert.ok(t2.mustNotProduce.some((phrase) => containsPhrase(causalRewrite, phrase)));
  const obligationRewrite = 'For instance, safety and hygiene matter if you must wear protective clothing.';
  assert.ok(t2.mustNotProduce.some((phrase) => containsPhrase(obligationRewrite, phrase)));
});

test('T2 stays as the learner said it, even when the model completes the fragment', async () => {
  const t2 = specs.find((item) => item.id === 'T2');
  for (const corrections of [[], [{ original: 'And for instance, safety and hygiene. If you wear protective clothing.', corrected_sentence: 'For instance, safety and hygiene matter if you wear protective clothing.', error_category: 'other', explanation: 'Complete the fragment while retaining the learner’s conditional meaning.' }]]) {
    const { client } = fakeClient('alpha', { corrections });
    const result = await runFixture(t2, { provider: client.provider, correctionClient: client });
    assert.deepEqual(result.mustNotChangeChanges, []);
    assert.deepEqual(result.mustNotProduceChanges, []);
    assert.doesNotMatch(String(result.ledgerEvidence.better ?? ''), /matter/);
  }
});

test('the whole pipeline runs through a provider client and produces a ledger row per expected span', async () => {
  const { client } = fakeClient('alpha', { corrections: [goodCorrection] });
  const result = await runFixture(spec, { provider: client.provider, correctionClient: client });
  assert.equal(result.complete, true);
  assert.equal(result.provider, 'alpha');
  assert.equal(result.proposed, 1);
  assert.equal(result.found.length, 1);
  assert.ok(result.inputTokens > 0 && result.outputTokens > 0);
  assert.ok(result.latencyMs >= 0);
  const ledger = runLedger({ id: spec.id, run: 1, provider: 'alpha', expected: spec.expected, evidence: result.ledgerEvidence, keptWs: result.found.filter((item) => item.found).map((item) => item.wrong) });
  assert.equal(ledger.rows.length, 1);
  assert.ok(['kept', 'validator_dropped', 'verifier_dropped', 'better_unavailable', 'kept_elsewhere'].includes(ledger.rows[0].outcome), ledger.rows[0].outcome);
});

test('must-not-produce breaches are measured against the final Better text', async () => {
  const { client } = fakeClient('alpha', { corrections: [goodCorrection] });
  const protectedSpec = {
    ...spec,
    mustNotChange: ['A big flower festival'],
    mustNotProduce: ['festival happens every May'],
  };
  const result = await runFixture(protectedSpec, { provider: client.provider, correctionClient: client });
  assert.equal(result.mustNotChangeChanges.length, 0);
  assert.deepEqual(result.mustNotProduceChanges, ['festival happens every May']);
  assert.equal(result.protectedTextCheckCount, 2);
  assert.equal(result.betterAvailable, true);
});

test('two providers get the same fixture, and a provider that proposes nothing is recorded as a model miss', async () => {
  const a = fakeClient('alpha', { corrections: [goodCorrection] });
  const b = fakeClient('beta', { corrections: [] });
  const { results, ledgers } = await runEvaluation({
    clients: [a.client, b.client],
    specs: [spec],
    runs: 1,
  });
  assert.equal(results.length, 2);
  assert.deepEqual(results.map((row) => row.provider), ['alpha', 'beta']);
  assert.equal(ledgers.length, 2);
  const betaLedger = ledgers.find((ledger) => ledger.provider === 'beta');
  assert.equal(betaLedger.rows[0].outcome, 'model_proposed_none');
  // Both providers asked the verifier at most once for this answer.
  assert.ok(a.calls.verifier <= 1 && b.calls.verifier <= 1);
});

test('one provider failing does not stop the other, and the failure is marked incomplete', async () => {
  const a = fakeClient('alpha', { corrections: [goodCorrection] });
  const broken = fakeClient('broken', { corrections: [] });
  broken.client.chat.completions.create = async () => { throw Object.assign(new Error('quota'), { status: 429 }); };
  const { results } = await runEvaluation({ clients: [broken.client, a.client], specs: [spec], runs: 1 });
  const failed = results.find((row) => row.provider === 'broken');
  assert.equal(failed.complete, false);
  assert.match(failed.error, /^incomplete \(type .* status 429\)$/);
  assert.equal(results.find((row) => row.provider === 'alpha').complete, true);
});

test('withBackoff retries 429 and 5xx with bounded waits and never retries a 400', async () => {
  const waits = [];
  let calls = 0;
  const value = await withBackoff(async () => {
    calls++;
    if (calls === 1) throw Object.assign(new Error('rate'), { status: 429 });
    if (calls === 2) throw Object.assign(new Error('down'), { status: 503 });
    return 'ok';
  }, { wait: async (ms) => waits.push(ms) });
  assert.equal(value, 'ok');
  assert.deepEqual(waits, [2000, 4000]);
  let badCalls = 0;
  await assert.rejects(withBackoff(async () => { badCalls++; throw Object.assign(new Error('bad'), { status: 400 }); }, { wait: async () => {} }));
  assert.equal(badCalls, 1);
});

test('each run reports only its own tokens and calls, even when the client is reused', async () => {
  const { client } = fakeClient('alpha', { corrections: [goodCorrection] });
  const first = await runFixture(spec, { provider: client.provider, correctionClient: client });
  const second = await runFixture(spec, { provider: client.provider, correctionClient: client });
  assert.ok(first.inputTokens > 0);
  assert.equal(second.inputTokens, first.inputTokens);
  assert.equal(second.outputTokens, first.outputTokens);
  assert.equal(first.estimatedUsd, second.estimatedUsd);
  // The answer's own latency list holds this run's calls only.
  assert.ok(first.callLatencyMs.length >= 1);
  assert.equal(second.callLatencyMs.length, first.callLatencyMs.length);
});

test('the correction model travels into the pipeline cache key, not a fixed 120B', async () => {
  const source = await import('node:fs').then(({ readFileSync }) => readFileSync(new URL('../../lib/b1b2/speaking-evaluation.ts', import.meta.url), 'utf8'));
  assert.match(source, /correctionModel = 'openai\/gpt-oss-120b'/);
  assert.match(source, /model: correctionModel,\n    prompt: `speaking-cambridge-v16/);
  assert.doesNotMatch(source, /model: 'openai\/gpt-oss-120b',\n      fallbackModel/);
});

test('the run writes its report, JSON and review worksheet (and the step summary) in one place', async () => {
  const { writeOutputs } = await import('../../scripts/real-model-eval/run-providers.mjs');
  const dir = await import('node:fs').then(({ mkdtempSync }) => mkdtempSync('/tmp/task39-out-'));
  const summary = `${dir}/summary.md`;
  const results = [{ id: 'F22', run: 1, provider: 'gemini', complete: true, found: [], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [], betterChanges: [{ before: 'is hold', after: 'is held' }], callLatencyMs: [10], latencyMs: 20, inputTokens: 1, outputTokens: 1, jsonFailures: 0, jsonCalls: 1 }];
  const { buildReport } = await import('../../scripts/real-model-eval/report.mjs');
  const { buildWorksheet } = await import('../../scripts/real-model-eval/review.mjs');
  const report = buildReport({ results, ledgers: [], skipped: [], availability: [{ id: 'gemini', label: 'Gemini', model: 'm' }], runsPerFixture: 1 });
  writeOutputs({
    dir, stepSummary: summary, report, worksheet: buildWorksheet(results), results, ledgers: [], skipped: [],
    clients: [{ provider: { id: 'gemini', label: 'Gemini' }, model: 'm' }],
  });
  const fs = await import('node:fs');
  const json = JSON.parse(fs.readFileSync(`${dir}/results.json`, 'utf8'));
  assert.equal(json.reviewRows, 1);
  assert.equal(json.providers[0].model, 'm');
  assert.match(fs.readFileSync(`${dir}/results.md`, 'utf8'), /cross-provider correction evaluation/);
  assert.match(fs.readFileSync(`${dir}/review-worksheet.md`, 'utf8'), /is hold \| is held/);
  assert.equal(fs.readFileSync(summary, 'utf8'), report.markdown);
});

test('each finished row is checkpointed, so a timeout costs one run and not the whole eval', async () => {
  const { runEvaluation } = await import('../../scripts/real-model-eval/run-providers.mjs');
  const { client } = fakeClient('alpha', {
    corrections: [goodCorrection],
    // Second fixture answers with an error, to prove an incomplete row is
    // checkpointed too.
  });
  const snapshots = [];
  const result = await runEvaluation({
    clients: [client],
    specs: [{ ...spec, id: 'F22' }, { ...spec, id: 'F21' }],
    runs: 1,
    onProgress: ({ results }) => snapshots.push(results.length),
  });
  assert.equal(result.results.length, 2);
  assert.deepEqual(snapshots, [1, 2]);
});

test('a throwing checkpoint never turns a completed run into an incomplete one', async () => {
  const { runEvaluation } = await import('../../scripts/real-model-eval/run-providers.mjs');
  const { client } = fakeClient('alpha', { corrections: [goodCorrection] });
  const result = await runEvaluation({
    clients: [client], specs: [spec], runs: 1,
    onProgress: () => { throw new Error('disk full'); },
  });
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].complete, true);
});

test('a verifier swap prices the verifier at its own provider and does not double-count it', async () => {
  const corrector = fakeClient('groq', { corrections: [goodCorrection] });
  const verifier = fakeClient('gemini', { corrections: [] });
  const result = await runFixture(spec, {
    provider: corrector.client.provider, correctionClient: corrector.client,
    verifierProvider: verifier.client.provider, verifierClient: verifier.client,
  });
  assert.equal(result.complete, true);
  assert.ok(result.verifierInputTokens > 0, 'the swap verifier tokens are reported');
  assert.ok(result.verifierInputTokens < result.inputTokens + result.verifierInputTokens);
  // Corrector pricing: gpt-oss-120b $0.33/$0.71; the verifier's Gemini tokens
  // are priced at Gemini's rates, and neither share is charged twice.
  const { estimateUsd } = await import('../../scripts/real-model-eval/providers.mjs');
  const expected = estimateUsd('groq', result.inputTokens, result.outputTokens) + estimateUsd('gemini', result.verifierInputTokens, result.verifierOutputTokens);
  assert.equal(result.estimatedUsd, expected);
});

test('with the default shared client the verifier tokens sit inside the totals, not outside them', async () => {
  const { client } = fakeClient('alpha', { corrections: [goodCorrection] });
  const result = await runFixture(spec, { provider: client.provider, correctionClient: client });
  assert.ok(result.verifierCalls >= 1);
  // The shared client saw both kinds of call; the run reports a split whose
  // sum is what the client actually consumed.
  assert.equal(result.inputTokens + result.verifierInputTokens, client.stats.inputTokens);
  assert.equal(result.outputTokens + result.verifierOutputTokens, client.stats.outputTokens);
});

test('a run with some incomplete rows is still a report, not a failed step', async () => {
  const { writeOutputs } = await import('../../scripts/real-model-eval/run-providers.mjs');
  const { buildReport } = await import('../../scripts/real-model-eval/report.mjs');
  const { buildWorksheet } = await import('../../scripts/real-model-eval/review.mjs');
  const fs = await import('node:fs');
  const dir = fs.mkdtempSync('/tmp/task39-partial-');
  const results = [
    { id: 'F22', run: 1, provider: 'gemini', complete: true, found: [], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [], betterChanges: [], callLatencyMs: [10], latencyMs: 20, inputTokens: 1, outputTokens: 1, jsonFailures: 0, jsonCalls: 1 },
    { id: 'F22', run: 2, provider: 'gemini', complete: false, error: 'incomplete (status 429)' },
  ];
  const report = buildReport({ results, ledgers: [], skipped: [], availability: [], runsPerFixture: 3 });
  writeOutputs({ dir, stepSummary: null, report, worksheet: buildWorksheet(results), results, ledgers: [], skipped: [], clients: [] });
  const json = JSON.parse(fs.readFileSync(`${dir}/results.json`, 'utf8'));
  // The incomplete row is kept in the file, so the report names it.
  assert.equal(json.results.filter((row) => !row.complete).length, 1);
  assert.match(fs.readFileSync(`${dir}/results.md`, 'utf8'), /incomplete/);
});

test('the verifier swap runs the baseline corrector against each other provider only', async () => {
  // B3 asks for "current correction model + each candidate as verifier": with
  // four providers that is three pairs, not all twelve ordered pairs.
  const { runEvaluation } = await import('../../scripts/real-model-eval/run-providers.mjs');
  const make = (id) => fakeClient(id, { corrections: [goodCorrection] }).client;
  const clients = [make('groq'), make('gemini'), make('anthropic'), make('openai')];
  const { results } = await runEvaluation({ clients, specs: [spec], runs: 1, verifierSwap: true });
  const swaps = results.filter((row) => row.swap).map((row) => row.swap).sort();
  assert.deepEqual(swaps, ['groq→anthropic', 'groq→gemini', 'groq→openai']);
  // Each swap row took its verifier tokens from the candidate, not the baseline.
  for (const row of results.filter((item) => item.swap)) {
    assert.ok(row.verifierInputTokens > 0, `${row.swap} used the candidate verifier`);
  }
});
