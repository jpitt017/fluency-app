/**
 * Task 39 · A1: provider adapters for the CORRECTION call (and the verifier).
 *
 * Every provider is wrapped into the same client shape that the production
 * pipeline already speaks — `{ chat: { completions: { create(params) } } }`
 * returning an OpenAI-style completion — so the correction step keeps ONE
 * prompt, ONE JSON contract, ONE set of validators, guards, verifier and edit
 * extraction. Nothing here is imported by application code: the adapters are
 * eval-only and no production route can reach them.
 *
 * Translation is deliberately small and explicit:
 *  - `max_completion_tokens` → `max_tokens` for Anthropic and Gemini.
 *  - `reasoning_effort` / `include_reasoning` are Groq-only and are dropped.
 *  - `response_format` is sent only where the provider documents JSON mode;
 *    elsewhere the prompt's JSON contract plus the shared parser is used.
 *
 * Prices are USD per million tokens, standard (non-batch) list rates checked
 * on 14 December 2026 unless the line says otherwise. They feed the report's
 * cost column; they are never used for billing or quota.
 */

export const PRICES_CHECKED = '14 December 2026';

/** Groq figures are the ones this repository recorded on 11 December 2026
 * (console.groq.com/docs/models) and uses in the existing comparison. */
export const PROVIDERS = {
  groq: {
    id: 'groq',
    label: 'Groq gpt-oss-120b (current baseline)',
    model: 'openai/gpt-oss-120b',
    kind: 'openai-compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKeyEnv: 'GROQ_API_KEY',
    // Groq documents strict json_schema for gpt-oss (Structured Outputs).
    jsonSchema: 'corrections',
    groqReasoning: true,
    price: { input: 0.33, output: 0.71, checked: '11 December 2026 (repo record)' },
    terms: 'https://console.groq.com/docs/legal',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini Flash',
    // Task 39 names "Gemini 2.x Flash". On 1 Dec 2026 Google started routing
    // gemini-2.5-flash requests to gemini-3.5-flash-lite (same $0.30/$2.50
    // list price), and a new key may get a 404 on the 2.5 id itself. The
    // evaluated model is therefore gemini-3.5-flash-lite — Google's documented
    // replacement for 2.5 Flash — with GEMINI_MODEL overriding it, and the
    // report prints the model id that answered. `fallbackModels` is tried only
    // on a 404, so one retired id cannot erase the provider.
    model: 'gemini-3.5-flash-lite',
    modelEnv: 'GEMINI_MODEL',
    fallbackModels: ['gemini-3.8-flash'],
    kind: 'openai-compatible',
    // No trailing slash: the adapter joins `${baseUrl}/chat/completions`, and
    // `…/openai//chat/completions` answers 404 on Google's gateway.
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKeyEnv: 'GEMINI_API_KEY',
    // Gemini's OpenAI compatibility layer follows response_format; the
    // provider's own JSON mode is documented for supported models, so a
    // schema refusal falls back to the prompt contract (see request()).
    jsonSchema: 'corrections',
    // List price of gemini-3.5-flash-lite on 14 Dec 2026 ($0.30 / $2.50).
    price: { input: 0.30, output: 2.50, checked: PRICES_CHECKED },
    terms: 'https://ai.google.dev/gemini-api/terms',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude Haiku 4.5',
    model: 'claude-haiku-4-5',
    modelEnv: 'ANTHROPIC_MODEL',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    // Anthropic has no response_format; the prompt's JSON contract is the mode.
    jsonMode: 'none',
    price: { input: 1.00, output: 5.00, checked: PRICES_CHECKED },
    terms: 'https://www.anthropic.com/legal/commercial-terms',
  },
  sonnet: {
    id: 'sonnet',
    label: 'Anthropic Claude Sonnet 4.5 (ceiling)',
    model: process.env.ANTHROPIC_SONNET_MODEL || 'claude-sonnet-4-5',
    kind: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    jsonMode: 'none',
    ceiling: true,
    price: { input: 3.00, output: 15.00, checked: PRICES_CHECKED },
    terms: 'https://www.anthropic.com/legal/commercial-terms',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI GPT-4.1-mini',
    // OpenAI marks gpt-4.1-mini deprecated; OPENAI_MODEL lets the eval run the
    // current small model (for example gpt-5-mini) without a code change.
    model: 'gpt-4.1-mini',
    modelEnv: 'OPENAI_MODEL',
    kind: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKeyEnv: 'OPENAI_API_KEY',
    // OpenAI documents json_schema structured outputs; the fallback keeps the
    // eval running if a model id without support is chosen via OPENAI_MODEL.
    jsonSchema: 'corrections',
    price: { input: 0.40, output: 1.60, checked: PRICES_CHECKED },
    terms: 'https://openai.com/policies/',
  },
};

