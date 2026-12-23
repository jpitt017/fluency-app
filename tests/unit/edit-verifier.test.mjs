import test from 'node:test';
import assert from 'node:assert/strict';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
const edits = [
  { original: 'more better', corrected_sentence: 'better' },
  { original: 'at 11', corrected_sentence: 'by 11' },
  { original: 'a restaurant', corrected_sentence: 'restaurant' },
  { original: 'do cycling', corrected_sentence: 'go cycling' },
];
const source = 'It is more better. We finish at 11. I visit a restaurant and do cycling.';
const result = values => ({ choices: [{ message: { content: JSON.stringify({ edits: values }) } }], usage: { prompt_tokens: 12, completion_tokens: 4 } });
const row = (id, a = 'no', b = 'yes', c = 'yes') => ({ id, original_correct: a, corrected_correct: b, same_meaning: c });
test('one request verifies all selected edits and counts each reason without logging text', async () => {
  const calls = [];
  const out = await verifySelectedEdits(async (p, options) => {
    calls.push({ p, options });
    return result([row(0), row(1, 'no', 'yes', 'no'), row(2, 'yes'), row(3, 'no', 'no')]);
  }, source, edits);
  assert.equal(calls.length, 1); assert.equal(calls[0].p.model, 'openai/gpt-oss-120b');
  assert.equal(calls[0].options.maxRetries, 0);
  assert.equal(JSON.parse(calls[0].p.messages[1].content.split('\n').slice(1).join('\n')).edits.length, 4);
  assert.deepEqual(out.accepted, [edits[0]]);
  assert.deepEqual(out.counts, { original_correct: 1, corrected_incorrect: 1, meaning_changed: 1, unverifiable: 0, provider_error: 0 });
  assert.equal(out.promptTokens, 12); assert.equal(out.failed, false);
});
test('an authored repair survives an original-correct label but not a bad result; the old T2 fragment pair has no such trust', async () => {
  const fragment = { original: 'And for instance, safety and hygiene. If you wear protective clothing.', corrected_sentence: 'For instance, safety and hygiene matter if you wear protective clothing.' };
  assert.deepEqual((await verifySelectedEdits(async () => result([row(0, 'yes', 'yes', 'yes')]), fragment.original, [fragment])).accepted, []);
  const repair = { original: 'I eat never', corrected_sentence: 'I never eat' };
  const said = 'I eat never meat.';
  const accepted = await verifySelectedEdits(async () => result([row(0, 'yes', 'yes', 'yes')]), said, [repair]);
  assert.deepEqual(accepted.accepted, [repair]);
  assert.equal(accepted.decisions[0].verdict, 'owner_approved_override');
  assert.equal(accepted.counts.original_correct, 0);

  const rejected = await verifySelectedEdits(async () => result([row(0, 'yes', 'no', 'yes')]), said, [repair]);
  assert.deepEqual(rejected.accepted, []);
  assert.equal(rejected.counts.original_correct, 1);
});
// Task 43 (eval 50251384975, F33 run 3): one retry, then keep the guarded edits.
test('a provider or malformed response is retried once, and the retry\'s verdicts are used', async () => {
  for (const bad of [async () => { throw new Error('provider'); }, async () => result([row(0), row(0), row(1), row(2)])]) {
    let calls = 0;
    const out = await verifySelectedEdits(async (...args) => {
      calls++;
      return calls === 1 ? bad(...args) : result([row(0), row(1, 'no', 'yes', 'no'), row(2, 'yes'), row(3, 'no', 'no')]);
    }, source, edits);
    assert.equal(calls, 2); assert.equal(out.attempts, 2);
    assert.equal(out.failed, false); assert.equal(out.unverified, false);
    assert.deepEqual(out.accepted, [edits[0]]);
    assert.equal(out.counts.provider_error, 0);
  }
});
test('when both attempts fail, every guarded edit is kept unverified and a count-only warning is logged', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    for (const bad of [async () => { throw new Error('provider'); }, async () => result([row(0), row(0), row(1), row(2)])]) {
      let calls = 0;
      const out = await verifySelectedEdits(async (...args) => { calls++; return bad(...args); }, source, edits);
      assert.equal(calls, 2);
      assert.equal(out.failed, true); assert.equal(out.unverified, true);
      assert.deepEqual(out.accepted, edits);
      assert.equal(out.counts.provider_error, 4);
      assert.deepEqual(out.decisions.map((d) => d.verdict), ['kept_unverified', 'kept_unverified', 'kept_unverified', 'kept_unverified']);
    }
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 2);
  for (const line of warnings) {
    assert.match(line, /verifier unavailable after retry/);
    assert.match(line, /"attempts":2/);
    for (const edit of edits) assert.ok(!line.includes(edit.original) && !line.includes(edit.corrected_sentence), 'no learner text in the log');
    assert.ok(!line.includes('restaurant') && !line.includes('cycling'));
  }
});
test('an unavailable verifier still never keeps an edit it could not anchor', async () => {
  const mixed = [{ original: 'I go', corrected_sentence: 'I went' }, { original: 'more better', corrected_sentence: 'better' }];
  const warn = console.warn; console.warn = () => {};
  try {
    const out = await verifySelectedEdits(async () => { throw new Error('provider'); }, 'I go. I go. It is more better.', mixed);
    assert.deepEqual(out.accepted, [mixed[1]]);
    assert.deepEqual(out.decisions.map((d) => d.verdict), ['unverifiable', 'kept_unverified']);
  } finally {
    console.warn = warn;
  }
});
test('ambiguous anchoring fails closed, and empty lists make no call', async () => {
  let calls = 0; const create = async () => { calls++; return result([]); };
  const a = await verifySelectedEdits(create, 'I go. I go.', [{ original: 'I go', corrected_sentence: 'I went' }]);
  assert.equal(a.failed, true); assert.equal(a.accepted.length, 0); assert.equal(calls, 0);
  const b = await verifySelectedEdits(create, '', []); assert.equal(b.failed, false); assert.equal(calls, 0);
});

test('an ambiguous edit does not discard separately anchored verified edits', async () => {
  const source = 'I go. I go. It is more better.';
  const mixed = [{ original: 'I go', corrected_sentence: 'I went' }, { original: 'more better', corrected_sentence: 'better' }];
  let calls = 0;
  const out = await verifySelectedEdits(async params => {
    calls++;
    const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    assert.deepEqual(input.edits.map(e => e.id), [1]);
    return result([row(1)]);
  }, source, mixed);
  assert.equal(calls, 1);
  assert.deepEqual(out.accepted, [mixed[1]]);
  assert.equal(out.counts.unverifiable, 1);
});
