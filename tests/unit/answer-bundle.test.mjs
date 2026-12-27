import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { BROWSER_CONTENT } from '../../scripts/build-browser-content.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file) => readFileSync(file, 'utf8');
const CONTENT = path.join(root, 'supabase-b1-b2/content/curriculum');

/** A field that holds an answer, the reason for it, or a model text. */
const SECRET = /^(?:answers?|answer_?index|correct\w*|accept(?:ed|s)?|reason|whyNot|model\w*|onTarget(?:When)?|audioText|script|transcript)$/i;

/** Every answer or model field in a content file, as [field, value]. */
function secretFields(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => {
    // "key" is an answer beside its question; elsewhere it is only a name.
    const secret = SECRET.test(key) || (key === 'key' && ('prompt' in value || 'gap' in value));
    return [...(secret ? [[key, item]] : []), ...secretFields(item)];
  });
}

const jsonFields = new Map();
function fieldsOf(file) {
  if (!jsonFields.has(file)) jsonFields.set(file, secretFields(JSON.parse(read(file))));
  return jsonFields.get(file);
}

test('the answer and model fields of the course files are recognised', () => {
  const files = readdirSync(CONTENT).filter((file) => file.endsWith('.json'));
  const holding = files.filter((file) => fieldsOf(path.join(CONTENT, file)).length);
  for (const file of ['weeks-01-04-details', 'vocabulary-exercises-weeks-01-04-v2', 'vocab-review-practice-weeks-01-04', 'assessments',
    'speaking-support-weeks-01-04', 'writing-lab-bank-draft', 'pronunciation-weeks-01-32', 'reading-support-weeks-01-04',
    'listening-support-weeks-01-04', 'grammar-use-it-support-weeks-01-04']) {
    assert.ok(holding.includes(`${file}.json`), `${file} holds answers or model texts`);
  }
});

test('no browser component loads a content file with an answer or model field', () => {
  const browser = browserComponents();
  assert.ok(browser.length > 20, 'the browser components were found');
  for (const start of browser) {
    const queue = [[start]];
    const seen = new Set([start]);
    while (queue.length) {
      const trail = queue.shift();
      for (const next of imports(trail.at(-1))) {
        if (seen.has(next)) continue;
        seen.add(next);
        const fields = next.endsWith('.json') ? [...new Set(fieldsOf(next).map(([key]) => key))] : [];
        assert.deepEqual(fields, [], [...trail, next].map((file) => path.relative(root, file)).join(' -> '));
        queue.push([...trail, next]);
      }
    }
  }
});

for (const [file, build] of Object.entries(BROWSER_CONTENT)) {
  test(`${file} is up to date (run: node scripts/build-browser-content.mjs)`, () => {
    assert.deepEqual(JSON.parse(read(path.join(root, file))), JSON.parse(JSON.stringify(build())));
  });
}

// CI sets CHECK_BUILT_SCRIPTS=1 straight after `npm run build`. Without it this
// is skipped, because an old local build says nothing about the code.
test('the built scripts hold no known answer or model sentence', { skip: process.env.CHECK_BUILT_SCRIPTS !== '1' }, () => {
  const plain = (text) => text.replace(/\\u([\da-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/\\(['"`])/g, '$1').replace(/’/g, "'");
  const folder = path.join(root, '.next/static');
  const scripts = readdirSync(folder, { recursive: true }).filter((file) => file.endsWith('.js'))
    .map((file) => [file, plain(read(path.join(folder, file)))]);
  assert.ok(scripts.length > 10, 'the built scripts were found');
  const inScripts = (text) => scripts.filter(([, code]) => code.includes(plain(text))).map(([file]) => file);
  // The search itself works: this sentence is in a browser component.
  assert.ok(inScripts('This audio could not play. Please try again later.').length > 0);

  const content = (file) => JSON.parse(read(path.join(CONTENT, `${file}.json`)));
  const speaking = content('speaking-support-weeks-01-04').weeks;
  const details = content('weeks-01-04-details').weeks;
  const known = [
    ...speaking.flatMap((week) => [week.focusQuestion.question, week.focusQuestion.feedback, ...week.modelParts.map((part) => part.text)]),
    ...content('writing-lab-bank-draft').tasks.flatMap((task) => task.model.split('\n').filter((line) => line.length > 40)),
    ...content('pronunciation-weeks-01-32').weeks.map((week) => week.model),
    ...details.flatMap((week) => week.sayItChecks ?? week.grammar.sayItChecks ?? []).map((check) => check.audioText).filter((text) => text?.length > 20),
  ];
  assert.ok(known.length > 200, `${known.length} known texts`);
  assert.deepEqual(known.filter((text) => inScripts(text).length), []);
  const indexes = scripts.filter(([, code]) => /["']?answer_?index["']?\s*:\s*\d/i.test(code)).map(([file]) => file);
  assert.deepEqual(indexes, [], 'an answer index with its value');
});
