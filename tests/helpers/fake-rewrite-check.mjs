import { loadAppModule } from './load-app-module.mjs';

/**
 * The real shared AI check (lib/b1b2/rewrite-ai-check.ts) with a fake model.
 * `answer(messages)` returns the JSON the model would send, or throws.
 */
export async function fakeRewriteCheck(answer, { hasKey = true } = {}) {
  const asked = [];
  const real = await loadAppModule('lib/b1b2/rewrite-ai-check.ts', {
    './groq-json': {
      createGroqJsonCompletion: async (_client, { messages, model, temperature }) => {
        asked.push({ messages, model, temperature });
        return { parsed: await answer(messages), promptTokens: 1, completionTokens: 1 };
      },
    },
  });
  return { ...real, asked, checkRewriteWithAi: async (input) => (hasKey ? real.checkRewriteWithAi(input, {}) : null) };
}
