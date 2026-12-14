import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvaluation, runFixture, withBackoff } from '../../scripts/real-model-eval/run-providers.mjs';
import { runLedger } from '../../scripts/real-model-eval/ledger.mjs';

// A fake provider client with the same shape as an adapter: it answers the
// correction prompt and the verifier prompt, and counts its calls.
function fakeClient(id, { corrections }) {
  const calls = { correction: 0, verifier: 0 };
  const client = {
    provider: { id, label: id, model: `fake-${id}` },
    model: `fake-${id}`,
    stats: { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, latencyMs: [] },
    chat: { completions: { create: async (params) => {
      calls.correction++;
      const system = String(params.messages?.[0]?.content ?? '');
      if (system.includes('independent English correction verifier')) {
        calls.verifier++;
        const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
        return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map(({ id: editId }) => ({ id: editId, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
      }
      const body = { corrections, feedback: 'You shared your ideas clearly.', nextStep: 'Try one more example.' };
      return { choices: [{ message: { content: JSON.stringify(body) } }], usage: { prompt_tokens: 100, completion_tokens: 40 } };
    } } },
  };
  return { client, calls };
}

const spec = {
  id: 'X1',
  text: 'A big flower festival is hold every May.',
  week: 4,
  grammar: '',
  expected: [{ wrong: 'is hold', accepted: ['is held'] }],
};

const goodCorrection = {
  original: 'is hold',
  corrected_sentence: 'is held',
  error_category: 'tense',
  explanation: 'Use the past participle held in the passive.',
  severity: 'moderate',
};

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
