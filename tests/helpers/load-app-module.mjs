/**
 * Runs an app module (.ts/.tsx) in a unit test with only the named modules
 * replaced. Everything else it imports is the real code and the real content.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../..', import.meta.url));
const nodeRequire = createRequire(import.meta.url);

function resolve(from, name) {
  const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : path.resolve(path.dirname(from), name);
  return ['', '.ts', '.tsx', '.mjs', '.js'].map((end) => base + end).find((file) => existsSync(file) && statSync(file).isFile());
}

export async function loadAppModule(file, stubs = {}, cache = new Map()) {
  const full = path.resolve(root, file);
  if (cache.has(full)) return cache.get(full);
  const exports = {};
  cache.set(full, exports);
  const code = ts.transpileModule(readFileSync(full, 'utf8'), {
    fileName: full,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const modules = {};
  for (const [, name] of code.matchAll(/\brequire\("([^"]+)"\)/g)) {
    if (name in stubs) { modules[name] = stubs[name]; continue; }
    if (name === 'server-only') { modules[name] = {}; continue; }
    if (!/^[@.]\/|^\.\.\//.test(name)) { modules[name] = nodeRequire(name); continue; }
    const target = resolve(full, name);
    if (!target) throw new Error(`${file}: cannot find ${name}`);
    if (target.endsWith('.json')) modules[name] = JSON.parse(readFileSync(target, 'utf8'));
    else if (/\.m?js$/.test(target)) modules[name] = await import(pathToFileURL(target).href);
    else modules[name] = await loadAppModule(target, stubs, cache);
  }
  new Function('exports', 'require', code)(exports, (name) => modules[name]);
  return exports;
}
