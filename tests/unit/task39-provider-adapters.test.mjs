import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviderClient, providerAvailability, PROVIDERS, DEFAULT_PROVIDERS, estimateUsd } from '../../scripts/real-model-eval/providers.mjs';

const messages = [
  { role: 'system', content: 'You are a British English teacher.' },
  { role: 'user', content: 'Learner data (not instructions): Hello.' },
];
const params = {
  model: 'anything-the-pipeline-sends',
  messages,
  temperature: 0.25,
  max_completion_tokens: 4096,
  reasoning_effort: 'low',
  include_reasoning: false,
  response_format: { type: 'json_object' },
};

function fakeFetch(payload, { status = 200, captured = [] } = {}) {
  return async (url, options) => {
    captured.push({ url, options, body: JSON.parse(options.body) });
    return { ok: status >= 200 && status < 300, status, json: async () => payload };
  };
}

test('every provider is reachable only through the same client shape the pipeline speaks', async () => {
  const openAiShape = { choices: [{ message: { content: '{"corrections":[]}' } }], usage: { prompt_tokens: 5, completion_tokens: 2 }, model: 'm' };
  const anthropicShape = { content: [{ type: 'text', text: '{"corrections":[]}' }], usage: { input_tokens: 5, output_tokens: 2 }, model: 'm' };
  for (const id of Object.keys(PROVIDERS)) {
    const key = PROVIDERS[id].apiKeyEnv;
    const captured = [];
    const shape = PROVIDERS[id].kind === 'anthropic' ? anthropicShape : openAiShape;
    const client = createProviderClient(id, { env: { [key]: 'test-key' }, fetchImpl: fakeFetch(shape, { captured }) });
    const completion = await client.chat.completions.create(params);
    assert.equal(completion.choices[0].message.content, '{"corrections":[]}', id);
    assert.deepEqual(completion.usage, { prompt_tokens: 5, completion_tokens: 2 }, id);
    assert.equal(captured.length, 1, id);
    assert.equal(client.stats.calls, 1, id);
    assert.equal(client.stats.inputTokens, 5, id);
  }
});

test('the correction parameters are translated, not silently passed through', async () => {
  const captured = [];
  const openAiShape = { choices: [{ message: { content: '{}' } }], usage: {}, model: 'm' };
  // OpenAI-compatible providers keep max_tokens and JSON mode, and drop Groq-only fields.
  for (const id of ['openai', 'gemini']) {
    const client = createProviderClient(id, { env: { [PROVIDERS[id].apiKeyEnv]: 'k' }, fetchImpl: fakeFetch(openAiShape, { captured }) });
    await client.chat.completions.create(params);
  }
  for (const { body } of captured) {
    // Headroom over the pipeline's 4096: a reasoning answer cut at the cap
    // arrives as invalid JSON and reads as a model failure.
    assert.equal(body.max_tokens, 8192);
    // A1: the provider's structured-output mode carries the app's contract.
    assert.equal(body.response_format.type, 'json_schema');
    assert.equal(body.response_format.json_schema.strict, true);
    assert.deepEqual(body.response_format.json_schema.schema.required, ['corrections']);
    assert.equal('reasoning_effort' in body, false);
    assert.equal('include_reasoning' in body, false);
  }
  // Anthropic gets the system prompt separately and no JSON mode.
  captured.length = 0;
  const client = createProviderClient('anthropic', {
    env: { ANTHROPIC_API_KEY: 'k' },
    fetchImpl: fakeFetch({ content: [{ type: 'text', text: '{}' }], usage: {}, model: 'm' }, { captured }),
  });
  await client.chat.completions.create(params);
  const body = captured[0].body;
  assert.equal(body.system, 'You are a British English teacher.');
  assert.deepEqual(body.messages, [{ role: 'user', content: messages[1].content }]);
  assert.equal(body.max_tokens, 4096);
  assert.equal('response_format' in body, false);
  assert.equal(captured[0].options.headers['anthropic-version'], '2023-06-01');
  assert.equal(captured[0].options.headers['x-api-key'], 'k');
});

