import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * Finding 6 of the pilot check, on the real component: the words step promises
 * Listen only when every word has a clip. Every Week 1–4 word has one now, so no
 * page can show the other half; one clip is taken away here.
 */
const root = fileURLToPath(new URL('../..', import.meta.url));
const nodeRequire = createRequire(import.meta.url);
const loaded = new Map();

/** Loads a TypeScript module of the app and everything it imports. */
function load(file) {
  if (loaded.has(file)) return loaded.get(file).exports;
  const loading = { exports: {} };
  loaded.set(file, loading);
  if (file.endsWith('.json')) return Object.assign(loading, { exports: JSON.parse(readFileSync(file, 'utf8')) }).exports;
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file.replace(/\.mjs$/, '.ts'),
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const requireFrom = (name) => {
    if (name === 'server-only') return {};
    if (name === 'next/navigation') return { useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() };
    if (!name.startsWith('.') && !name.startsWith('@/')) return nodeRequire(name);
    const base = name.startsWith('@/')
      ? [path.join(root, name.slice(2)), path.join(root, 'src', name.slice(2))]
      : [path.resolve(path.dirname(file), name)];
    const found = base.flatMap((item) => ['', '.ts', '.tsx', '.mjs', '/index.ts'].map((end) => item + end))
      .find((item) => existsSync(item) && statSync(item).isFile());
    if (!found) throw new Error(`${file}: cannot find ${name}`);
    return load(found);
  };
  new Function('exports', 'module', 'require', outputText)(loading.exports, loading, requireFrom);
  return loading.exports;
}

const VocabularyPractice = load(path.join(root, 'components/b1b2/VocabularyPractice.tsx')).default;
const vocabulary = load(path.join(root, 'lib/curriculum/learner-vocabulary.ts'));
const practice = load(path.join(root, 'lib/curriculum/learner-vocabulary-exercises.ts'));
const cards = vocabulary.learnerVocabulary(1);
const exercises = practice.learnerVocabularyExercises(1);

/** The first page of words, as the server draws it. */
function draw(shown) {
  const html = renderToStaticMarkup(React.createElement(VocabularyPractice, { cards: shown, exercises, signedIn: false }));
  return { html, words: html.match(/<article[\s\S]*?<\/article>/g) };
}
const listens = (word) => />\s*Listen\s*<\/button>/.test(word);

test('every word has a clip: the page promises Listen, and every word card has the button', () => {
  const { html, words } = draw(cards.map((card) => ({ ...card, audioUrl: 'https://example.test/clip.mp3' })));
  assert.match(html, /Read the new words for this week\. Tap Listen to hear each one\./);
  assert.ok(words.length > 1);
  assert.ok(words.every(listens));
});

test('one word has no clip: the page does not promise Listen, and only that card has no button', () => {
  for (const missing of [0, cards.length - 1]) {
    const { html, words } = draw(cards.map((card, index) => ({ ...card, audioUrl: index === missing ? null : 'https://example.test/clip.mp3' })));
    assert.match(html, /Read the new words for this week\./);
    assert.doesNotMatch(html, /Tap Listen/);
    assert.deepEqual(words.map(listens), words.map((_, index) => index !== missing));
  }
});
