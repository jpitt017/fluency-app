// The course files of all week groups, read through one loader for each kind of
// content (lib/curriculum/content). The weeks added here are invented.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { joinWeekFiles } from '../../lib/curriculum/content/join-weeks.mjs';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const FOLDER = 'supabase-b1-b2/content/curriculum';
const raw = (file) => JSON.parse(read(`${FOLDER}/${file}`));

/** Each loader: its name, and the names of its course files. */
const LOADERS = {
  'week-details': ['weekDetails', /^weeks-\d\d-\d\d-details\.json$/],
  'vocabulary-exercises': ['vocabularyExercises', /^vocabulary-exercises-weeks-\d\d-\d\d(?:-v\d+)?\.json$/],
  'vocabulary-review': ['vocabularyReview', /^vocab-review-practice-weeks-\d\d-\d\d\.json$/],
  'vocabulary-sentences': ['vocabularySentences', /^vocab-sentence-support-weeks-\d\d-\d\d\.json$/],
  'grammar-sentences': ['grammarSentences', /^grammar-use-it-support-weeks-\d\d-\d\d\.json$/],
  'reading-support': ['readingSupport', /^reading-support-weeks-\d\d-\d\d\.json$/],
  'listening-support': ['listeningSupport', /^listening-support-weeks-\d\d-\d\d\.json$/],
  'speaking-support': ['speakingSupport', /^speaking-support-weeks-\d\d-\d\d\.json$/],
  'speaking-routes': ['speakingRoutes', /^speaking-routes-weeks-\d\d-\d\d\.json$/],
};
const load = async (name) => (await import(`../../lib/curriculum/content/${name}.mjs`))[LOADERS[name][0]];
const allFiles = readdirSync(new URL(FOLDER, root)).sort();
const filesOf = (name) => allFiles.filter((file) => LOADERS[name][1].test(file));

/** Every list whose entries belong to a week, by its place in the file. */
function weekLists(value, path = []) {
  if (Array.isArray(value)) return value.some((entry) => Number.isInteger(entry?.week ?? entry?.number) || /^V\d+-/.test(entry?.id)) ? [path] : [];
  // Words that wait for a later week: the week in them is the one they left.
  if (!value || typeof value !== 'object' || path[0] === 'vocabularyBank') return [];
  return Object.entries(value).flatMap(([key, item]) => weekLists(item, [...path, key]));
}
const at = (value, path) => path.reduce((item, key) => item?.[key], value);

for (const name of Object.keys(LOADERS)) {
  test(`${name}: the loader gives exactly what the course files hold`, async () => {
    const joined = await load(name);
    const files = filesOf(name).map(raw);
    const paths = weekLists(files[0]);
    assert.ok(paths.length > 0);
    // Weeks 1–4 alone are the first file, to the letter and in the same order.
    const first = structuredClone(joined);
    for (const path of paths) {
      assert.deepEqual(at(joined, path), files.flatMap((file) => at(file, path) ?? []), `${path.join('.')}: every file is in the loader`);
      at(first, path).splice(at(files[0], path).length);
    }
    assert.equal(JSON.stringify(first), JSON.stringify(files[0]));
  });
}

test('every week file has a loader', () => {
  const known = Object.keys(LOADERS).flatMap(filesOf);
  // One file for the whole course, so there is nothing to join.
  const whole = ['pronunciation-weeks-01-32.json'];
  assert.deepEqual(allFiles.filter((file) => /weeks-\d\d-\d\d/.test(file) && !known.includes(file)), whole);
  assert.deepEqual(readdirSync(new URL('lib/curriculum/content', root)).sort(), [...Object.keys(LOADERS), 'join-weeks'].map((name) => `${name}.mjs`).sort());
});

const A = { version: '1', weeks: [{ week: 1, text: 'One.' }, { week: 2, text: 'Two.' }], reading: { note: 'n', weeks: [{ week: 1 }] } };
const B = { version: '2', weeks: [{ week: 5, text: 'Five.' }], reading: { weeks: [{ week: 5 }] } };

test('a second week group is joined after the first, and changes no earlier week', () => {
  const before = structuredClone([A, B]);
  const joined = joinWeekFiles(['weeks', 'reading.weeks'], [['a.json', A], ['b.json', B]]);
  assert.deepEqual(joined, {
    version: '1',
    weeks: [...A.weeks, ...B.weeks],
    reading: { note: 'n', weeks: [{ week: 1 }, { week: 5 }] },
  });
  assert.deepEqual([A, B], before, 'the files themselves are not changed');
  // A group may leave a list out, and sentence items have their week in the id.
  assert.equal(joinWeekFiles(['weeks', 'reading.weeks'], [['a.json', A], ['b.json', { weeks: B.weeks }]]).reading.weeks.length, 1);
  assert.equal(joinWeekFiles(['items'], [['a.json', { items: [{ id: 'V1-S1' }, { id: 'V1-S2' }] }], ['b.json', { items: [{ id: 'V5-S1' }] }]]).items.length, 3);
});

test('a week in two files, or an entry with no week, gives a clear error', () => {
  const join = (list, first, second) => () => joinWeekFiles([list], [['weeks-a.json', first], ['weeks-b.json', second]]);
  assert.throws(join('weeks', A, { weeks: [{ week: 2 }] }),
    { message: 'Week 2 is in two files: weeks-a.json and weeks-b.json ("weeks"). Keep each week in one file.' });
  assert.throws(join('weeks', { weeks: [{ number: 4 }] }, { weeks: [{ number: 4 }] }), /Week 4 is in two files/);
  assert.throws(join('reading.weeks', A, { reading: { weeks: [{ week: 1 }] } }), /Week 1 is in two files.*"reading\.weeks"/);
  assert.throws(join('items', { items: [{ id: 'V3-S1' }] }, { items: [{ id: 'V3-S2' }] }), /Week 3 is in two files/);
  assert.throws(join('weeks', A, { weeks: [{ week: '5' }] }), { message: 'weeks-b.json: an entry in "weeks" has no week number.' });
});
