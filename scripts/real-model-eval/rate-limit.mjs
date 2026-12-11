/** Wrap the actual SDK call. No parallel requests, including retries and fallback models. */
export function pacedCompletion(create, { wait = ms => new Promise(resolve => setTimeout(resolve, ms)), intervalMs = 1500, backoffMs = 4000, maxRetries = 4 } = {}) {
  const stats = { calls: 0, attempts: 0, retried: 0, failed: 0 };
  let queue = Promise.resolve();
  const call = params => {
    const operation = queue.then(async () => {
      stats.calls++;
      for (let attempt = 0; ; attempt++) {
        await wait(intervalMs + (attempt ? backoffMs * 2 ** (attempt - 1) : 0));
        stats.attempts++;
        try { return await create(params); }
        catch (error) {
          const status = Number(error?.status);
          if (attempt >= maxRetries || !(status === 429 || status >= 500 && status <= 599)) { stats.failed++; throw error; }
          stats.retried++;
        }
      }
    });
    queue = operation.catch(() => {});
    return operation;
  };
  return { call, stats };
}