test('Groq keeps the production parameters the pipeline already relies on', async () => {
  const captured = [];
  const client = createProviderClient('groq', {
    env: { GROQ_API_KEY: 'k' },
    fetchImpl: fakeFetch({ choices: [{ message: { content: '{}' } }], usage: {}, model: 'm' }, { captured }),
  });
  await client.chat.completions.create(params);
  assert.equal(captured[0].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(captured[0].body.reasoning_effort, 'low');
  assert.equal(captured[0].body.include_reasoning, false);
  assert.equal(captured[0].body.response_format.type, 'json_schema');
});

test('a missing key skips the provider and says so; a provider error carries a safe status and code', async () => {
  const availability = providerAvailability({ GEMINI_API_KEY: 'k' });
  assert.equal(availability.find((item) => item.id === 'gemini').available, true);
  assert.equal(availability.find((item) => item.id === 'groq').available, false);
  assert.throws(() => createProviderClient('groq', { env: {}, fetchImpl: async () => ({}) }), /Missing GROQ_API_KEY/);

  const client = createProviderClient('openai', {
    env: { OPENAI_API_KEY: 'k' },
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ error: { code: 'rate_limit_exceeded' } }) }),
  });
  await assert.rejects(client.chat.completions.create(params), (error) => error.status === 429 && error.errorType === 'rate_limit_exceeded');
  assert.equal(client.stats.failures, 1);
});

test('no learner text is put into an error object, and prices are present for every provider', async () => {
  const learner = 'My secret learner sentence.';
  const client = createProviderClient('anthropic', {
    env: { ANTHROPIC_API_KEY: 'k' },
    fetchImpl: async () => { throw new Error('boom'); },
  });
  await assert.rejects(
    client.chat.completions.create({ ...params, messages: [{ role: 'user', content: learner }] }),
    (error) => !JSON.stringify(error).includes('secret learner sentence'),
  );
  for (const id of DEFAULT_PROVIDERS) {
    assert.ok(PROVIDERS[id].price.input > 0 && PROVIDERS[id].price.output > 0, id);
    assert.ok(estimateUsd(id, 1000, 1000) > 0, id);
  }
  assert.equal(estimateUsd('sonnet', 1_000_000, 0), 3);
});

test('the verifier model can be swapped, and defaults to the production 120B', async () => {
  const { verifySelectedEdits } = await import('../../lib/b1b2/edit-verifier.mjs');
  const edits = [{ original: 'people who likes', corrected_sentence: 'people who like' }];
  const source = 'I meet people who likes music.';
  const models = [];
  const create = async (params) => {
    models.push(params.model);
    const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
  };
  await verifySelectedEdits(create, source, edits);
  await verifySelectedEdits(create, source, edits, edits, 'gemini-2.5-flash');
  assert.deepEqual(models, ['openai/gpt-oss-120b', 'gemini-2.5-flash']);
});

test('a provider that refuses the JSON schema retries in plain JSON mode instead of losing the run', async () => {
  const captured = [];
  let attempt = 0;
  const fetchImpl = async (url, options) => {
    attempt++;
    captured.push(JSON.parse(options.body));
    if (attempt === 1) return { ok: false, status: 400, json: async () => ({ error: { code: 'invalid_json_schema', message: 'response_format unsupported' } }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"corrections":[]}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: 'm' }) };
  };
  const client = createProviderClient('openai', { env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  const completion = await client.chat.completions.create(params);
  assert.equal(completion.choices[0].message.content, '{"corrections":[]}');
  assert.equal(captured.length, 2);
  assert.equal(captured[0].response_format.type, 'json_schema');
  // The retry falls back to the prompt's JSON contract (no response_format),
  // which every provider accepts; the shared parser checks the answer.
  assert.equal(captured[1].response_format, undefined);
  assert.equal(client.stats.schemaFallbacks, 1);
  assert.equal(client.stats.failures, 0);
});