/**
 * The same JSON contract the prompts already describe. Strict providers put it
 * in the request; the shared parser and validators still check the answer.
 */
export const CORRECTIONS_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['corrections'],
  properties: {
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['original', 'corrected_sentence', 'error_category', 'explanation', 'severity'],
        properties: {
          original: { type: 'string' },
          corrected_sentence: { type: 'string' },
          error_category: { type: 'string' },
          explanation: { type: 'string' },
          severity: { type: 'string', enum: ['minor', 'moderate', 'major'] },
        },
      },
    },
  },
};

export const PROVIDER_ORDER = ['groq', 'gemini', 'anthropic', 'sonnet', 'openai'];

/** The correction providers the eval runs by default (sonnet is the ceiling
 * and is opt-in, because it is the most expensive). */
export const DEFAULT_PROVIDERS = ['groq', 'gemini', 'anthropic', 'openai'];

export function providerModel(provider) {
  return provider.model;
}

/** Missing key → the eval skips the provider and says so; it never guesses. */
export function providerAvailability(env = process.env) {
  return PROVIDER_ORDER.map((id) => {
    const provider = PROVIDERS[id];
    return { id, label: provider.label, model: (provider.modelEnv && env[provider.modelEnv]) || provider.model, available: Boolean(env[provider.apiKeyEnv]) };
  });
}

function statusOf(response) {
  return Number(response?.status ?? 0) || undefined;
}

function safeProviderMessage(body) {
  // Provider error text can echo the request; keep only a short, printable
  // code or type. The eval never stores or prints learner text.
  const candidate = body?.error?.code ?? body?.error?.type ?? body?.error?.status ?? body?.type ?? '';
  return /^[A-Za-z0-9_.-]{1,60}$/.test(String(candidate)) ? String(candidate) : 'provider_error';
}

/**
 * For diagnosis only: the provider's own one-line reason, redacted so it can
 * never carry learner text or a key. Anthropic's 400s differ only in this
 * sentence ("credit balance is too low", "temperature is deprecated for this
 * model", …), and dropping it once cost two whole runs.
 */
export function safeProviderDetail(body) {
  const raw = String(body?.error?.message ?? '');
  if (!raw) return '';
  const oneLine = raw.replace(/\s+/g, ' ').slice(0, 160);
  // Drop anything that looks like a key or a quoted request fragment.
  const redacted = oneLine.replace(/(sk-|AIza)[A-Za-z0-9_-]+/g, '[redacted]').replace(/"[^"]{40,}"/g, '"[…]"');
  return /^[\x20-\x7e£€$]{1,160}$/.test(redacted) ? redacted : '';
}

function asCompletion({ content, inputTokens, outputTokens, model, finishReason = 'stop' }) {
  return {
    id: `eval-${Date.now()}`,
    model,
    choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason ?? 'stop' }],
    usage: { prompt_tokens: inputTokens ?? 0, completion_tokens: outputTokens ?? 0 },
  };
}

function openAiMessages(messages) {
  return (Array.isArray(messages) ? messages : []).map((message) => ({
    role: message.role,
    content: typeof message.content === 'string' ? message.content : String(message.content ?? ''),
  }));
}

/** OpenAI's documented condition for accepting `response_format: json_object`. */
function jsonWordPresent(messages) {
  return (messages ?? []).some((message) => /json/i.test(String(message?.content ?? '')));
}

function anthropicBody(params, model) {
  const system = (params.messages ?? [])
    .filter((message) => message.role === 'system')
    .map((message) => String(message.content ?? ''))
    .join('\n\n');
  const messages = (params.messages ?? [])
    .filter((message) => message.role !== 'system')
    .map((message) => ({ role: message.role === 'assistant' ? 'assistant' : 'user', content: String(message.content ?? '') }));
  return {
    model,
    max_tokens: Math.max(Number(params.max_completion_tokens ?? params.max_tokens ?? 4096), 256),
    temperature: params.temperature ?? 0.25,
    ...(system ? { system } : {}),
    messages,
  };
}

