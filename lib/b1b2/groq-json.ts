import type Groq from 'groq-sdk';
import type { ChatCompletionMessageParam } from 'groq-sdk/resources/chat/completions';

const DEFAULT_MODEL = 'openai/gpt-oss-20b';
const LARGE_MODEL = 'openai/gpt-oss-120b';

/** The last backup is always a different model from the one that just failed. */
const lastBackupFor = (model: string) => (model === LARGE_MODEL ? DEFAULT_MODEL : LARGE_MODEL);

export function parseJsonObjectFromText(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Model returned an empty response.');
  }

  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!trimmed) {
    throw new Error('Model returned an empty response.');
  }

  try {
    const direct = JSON.parse(trimmed) as unknown;
    if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
      return direct as Record<string, unknown>;
    }
  } catch {
    /* Fall through to balanced-brace extraction */
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = trimmed.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(sliced) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }

  throw new Error('Model response did not contain a valid JSON object.');
}

function isJsonValidateError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const anyErr = err as { status?: number; message?: string; error?: { code?: string; error?: { code?: string } } };
  const code = anyErr.error?.code ?? anyErr.error?.error?.code ?? '';
  const msg = String(anyErr.message ?? '');
  return (
    code === 'json_validate_failed' ||
    msg.includes('json_validate_failed') ||
    (anyErr.status === 400 && /failed to validate json/i.test(msg))
  );
}

export interface GroqJsonResult {
  parsed: Record<string, unknown>;
  promptTokens: number;
  completionTokens: number;
  modelUsed: string;
  fallbackUsed?: boolean;
}

/** Production passes the Groq SDK; the task-39 eval passes a provider adapter
 * behind the same `chat.completions.create` shape. */
export type JsonCompletionClient = Pick<Groq, 'chat'>;

