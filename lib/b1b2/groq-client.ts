/**
 * The ONE Groq client for the app. Every AI call to Groq goes through here, so
 * no learner waits behind "Checking…" for minutes.
 *
 * - One request from a learner has one total time limit, shared by every call
 *   it makes. Make a new client for each request.
 * - Each call has its own limit too, and at most one retry inside that limit.
 *   Only a quick failure is tried again, never a call that was already slow.
 *
 * The total leaves room for saving, so the learner waits about 60 seconds at
 * the most. After that the route says honestly that it could not check.
 *
 * The SDK's own defaults are one minute and two retries, which is three
 * minutes, and its timer stops when the answer starts to arrive. That is why
 * the limits are kept here. tests/unit/groq-client.test.mjs checks that no
 * other app file makes a Groq client.
 */
import Groq from 'groq-sdk';

export const AI_TIME_LIMITS = Object.freeze({
  /** One question to a text model, with its retry. */
  textMs: 20_000,
  /** One recording, with its retry. */
  transcriptionMs: 20_000,
  /** Everything for one learner request: transcription, marking, extra passes. */
  requestMs: 50_000,
  /** A learner request that asks only one short question. */
  shortRequestMs: 30_000,
});

/** Wait this long before the retry, unless the provider asks for a little more. */
const RETRY_WAIT_MS = 500;
const LONGEST_RETRY_WAIT_MS = 3_000;
/** A retry with less time than this left cannot give an answer. */
const SHORTEST_USEFUL_MS = 1_000;

/** The name is what `provider-errors.mjs` recognises as a timeout. */
export class AiTimeoutError extends Error {
  constructor() {
    super('The AI request timed out.');
    this.name = 'AiTimeoutError';
  }
}

export type GroqClient = Groq;
type RequestOptions = { maxRetries?: number };
type ProviderError = { status?: number; name?: string; headers?: { get?: (name: string) => string | null } };

/** How long to wait before the one retry, or null when a retry cannot help. */
function retryWait(error: unknown): number | null {
  const { status, name, headers } = (error ?? {}) as ProviderError;
  if (status === undefined) return name === 'APIConnectionError' || (error as Error)?.constructor?.name === 'APIConnectionError' ? RETRY_WAIT_MS : null;
  if (status !== 408 && status !== 409 && status !== 429 && status < 500) return null;
  const asked = Number(headers?.get?.('retry-after')) * 1000;
  if (!(asked > 0)) return RETRY_WAIT_MS;
  return asked <= LONGEST_RETRY_WAIT_MS ? asked : null;
}

export function createGroqClient({ apiKey, totalMs = AI_TIME_LIMITS.requestMs, limits = AI_TIME_LIMITS }: {
  apiKey: string | undefined;
  totalMs?: number;
  /** Shorter limits, for tests. */
  limits?: Pick<typeof AI_TIME_LIMITS, 'textMs' | 'transcriptionMs'> | { textMs: number; transcriptionMs: number };
}): GroqClient {
  const sdk = new Groq({ apiKey, maxRetries: 0 });
  const requestEnds = Date.now() + totalMs;

  async function ask<T>(call: (options: { signal: AbortSignal; timeout: number; maxRetries: 0 }) => PromiseLike<T>, limitMs: number, retries: number): Promise<T> {
    const ends = Math.min(requestEnds, Date.now() + limitMs);
    for (let retry = 0; ; retry += 1) {
      const left = ends - Date.now();
      if (left <= 0) throw new AiTimeoutError();
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        // The race ends the wait even if the connection ignores the signal.
        return await Promise.race([
          call({ signal: controller.signal, timeout: left, maxRetries: 0 }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => { reject(new AiTimeoutError()); controller.abort(); }, left);
          }),
        ]);
      } catch (error) {
        const wait = retry < retries ? retryWait(error) : null;
        if (wait === null || ends - Date.now() < wait + SHORTEST_USEFUL_MS) throw error;
        await new Promise((resolve) => { setTimeout(resolve, wait); });
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const retriesFor = (options?: RequestOptions) => Math.min(options?.maxRetries ?? 1, 1);
  return {
    chat: { completions: { create: (params: never, options?: RequestOptions) =>
      ask((limited) => sdk.chat.completions.create(params, limited), limits.textMs, retriesFor(options)) } },
    audio: { transcriptions: { create: (params: never, options?: RequestOptions) =>
      ask((limited) => sdk.audio.transcriptions.create(params, limited), limits.transcriptionMs, retriesFor(options)) } },
  } as unknown as GroqClient;
}
