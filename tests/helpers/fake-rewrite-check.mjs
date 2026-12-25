import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as learnerGrammarReasons from '../../lib/curriculum/learner-grammar-reasons.mjs';
import * as openAnswer from '../../lib/curriculum/open-answer.mjs';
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

const source = ts.transpileModule(readFileSync(new URL('../../lib/curriculum/open-answer-check.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

export const AI_RIGHT = { fixed: true, correctEnglish: true, reason: 'This is good English.' };
export const AI_WRONG = { fixed: false, correctEnglish: false, reason: 'One word is not right here.' };
export const AI_OTHER = { fixed: false, correctEnglish: true, reason: 'This changes the meaning.' };

/**
 * The real lib/curriculum/open-answer-check.ts with a fake AI and allowance.
 * `verdict` is an AI answer or a function of the input; null means no verdict,
 * and throwing means that the AI is down.
 */
export function fakeOpenAnswerCheck({ verdict = AI_WRONG, hasKey = true, limit = null } = {}) {
  const calls = { asked: [], charged: 0, log: [], alerts: 0 };
  const modules = {
    'server-only': {},
    './learner-grammar-reasons.mjs': learnerGrammarReasons,
    './open-answer.mjs': openAnswer,
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: (text) => ({ text }) },
    '@/lib/b1b2/observability': { logAiRequest: async (_client, entry) => { calls.log.push(entry); } },
    '@/lib/b1b2/provider-failure-response': { reportProviderFailure: async () => { calls.alerts += 1; return { errorMessage: 'AI down' }; } },
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => {
      calls.charged += 1;
      const refused = typeof limit === 'function' ? limit(calls.charged) : limit;
      if (!refused) return { allowed: true, headers: { 'X-AI-Units-Charged': '1' } };
      return { allowed: false, limit: refused, headers: {}, response: { status: 429, body: { error: 'You are practising too quickly. Please wait a few seconds before trying again.' } } };
    } },
    '@/lib/b1b2/rewrite-ai-check': { REWRITE_CHECK_MODEL: 'fake', checkRewriteWithAi: async (input) => {
      calls.asked.push(input);
      const said = typeof verdict === 'function' ? await verdict(input) : verdict;
      return said && { promptTokens: 1, completionTokens: 1, ...said };
    } },
  };
  const exports = {};
  new Function('exports', 'require', 'process', source)(exports, (name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  }, { env: { GROQ_API_KEY: hasKey ? 'fake-key' : '' } });
  return { calls, module: exports };
}
