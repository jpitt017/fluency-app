import { runFixture, specs } from '../scripts/real-model-eval/run-providers.mjs';

function anThrowCheck(id) {
  const spec = specs.find((s) => s.id === id);
  const bodies = [];
  const client = {
    provider: { id: 'anthropic', label: 'Anthropic', model: 'claude-haiku-4-5' },
    model: 'claude-haiku-4-5',
    stats: { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, latencyMs: [], schemaFallbacks: 0, truncated: 0, modelFallbacks: 0 },
    calls: [],
    chat: { completions: { create: async (params) => {
      bodies.push(JSON.parse(JSON.stringify(params)));
      const sys = String(params.messages?.[0]?.content ?? '');
      let content = JSON.stringify({ corrections: [], feedback: 'ok', nextStep: 'ok' });
      if (/independent English correction verifier/i.test(sys)) content = JSON.stringify({ edits: [] });
      return { choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
    } } },
  };
  return { spec, client, bodies };
}

for (const id of ['F9', 'F14']) {
  const { spec, client, bodies } = anThrowCheck(id);
  try {
    const res = await runFixture(spec, { provider: client.provider, correctionClient: client });
    console.log(id, 'ok complete=', res.complete);
  } catch (e) {
    console.log(id, 'THREW', e.message);
  }
  console.log('  calls:', bodies.length);
  bodies.forEach((b, i) => {
    const msgs = (b.messages ?? []).map((m) => ({ role: m.role, len: String(m.content ?? '').length, head: String(m.content ?? '').slice(0, 60) }));
    console.log('  call', i, 'roles:', msgs.map((m) => m.role).join(','), 'len:', msgs.map((m) => m.len).join(','), 'maxTok:', b.max_completion_tokens, 'temp:', b.temperature);
  });
}
