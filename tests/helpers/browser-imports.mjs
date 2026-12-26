/** Which files, and which content files, the browser components load. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => readFileSync(file, 'utf8');

function resolveImport(from, name) {
  const base = name.startsWith('@/') ? path.join(root, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(from), name) : null;
  return base && ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'].map((end) => base + end).find((file) => existsSync(file) && statSync(file).isFile());
}

/** What a file loads at run time: type-only imports are erased. */
const loaded = new Map();
export function imports(file) {
  if (file.endsWith('.json')) return [];
  if (!loaded.has(file)) {
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, false, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    // import('…') loads a file too, only later.
    const later = [...read(file).matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)].map((match) => resolveImport(file, match[1])).filter(Boolean);
    loaded.set(file, [...later, ...source.statements.flatMap((statement) => {
      if (!statement.moduleSpecifier) return [];
      const clause = statement.importClause;
      const named = clause?.namedBindings?.elements;
      if (statement.isTypeOnly || clause?.isTypeOnly || (clause && !clause.name && named?.length && named.every((item) => item.isTypeOnly))) return [];
      return resolveImport(file, statement.moduleSpecifier.text) ?? [];
    })]);
  }
  return loaded.get(file);
}

/** Every file that starts with 'use client'. */
export function browserComponents() {
  const files = ['components', 'src', 'lib'].flatMap((dir) => readdirSync(path.join(root, dir), { recursive: true }).map((file) => path.join(root, dir, file)));
  return files.filter((file) => /\.tsx?$/.test(file) && /^\s*(?:\/\*[\s\S]*?\*\/\s*)?['"]use client['"]/.test(read(file)));
}

/** Each JSON file that a browser component loads, with one way it gets there. */
export function browserContentFiles() {
  const found = new Map();
  const seen = new Set();
  const queue = browserComponents().map((file) => [file]);
  while (queue.length) {
    const trail = queue.shift();
    for (const next of imports(trail.at(-1))) {
      if (seen.has(next)) continue;
      seen.add(next);
      const name = (file) => path.relative(root, file).replaceAll('\\', '/');
      if (next.endsWith('.json')) found.set(name(next), [...trail, next].map(name).join(' -> '));
      queue.push([...trail, next]);
    }
  }
  return found;
}