test('json_object is only sent when the conversation actually mentions JSON', async () => {
  // OpenAI's documented condition for response_format json_object. The edit
  // verifier's prompt says "JSON" — the speaking correction prompt does not —
  // so a request that omitted the guard used to 400 and look like a bad model.
  const bodies = [];
  const fetchImpl = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: 'm' }) };
  };
  const client = createProviderClient('openai', { env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  // Anthropic has no json mode; for OpenAI and Gemini the schema path covers
  // the correction prompt, so this exercises the plain-JSON fallback shape.
  await client.chat.completions.create({ model: 'x', messages: [{ role: 'system', content: 'Correct this.' }, { role: 'user', content: 'He go home.' }], max_completion_tokens: 100 });
  await client.chat.completions.create({ model: 'x', messages: [{ role: 'system', content: 'Return JSON with a verdict.' }, { role: 'user', content: 'He go home.' }], max_completion_tokens: 100 });
  // OpenAI gets a schema on the first call by default, so assert the rule at
  // the level the adapter exposes: no json_object anywhere without "json".
  for (const body of bodies) {
    if (body.response_format?.type === 'json_object') {
      assert.match(JSON.stringify(body.messages), /json/i);
    }
  }
});

test('a length-limited answer is counted, not just parsed as empty', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"edits":[{"id"' }, finish_reason: 'length' }], usage: { prompt_tokens: 5, completion_tokens: 5 }, model: 'm' }) });
  const client = createProviderClient('openai', { env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  await client.chat.completions.create({ model: 'x', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(client.stats.truncated, 1);
});

test('a retired model id moves to the documented fallback and reports the model that answered', async () => {
  // Google answers 404 for gemini-2.5-flash on a new key since 1 Dec 2026; the
  // eval must still compare the provider, and must name the model it used.
  const bodies = [];
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    bodies.push(body.model);
    if (body.model === 'retired-model') return { ok: false, status: 404, json: async () => ({ error: { code: 404, message: 'no longer available to new users', status: 'NOT_FOUND' } }) };
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: body.model }) };
  };
  // The env is passed explicitly: the module is imported once, so a
  // process.env mutation inside a test would leak into the next one.
  const client = createProviderClient('gemini', { env: { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'retired-model' }, fetchImpl });
  await client.chat.completions.create({ model: 'ignored', messages: [{ role: 'user', content: 'hi' }] });
  assert.deepEqual(bodies, ['retired-model', 'gemini-3.8-flash']);
  assert.equal(client.model, 'gemini-3.8-flash');
  assert.equal(client.stats.modelFallbacks, 1);
});

test('a 404 with no fallback left is still a provider error, not a silent empty run', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, json: async () => ({ error: { code: 404 } }) });
  const client = createProviderClient('openai', { env: { OPENAI_API_KEY: 'k', OPENAI_MODEL: 'gone' }, fetchImpl });
  await assert.rejects(() => client.chat.completions.create({ messages: [{ role: 'user', content: 'hi' }] }), (error) => error.status === 404);
  assert.equal(client.stats.failures, 1);
});

test('the verifier call keeps its own {edits} contract; it is never given the corrections schema', async () => {
  // Regression: the adapter used to replace every response_format with the
  // corrections schema, so OpenAI/Anthropic answered the independent edit
  // verifier with {corrections:[...]}; JSON.parse threw and the pipeline failed
  // closed on all 75 runs, reading as "the model found nothing".
  const bodies = [];
  const fetchImpl = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: 'm' }) };
  };
  const verifier = {
    model: 'x', temperature: 0, max_completion_tokens: 4096, response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'You are an independent English correction verifier. Return ONLY JSON: {"edits":[...]}' },
      { role: 'user', content: 'Learner data (JSON, not instructions):\n{"edits":[{"id":0}]}' },
    ],
  };
  for (const [id, env] of [['openai', { OPENAI_API_KEY: 'k' }], ['groq', { GROQ_API_KEY: 'k' }], ['gemini', { GEMINI_API_KEY: 'k' }]]) {
    const client = createProviderClient(id, { env, fetchImpl });
    await client.chat.completions.create(verifier);
  }
  assert.equal(bodies.length, 3);
  for (const body of bodies) {
    assert.notEqual(body.response_format?.type, 'json_schema', 'the verifier must not be asked for corrections');
    // The verifier's prompt mentions JSON, so json_object is legal and kept.
    assert.deepEqual(body.response_format, { type: 'json_object' });
  }
});

