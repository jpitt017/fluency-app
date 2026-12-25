/**
 * The app's real Groq client (lib/b1b2/groq-client.ts) on top of a fake SDK,
 * for the tests that name every module a route may load.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../../lib/b1b2/groq-client.ts', import.meta.url), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;

export function groqClientModules(FakeGroq = class {}) {
  const exports = {};
  new Function('exports', 'require', code)(exports, (name) => {
    if (name !== 'groq-sdk') throw new Error(`Unexpected dependency ${name}`);
    return { __esModule: true, default: FakeGroq };
  });
  return { '@/lib/b1b2/groq-client': exports, './groq-client': exports };
}
