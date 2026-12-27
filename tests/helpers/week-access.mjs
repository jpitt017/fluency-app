/**
 * The real shared week check (lib/curriculum/week-access.ts) for a route test,
 * with only the learner's stored progress replaced. `read` answers like
 * readStoredProgress(): { currentWeek, role } or null when it cannot be read.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as status from '../../lib/curriculum/week-content-status.mjs';

const code = ts.transpileModule(readFileSync(new URL('../../lib/curriculum/week-access.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

export function weekAccess(read) {
  const exports = {};
  const modules = {
    'server-only': {},
    './stored-current-week': { readStoredProgress: async (client, userId) => read(client, userId) },
    './week-content-status.mjs': status,
  };
  new Function('exports', 'require', code)(exports, (name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`);
    return modules[name];
  });
  return exports;
}

/** A learner whose stored week is `currentWeek`; null when it cannot be read. */
export function weekAccessFor(currentWeek, role = 'learner') {
  return weekAccess(() => (currentWeek === null ? null : { currentWeek, role }));
}
