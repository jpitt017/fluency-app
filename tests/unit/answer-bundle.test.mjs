import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { weekVocabularyWords } from '../../scripts/build-week-vocabulary-words.mjs';

const ts = createRequire(import.meta.url)('typescript');
const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => readFileSync(file, 'utf8');
/** Course files that hold answer keys. */
const KEYED = ['weeks-01-04-details.json', 'vocabulary-exercises-weeks-01-04-v2.json', 'assessments.json']
  .map((file) => path.join(root, 'supabase-b1-b2/content/curriculum', file));

function resolveImport(from, name) {
  const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(from), name) : null;
  return base && ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map((end) => base + end).find((file) => existsSync(file) && statSync(file).isFile());
}

/** What a file loads at run time: type-only imports are erased. */
const loaded = new Map();
function imports(file) {
  if (file.endsWith('.json')) return [];
  if (!loaded.has(file)) {
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    loaded.set(file, source.statements.flatMap((statement) => {
      if (!statement.moduleSpecifier) return [];
      const clause = statement.importClause;
      const named = clause?.namedBindings?.elements;
      if (statement.isTypeOnly || clause?.isTypeOnly || (clause && !clause.name && named?.length && named.every((item) => item.isTypeOnly))) return [];
      return resolveImport(file, statement.moduleSpecifier.text) ?? [];
    }));
  }
  return loaded.get(file);
}

test('no browser component loads a course file with answer keys', () => {
  const files = ['components', 'src', 'lib'].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true }).map((file) => path.join(root, dir, file)));
  const browser = files.filter((file) => /\.tsx?$/.test(file) && /^\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]use client['"]/.test(read(file)));
  assert.ok(browser.length > 20, 'the browser components were found');
  for (const start of browser) {
    const queue = [[start]];
    const seen = new Set([start]);
    while (queue.length) {
      const trail = queue.shift();
      for (const next of imports(trail.at(-1))) {
        if (seen.has(next)) continue;
        seen.add(next);
        assert.ok(!KEYED.includes(next), [...trail, next].map((file) => path.relative(root, file)).join(' -> '));
        queue.push([...trail, next]);
      }
    }
  }
});

test('the week word list is up to date (run: node scripts/build-week-vocabulary-words.mjs)', () => {
  assert.deepEqual(JSON.parse(read(path.join(root, 'lib/b1b2/week-vocabulary-words.json'))), JSON.parse(JSON.stringify(weekVocabularyWords())));
});
