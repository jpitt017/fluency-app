import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

/** Words typed before the page's scripts run. The browser side is in tests/e2e/early-typing.spec.mjs. */
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

function readyBox() {
  const compiled = ts.transpileModule(read('components/b1b2/ReadyBox.tsx'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, require: (name) => (name === 'react' ? React : ReactJsxRuntime) });
  return exports.default;
}

test('the page the server sends has a closed box, with the saved answer and nothing to type in', () => {
  const ReadyBox = readyBox();
  const draw = (value) => renderToStaticMarkup(React.createElement(ReadyBox, { value, className: 'box' },
    React.createElement('input', { value: value ?? '', readOnly: true })));
  assert.match(draw(''), /data-closed-box.*Loading…/);
  assert.match(draw('moved <b>'), /data-closed-box.*moved &lt;b&gt;/);
  assert.doesNotMatch(draw('moved') + draw(undefined), /<input|<textarea/);
});

const PLACES = [
  ['GrammarPractice', 1], ['VocabularyPractice', 1], ['WeekInputTask', 1], ['SentenceBox', 1],
  ['PersonalSentenceBox', 1], ['InputPreparation', 1], ['SpeakingPlanCard', 1], ['ExtraInputCard', 3],
];

test('every typed box in these places waits for the page, and so do their buttons', () => {
  for (const [name, count] of PLACES) {
    const source = read(`components/b1b2/${name}.tsx`);
    const typed = source.match(/<(?:input|textarea|select)\b/g) ?? [];
    const waiting = source.match(/<ReadyBox\b[^>]*>\s*<(?:input|textarea|select)\b/g) ?? [];
    assert.equal(typed.length, count, `${name}: a new typed box needs a ReadyBox and a line here`);
    assert.equal(waiting.length, count, name);
  }
  for (const name of ['GrammarPractice', 'VocabularyPractice', 'WeekInputTask', 'SentenceBox', 'PersonalSentenceBox', 'GapText', 'ExtraInputCard']) {
    assert.match(read(`components/b1b2/${name}.tsx`), /disabled=\{!ready \|\| /, `${name}: its button works before the page is ready`);
  }
});

test('the closed box never reads or keeps a copy in the browser', () => {
  assert.doesNotMatch(read('components/b1b2/ReadyBox.tsx'), /localStorage|sessionStorage|indexedDB/);
});
