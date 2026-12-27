// Nothing from a week in preparation may reach the browser. Two checks:
//  1. no content file that a browser component loads has an entry for a draft week;
//  2. after `npm run build` (CHECK_BUILT_SCRIPTS=1), no longer text of a draft
//     week is in the scripts or the public folder.
// The first also covers answers that are too short to search for.
// lib/b1b2/plan-phrases.json is a mixed list with no weeks: short plan phrases
// ("the best part", "in my opinion") in small letters, which protect a learner's
// correct words in every week. It holds no question, answer or model text.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { browserContentFiles } from '../helpers/browser-imports.mjs';
import { isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const json = (file) => JSON.parse(readFileSync(path.join(root, file), 'utf8'));
const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const DRAFT = WEEKS.find((week) => !isLearnerVisibleWeek(week));

/** The files that may name a draft week in the browser, and why. */
const ALLOWED = {
  'supabase-b1-b2/content/curriculum/week-content-status.json': 'which weeks are published; no content',
  'lib/curriculum/week-grammar-labels.json': 'names of grammar, such as "Relative clauses"; no text or answer',
};

/** Is this object, in this file, about a draft week? Null when it names no week. */
function draftEntry(value) {
  for (const key of ['week', 'number', 'weekNumber', 'week_number']) if (Number.isInteger(value[key])) return !isLearnerVisibleWeek(value[key]);
  // Writing Lab tasks belong to a block of four weeks.
  if (Number.isInteger(value.block)) return !WEEKS.some((week) => Math.ceil(week / 4) === value.block && isLearnerVisibleWeek(week));
  return null;
}
/** A list by week number, such as { "1": …, "2": … }. */
const isWeekMap = (value) => !Array.isArray(value) && Object.keys(value).length > 0 && Object.keys(value).every((key) => /^(?:[1-9]|[12]\d|3[0-2])$/.test(key));

/** Every text in a content file: [text, from a draft week?]. */
function texts(value, draft = false) {
  if (typeof value === 'string') return [[value, draft]];
  if (!value || typeof value !== 'object') return [];
  const own = Array.isArray(value) ? draft : draftEntry(value) ?? draft;
  const map = isWeekMap(value);
  return Object.entries(value).flatMap(([key, item]) => texts(item, map ? !isLearnerVisibleWeek(Number(key)) : own));
}

const CONTENT = ['supabase-b1-b2/content/curriculum', 'lib/curriculum', 'lib/b1b2']
  .flatMap((folder) => readdirSync(path.join(root, folder)).filter((file) => file.endsWith('.json')).map((file) => `${folder}/${file}`));

/** Longer texts found only in draft weeks: four words or more. */
function draftTexts(files) {
  const all = files.flatMap((file) => texts(file));
  const published = new Set(all.filter(([, draft]) => !draft).map(([text]) => text));
  return [...new Set(all.filter(([text, draft]) => draft && !published.has(text) && text.trim().split(/\s+/).length >= 4).map(([text]) => text))];
}
const plain = (text) => text.replace(/\\u([\da-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
  .replace(/\\n/g, '\n').replace(/\\(['"`])/g, '$1').replace(/’/g, "'");
const found = (list, sources) => list.filter((text) => sources.some((source) => source.includes(plain(text))));

test('a draft week is recognised in each form the content files use', () => {
  const answer = 'The zebra galloped over the bridge.';
  for (const file of [
    { weeks: [{ number: DRAFT, grammar: { items: [{ id: 'x', key: answer }] } }] },
    { reading: { weeks: [{ week: DRAFT, questions: [{ key: answer }] }] } },
    { items: [{ week: DRAFT, reason: answer }] },
    { tasks: [{ block: Math.ceil(DRAFT / 4), model: answer }] },
    { 1: { model: 'A text of a published week.' }, [DRAFT]: { model: answer } },
  ]) {
    assert.deepEqual(draftTexts([file]), [answer]);
    assert.deepEqual(found(draftTexts([file]), [`x="${answer}"`]), [answer], 'and it is found in a script');
  }
  assert.deepEqual(draftTexts([{ weeks: [{ number: 1, key: answer }] }]), []);
  assert.equal(found(['It’s new here, isn’t it?'], [plain(String.raw`x='It\'s new here, isn\u2019t it?'`)]).length, 1, 'quotes are compared in one form');
});

test('no browser component loads a content file with an entry for a draft week', () => {
  const files = browserContentFiles();
  assert.ok(files.size >= 5, 'the browser content files were found');
  for (const [file, trail] of files) {
    if (file in ALLOWED) continue;
    const draft = texts(json(file)).filter(([, isDraft]) => isDraft).map(([text]) => text);
    assert.deepEqual(draft.slice(0, 5), [], `${trail}: keep draft weeks out of this list (scripts/build-browser-content.mjs), or load it on the server`);
  }
  for (const file of Object.keys(ALLOWED)) assert.ok(files.has(file), `${file} is still used in the browser`);
});

test('the built scripts and the public folder hold no text of a draft week', { skip: process.env.CHECK_BUILT_SCRIPTS !== '1' }, () => {
  const list = draftTexts(CONTENT.map(json));
  assert.ok(list.length > 500, `${list.length} texts of draft weeks`);
  const sources = ['.next/static', 'public'].flatMap((folder) => readdirSync(path.join(root, folder), { recursive: true })
    .filter((file) => /\.(?:js|json|html|txt|css|map|webmanifest|vtt|srt)$/.test(file)).map((file) => plain(readFileSync(path.join(root, folder, file), 'utf8'))));
  assert.ok(sources.length > 10, 'the built scripts were found');
  assert.ok(found(['This audio could not play. Please try again later.'], sources).length, 'the search works');
  // Grammar names are allowed in the browser: see ALLOWED.
  const names = new Set(Object.keys(ALLOWED).flatMap((file) => texts(json(file)).map(([text]) => text)));
  assert.deepEqual(found(list.filter((text) => !names.has(text)), sources), []);
});