export async function createGroqJsonCompletion(
  groq: JsonCompletionClient,
  params: {
    model?: string;
    fallbackModel?: string;
    /** Ask these models in this order until one answer is good (task 50). */
    models?: readonly string[];
    /** With `models`: is this answer good enough? If not, the next one is asked. */
    accept?: (parsed: Record<string, unknown>) => boolean;
    messages: ChatCompletionMessageParam[];
    temperature?: number;
    maxCompletionTokens?: number;
    reasoningEffort?: 'low' | 'medium' | 'high';
  },
): Promise<GroqJsonResult> {
  const primaryModel = params.model ?? DEFAULT_MODEL;
  const maxCompletionTokens = Math.max(params.maxCompletionTokens ?? 4096, 1024);
  const temperature = params.temperature ?? 0.25;
  const reasoningEffort = params.reasoningEffort ?? 'low';

  let promptTokens = 0;
  let completionTokens = 0;

  if (params.models?.length) {
    const { models, accept } = params;
    let refused: GroqJsonResult | null = null;
    let failure: unknown;
    let down: string | null = null;
    for (const [index, model] of models.entries()) {
      // A model that is busy or down is not asked again at once.
      if (model === down) continue;
      let res;
      try {
        // The same question at temperature 0 gives the same bad answer.
        res = await groq.chat.completions.create({ model, messages: params.messages, temperature: index ? Math.max(temperature, 0.3) : temperature,
          max_completion_tokens: maxCompletionTokens, reasoning_effort: reasoningEffort,
          include_reasoning: false, response_format: { type: 'json_object' } });
      } catch (err: unknown) {
        // Keep the first real provider error: it says what is wrong.
        if (!(failure as { status?: number } | undefined)?.status) failure = err;
        if (!isJsonValidateError(err)) down = model;
        continue;
      }
      promptTokens += res.usage?.prompt_tokens ?? 0;
      completionTokens += res.usage?.completion_tokens ?? 0;
      try {
        const parsed = parseJsonObjectFromText(res.choices[0]?.message?.content);
        const result = { parsed, promptTokens, completionTokens, modelUsed: model, fallbackUsed: model !== models[0] };
        if (!accept || accept(parsed)) return result;
        refused = result;
      } catch (err: unknown) {
        failure ??= err;
      }
    }
    // An answer that was refused is still an answer: the caller says so.
    if (refused) return { ...refused, promptTokens, completionTokens };
    throw failure;
  }

  // Feedback requests use the chosen model and fall back to 20B on a provider
  // or malformed-response error. Do not route these requests to a third model.
  if (params.fallbackModel && params.fallbackModel !== primaryModel) {
    for (const model of [primaryModel, params.fallbackModel]) {
      let res;
      try {
        res = await groq.chat.completions.create({ model, messages: params.messages, temperature,
          max_completion_tokens: maxCompletionTokens, reasoning_effort: reasoningEffort,
          include_reasoning: false, response_format: { type: 'json_object' } });
      } catch (err: unknown) {
        // Connection and timeout errors may have no HTTP status. Only catch
        // the provider call, so local programming errors are not hidden.
        if (model !== primaryModel) throw err;
        console.warn('[feedback] Primary provider failed; using fallback model.');
        continue;
      }
      promptTokens += res.usage?.prompt_tokens ?? 0;
      completionTokens += res.usage?.completion_tokens ?? 0;
      // Never silent: a cut answer is not valid JSON, so the next model is asked.
      if (res.choices[0]?.finish_reason === 'length') console.warn('[feedback] An answer was cut off at the token limit.', JSON.stringify({ model, maxCompletionTokens }));
      try {
        return { parsed: parseJsonObjectFromText(res.choices[0]?.message?.content), promptTokens,
          completionTokens, modelUsed: model, fallbackUsed: model !== primaryModel };
      } catch (err: unknown) {
        const malformed = err instanceof SyntaxError || (err instanceof Error && /empty response|valid JSON/i.test(err.message));
        if (model !== primaryModel || !malformed) throw err;
        console.warn('[feedback] Primary returned invalid JSON; using fallback model.');
      }
    }
    throw new Error('Feedback models unavailable.');
  }

  try {
    const res = await groq.chat.completions.create({
      model: primaryModel,
      messages: params.messages,
      temperature,
      max_completion_tokens: maxCompletionTokens,
      reasoning_effort: reasoningEffort,
      include_reasoning: false,
      response_format: { type: 'json_object' },
    });
    promptTokens += res.usage?.prompt_tokens ?? 0;
    completionTokens += res.usage?.completion_tokens ?? 0;

    const parsed = parseJsonObjectFromText(res.choices[0]?.message?.content);
    return { parsed, promptTokens, completionTokens, modelUsed: primaryModel };
  } catch (err: unknown) {
    if (!isJsonValidateError(err) && err instanceof SyntaxError === false && !(err instanceof Error && /empty response|valid JSON/i.test(err.message))) {
      throw err;
    }
  }

  // Retry 1: same reasoning model without strict json_object validation, extracting JSON from text
  try {
    const retryRes = await groq.chat.completions.create({
      model: primaryModel,
      messages: params.messages,
      temperature,
      max_completion_tokens: Math.max(maxCompletionTokens, 4096),
      reasoning_effort: 'low',
      include_reasoning: false,
    });
    promptTokens += retryRes.usage?.prompt_tokens ?? 0;
    completionTokens += retryRes.usage?.completion_tokens ?? 0;

    const parsed = parseJsonObjectFromText(retryRes.choices[0]?.message?.content);
    return { parsed, promptTokens, completionTokens, modelUsed: primaryModel };
  } catch {
    /* Ask the last backup model */
  }

  // Retry 2: a different model. It also reasons, and its reasoning uses tokens
  // too, so it gets enough room for the answer.
  const backupModel = lastBackupFor(primaryModel);
  const fallbackRes = await groq.chat.completions.create({
    model: backupModel,
    messages: params.messages,
    temperature,
    max_completion_tokens: Math.max(maxCompletionTokens, 4096),
    reasoning_effort: 'low',
    include_reasoning: false,
    response_format: { type: 'json_object' },
  });
  promptTokens += fallbackRes.usage?.prompt_tokens ?? 0;
  completionTokens += fallbackRes.usage?.completion_tokens ?? 0;

  const parsed = parseJsonObjectFromText(fallbackRes.choices[0]?.message?.content);
  return { parsed, promptTokens, completionTokens, modelUsed: backupModel };
}