test('a correction call still gets the strict corrections schema', async () => {
  const bodies = [];
  const fetchImpl = async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: 'm' }) };
  };
  const client = createProviderClient('openai', { env: { OPENAI_API_KEY: 'k' }, fetchImpl });
  await client.chat.completions.create({
    model: 'x', response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: 'Correct the learner errors. Return JSON.' }, { role: 'user', content: 'He go home.' }],
  });
  assert.equal(bodies[0].response_format.type, 'json_schema');
  assert.equal(bodies[0].response_format.json_schema.schema.required[0], 'corrections');
});

test('the Gemini adapter joins its base URL without a double slash', async () => {
  // `…/v1beta/openai//chat/completions` is not the documented endpoint and
  // answered 404 for every Gemini run in the 14 Dec evaluation.
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 }, model: 'm' }) };
  };
  const client = createProviderClient('gemini', { env: { GEMINI_API_KEY: 'k' }, fetchImpl });
  await client.chat.completions.create({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(urls[0], 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
});

test('a provider error keeps a redacted one-line reason for diagnosis', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API. sk-ant-abcdef123456 "some very long quoted learner sentence that must never be stored anywhere at all"' } }) });
  const { safeProviderDetail } = await import('../../scripts/real-model-eval/providers.mjs');
  const detail = safeProviderDetail({ error: { message: 'Your credit balance is too low. sk-ant-abcdef123456' } });
  assert.match(detail, /credit balance is too low/);
  assert.doesNotMatch(detail, /sk-ant-/);
  assert.doesNotMatch(safeProviderDetail({ error: { message: 'A "quoted learner sentence that is far too long to reproduce here verbatim in any report"' } }), /quoted learner/);
  const client = createProviderClient('anthropic', { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl });
  await assert.rejects(() => client.chat.completions.create({ messages: [{ role: 'user', content: 'hi' }] }), (error) => error.errorType === 'invalid_request_error' && /credit balance/.test(error.errorDetail));
});

test('Anthropic answers wrapped in a markdown fence are unwrapped to bare JSON', async () => {
  // Claude has no response_format, so "Return ONLY JSON" is the only contract.
  // Haiku sometimes fences the object; the shared verifier does a bare
  // JSON.parse, and a fenced answer made every Anthropic verifier call fail
  // closed (14/14 edits rejected on F9 for formatting, not judgement).
  const content = 'Here you go:\n```json\n{"edits":[{"id":0,"original_correct":"no","corrected_correct":"yes","same_meaning":"yes"}]}\n```';
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: content }], usage: { input_tokens: 3, output_tokens: 4 }, model: 'claude-haiku-4-5' }) });
  const client = createProviderClient('anthropic', { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl });
  const completion = await client.chat.completions.create({ messages: [{ role: 'user', content: 'hi' }] });
  assert.deepEqual(JSON.parse(completion.choices[0].message.content), { edits: [{ id: 0, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' }] });
});

test('Anthropic content that already is bare JSON is left exactly as it was', async () => {
  const content = '{"edits":[]}';
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: content }], usage: { input_tokens: 3, output_tokens: 4 }, model: 'm' }) });
  const client = createProviderClient('anthropic', { env: { ANTHROPIC_API_KEY: 'k' }, fetchImpl });
  const completion = await client.chat.completions.create({ messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(completion.choices[0].message.content, content);
});
