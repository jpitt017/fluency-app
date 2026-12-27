/**
 * Task 50: a hard spend stop for one eval run. The most a request can cost is
 * set aside before it is sent; a request that could pass the limit is not sent.
 * After any stop, nothing more goes to Groq.
 */

/** Dollars per million tokens: the higher of the two prices Groq has published. */
export const PRICES = Object.freeze({
  'openai/gpt-oss-120b': { input: 0.33, output: 0.71 },
  'openai/gpt-oss-20b': { input: 0.17, output: 0.36 },
});

export const STOP_MESSAGES = Object.freeze({
  requests: 'STOPPED: this test reached its limit of requests.',
  budget: 'STOPPED: the next request could pass this test\'s budget, so it was not sent.',
  spend_limit: "STOPPED: Groq's spend limit is reached. The live app uses the same Groq account, so its feedback can fail too. Raise the limit or wait for it to reset in the Groq console, then start the test again.",
  rate_limit: "STOPPED: Groq's rate limit is still reached after several waits. The live app shares this limit. Start the test again later.",
  key: 'STOPPED: Groq did not accept the GitHub secret GROQ_API_KEY.',
});

export class EvalStopped extends Error {
  constructor(reason) { super(STOP_MESSAGES[reason]); this.name = 'EvalStopped'; this.reason = reason; }
}

/** An SDK error can hold the key and an account id, so only these parts leave here. */
export function safeError(error) {
  const body = error?.error?.error ?? error?.error ?? {};
  const clean = (value, max) => String(value ?? '').replace(/\b(?:org|gsk|req|key|proj|project)_[A-Za-z0-9]+/g, '[hidden]').slice(0, max);
  return {
    status: Number(error?.status) || null,
    code: clean(body.code ?? error?.code, 80) || null,
    type: clean(body.type ?? error?.errorType, 80) || null,
    message: clean(body.message ?? error?.message, 300),
    ...(typeof body.failed_generation === 'string' ? { failedGeneration: clean(body.failed_generation, 6000) } : {}),
  };
}

/** Groq answers a reached spend limit with status 400, not 429. */
export const isSpendLimit = ({ code, type, message }) => /spend[_ -]?(?:limit|cap)|blocked_api_access/i.test(`${code} ${type} ${message}`);

const usd = ({ input, output }, tokensIn, tokensOut) => (tokensIn * input + tokensOut * output) / 1e6;

export function createBudget(limitUsd) {
  const state = { limitUsd, spentUsd: 0, requests: 0, stopped: null, byModel: {} };
  const stop = (reason) => { state.stopped ??= reason; return new EvalStopped(state.stopped); };
  const add = (model, cost, tokensIn = 0, tokensOut = 0) => {
    state.spentUsd += cost;
    const row = state.byModel[model] ??= { requests: 0, input: 0, output: 0, usd: 0 };
    row.requests += 1; row.input += tokensIn; row.output += tokensOut; row.usd += cost;
  };
  /** Wrap the SDK call. One request at a time: the pacing queue sees to that. */
  const guard = (create) => async (params) => {
    if (state.stopped) throw stop(state.stopped);
    const price = PRICES[params.model];
    if (!price || !(params.max_completion_tokens > 0)) throw new Error('This eval has no price or token limit for the request.');
    // Two bytes a token is far more than English or Spanish needs.
    const worst = usd(price, Buffer.byteLength(JSON.stringify(params.messages)) / 2 + 200, params.max_completion_tokens);
    if (state.spentUsd + worst > limitUsd) throw stop('budget');
    state.requests += 1;
    try {
      const result = await create(params);
      const { prompt_tokens: tokensIn, completion_tokens: tokensOut } = result.usage ?? {};
      const known = Number.isFinite(tokensIn) && Number.isFinite(tokensOut);
      add(params.model, known ? usd(price, tokensIn, tokensOut) : worst, known ? tokensIn : 0, known ? tokensOut : 0);
      return result;
    } catch (error) {
      const safe = safeError(error);
      if (isSpendLimit(safe)) throw stop('spend_limit');
      if (safe.status === 401 || safe.status === 403) throw stop('key');
      // A refusal at the door is free. Anything else may have been charged.
      if (safe.status !== 429 && !(safe.status === 400 && safe.code !== 'json_validate_failed')) add(params.model, worst);
      throw error;
    }
  };
  return { state, stop, guard };
}