function anthropicCompletion(payload, model) {
  let content = (Array.isArray(payload?.content) ? payload.content : [])
    .filter((block) => block?.type === 'text')
    .map((block) => String(block.text ?? ''))
    .join('\n')
    .trim();
  /*
   * Claude has no response_format, so the prompt's "Return ONLY JSON" is the
   * whole contract. In practice Haiku sometimes wraps that JSON in a markdown
   * fence or puts a sentence in front of it. The shared verifier does a bare
   * JSON.parse (production's Groq client sets json_object so Groq never adds
   * prose), so without this the verifier JSON.parse fails on every Anthropic
   * run and the pipeline fails closed: 14 of 14 edits rejected on F9 for
   * formatting, not judgement. Extract the one JSON object the prompt asked
   * for and leave anything else untouched.
   */
  if (!/^\s*[{[]/.test(content)) {
    const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    const body = fenced ? fenced[1].trim() : content;
    const start = body.search(/[{[]/);
    if (start >= 0) {
      const candidate = body.slice(start).trim();
      try {
        JSON.parse(candidate);
        content = candidate;
      } catch {
        const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
        if (end > start) {
          try {
            const sliced = body.slice(start, end + 1);
            JSON.parse(sliced);
            content = sliced;
          } catch { /* leave the raw text: the caller reports invalid JSON */ }
        }
      }
    }
  }
  const usage = payload?.usage ?? {};
  return asCompletion({
    content,
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    model: payload?.model ?? model,
  });
}

/**
 * One adapter per provider. `create(params, options)` accepts the exact
 * params the production pipeline sends and resolves to an OpenAI-style
 * completion. `stats` records what the adapter itself saw (calls, failures,
 * token totals) so the report can separate provider faults from guards.
 */
export function createProviderClient(providerId, { env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error(`Unknown provider: ${providerId}`);
  const apiKey = env[provider.apiKeyEnv];
  if (!apiKey) throw Object.assign(new Error(`Missing ${provider.apiKeyEnv}`), { provider: providerId, missingKey: true });
  if (typeof fetchImpl !== 'function') throw new Error('No fetch implementation');

  const stats = { calls: 0, failures: 0, inputTokens: 0, outputTokens: 0, latencyMs: [], schemaFallbacks: 0, truncated: 0, modelFallbacks: 0 };
  const calls = [];
  let plainJson = false;
  // The model this run actually addressed, which may be a fallback after a
  // 404; the report prints it, and a stale id therefore cannot hide.
  // `createProviderClient` takes the env per call, so the override has to be
  // read here and not when the module was first imported.
  const configuredModel = (provider.modelEnv && env[provider.modelEnv]) || provider.model;
  let model = configuredModel;
  let modelTried = 0;

  async function request(params) {
    const started = now();
    const isAnthropic = provider.kind === 'anthropic';
    const url = isAnthropic ? `${provider.baseUrl}/messages` : `${provider.baseUrl}/chat/completions`;
    const body = isAnthropic
      ? anthropicBody(params, model)
      : (() => {
          const payload = {
            model,
            messages: openAiMessages(params.messages),
            temperature: params.temperature ?? 0.25,
            // The correction call asks for up to 4096; a provider that reasons
            // before answering needs headroom, and a cut-off answer surfaces as
            // invalid JSON. 8192 is the default cap for these eval adapters.
            max_tokens: Math.max(Number(params.max_completion_tokens ?? params.max_tokens ?? 4096), 8192),
          };
          if (provider.groqReasoning) {
            payload.reasoning_effort = params.reasoning_effort ?? 'low';
            payload.include_reasoning = false;
          }
          // Task 47: every Gemini request opts out of AI Studio request
          // storage, whatever the project setting says.
          if (provider.id === 'gemini') payload.store = false;
          /*
           * RESPECT THE CALLER'S CONTRACT. The pipeline sends two different
           * JSON shapes: the correction prompt returns
           * `{ corrections: [...] }`, and the independent edit verifier returns
           * `{ edits: [{id, original_correct, corrected_correct, same_meaning}] }`.
           * An earlier version replaced every response_format with the
           * corrections schema. OpenAI and Anthropic then answered the verifier
           * with a corrections object, `JSON.parse` threw in the verifier's
           * try/catch, and the pipeline failed closed on every run: 868 edits
           * read as "vetoed" when the verifier had never been asked the right
           * question. Only the correction call gets the corrections schema.
           */
          const askedFor = params.response_format;
          // The two callers use the same response_format (json_object), so the
          // shape is told apart by the prompt: only the verifier's system
          // message names it as an "independent English correction verifier".
          const isVerifierCall = payload.messages.some((message) => (message.role === 'system' || message.role === 'user')
            && /independent English correction verifier/i.test(String(message.content ?? '')));
          const isCorrectionCall = !isVerifierCall;
          if (provider.jsonSchema && !plainJson && isCorrectionCall) {
            // Structured output where the provider documents it; the prompt's
            // contract and the shared parser remain the fallback and the check.
            payload.response_format = {
              type: 'json_schema',
              json_schema: { name: 'corrections', strict: true, schema: CORRECTIONS_JSON_SCHEMA },
            };
          } else if (isCorrectionCall && !plainJson && jsonWordPresent(payload.messages)) {
            // OpenAI refuses json_object unless the conversation contains the
            // word "json". The corrected prompt says "JSON"; where it does not,
            // the prompt's own contract applies. Never replace a caller's
            // explicit schema with json_object.
            payload.response_format = { type: 'json_object' };
          } else if (askedFor && !plainJson) {
            // The verifier's contract ({edits:[{id,original_correct,
            // corrected_correct,same_meaning}]}) is passed through unchanged:
            // a json_object flag where the prompt lacks the word json would be
            // another 400, so the guard applies there too.
            payload.response_format = askedFor.type === 'json_object' && !jsonWordPresent(payload.messages)
              ? undefined
              : askedFor;
            if (payload.response_format === undefined) delete payload.response_format;
          }
          return payload;
        })();

    const headers = { 'content-type': 'application/json' };
    if (isAnthropic) {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (providerId === 'gemini') {
      headers.authorization = `Bearer ${apiKey}`;
    } else {
      headers.authorization = `Bearer ${apiKey}`;
    }

    stats.calls++;
    let response;
    try {
      response = await fetchImpl(url, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch {
      stats.failures++;
      throw Object.assign(new Error(`Network error (${providerId})`), { provider: providerId, status: 0 });
    }
    stats.latencyMs.push(now() - started);
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      /*
       * A retired model id answers 404; Google did exactly that for
       * gemini-2.5-flash on a new key. Move to the provider's documented
       * fallback once and record which id answered, rather than dropping the
       * provider from the comparison entirely.
       */
      const fallbacks = provider.fallbackModels ?? [];
      if (response.status === 404 && modelTried < fallbacks.length) {
        model = fallbacks[modelTried];
        modelTried++;
        stats.modelFallbacks = (stats.modelFallbacks ?? 0) + 1;
        return request({ ...params, __retried: true });
      }
      // A model or account without structured-output support must not lose a
      // whole run: retry once in plain JSON-object mode and record the shape.
      const code = safeProviderMessage(payload);
      const schemaRefused = body.response_format?.type === 'json_schema'
        && response.status === 400 && /json|schema|response_format/i.test(JSON.stringify(payload ?? {}));
      if (schemaRefused) {
        stats.schemaFallbacks = (stats.schemaFallbacks ?? 0) + 1;
        // Local flags only: the adapter owns its request body, so the retry
        // does not touch the params the pipeline sent.
        plainJson = true;
        return request({ ...params, __retried: true });
      }
      stats.failures++;
      stats.lastError = code;
      stats.lastErrorDetail = safeProviderDetail(payload);
      throw Object.assign(new Error(`Provider error (${providerId})`), {
        provider: providerId,
        status: statusOf(response),
        errorType: code,
        errorDetail: stats.lastErrorDetail,
      });
    }
    const completion = isAnthropic
      ? anthropicCompletion(payload, model)
      : asCompletion({
          content: payload?.choices?.[0]?.message?.content ?? '',
          inputTokens: payload?.usage?.prompt_tokens,
          outputTokens: payload?.usage?.completion_tokens,
          model: payload?.model ?? model,
          finishReason: payload?.choices?.[0]?.finish_reason,
        });
    // A truncated answer cannot parse; counting it separately keeps a token
    // cap from being read as a model that ignores the JSON contract.
    if (provider.kind === 'anthropic') {
      completion.choices[0].finish_reason = payload?.stop_reason === 'max_tokens' ? 'length' : (payload?.stop_reason ?? 'stop');
    }
    if (completion.choices[0].finish_reason === 'length') stats.truncated = (stats.truncated ?? 0) + 1;
    stats.inputTokens += completion.usage.prompt_tokens;
    stats.outputTokens += completion.usage.completion_tokens;
    calls.push({ ms: stats.latencyMs.at(-1), inputTokens: completion.usage.prompt_tokens, outputTokens: completion.usage.completion_tokens });
    return completion;
  }

  return {
    provider,
    // Getter so the model id reported is the one that finally answered.
    get model() { return model; },
    stats,
    // Per-call latency and tokens, so the report can state p95 per call.
    calls,
    chat: { completions: { create: async (params) => request(params) } },
  };
}

/** Approximate USD for a run, from the tokens the provider reported. */
export function estimateUsd(providerId, inputTokens, outputTokens) {
  const price = PROVIDERS[providerId]?.price;
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1e6;
}
