// The course files of all week groups, read through one loader for each kind of
// content (lib/curriculum/content). The weeks added here are invented.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { BROWSER_CONTENT, publishedSpeakingRoutes, weekVocabularyWords } from '../../scripts/build-browser-content.mjs';
import { joinWeekFiles } from '../../lib/curriculum/content/join-weeks.mjs';
import { isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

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

// ------------------------------------------- a second group with a draft week

const DRAFT = Array.from({ length: 32 }, (_, index) => index + 1).find((week) => !isLearnerVisibleWeek(week));
/** The published weeks as they are, and an invented file with the first draft week. */
const withDraft = async (name, list, week) => {
  const published = await load(name);
  return joinWeekFiles([list], [
    ['published.json', { ...published, [list]: published[list].filter((entry) => isLearnerVisibleWeek(entry.week ?? entry.number)) }],
    ['invented.json', { [list]: [week] }],
  ]);
};
const details = await withDraft('week-details', 'weeks', {
  number: DRAFT,
  grammar: { practice: { items: [] }, sayItChecks: [{ id: 'X-S1', question: 'Which do you hear?', options: ['a zebra', 'the zebra'], answer: 'the zebra' }] },
  vocabulary: { core: [{ target: 'zebracorn', example: 'I saw a zebracorn.' }], collocations: [], optional: [], families: [] },
});
const exercises = await withDraft('vocabulary-exercises', 'weeks', {
  week: DRAFT,
  match: { items: [] }, text: { items: [] }, wordForms: [], typeTheWord: { items: [] },
  chooseVerb: [{ id: 'X-C1', question: 'Please ___ the zebra.', options: ['feed', 'do'], answer_index: 0, reason: 'We feed an animal.', example: 'I feed my zebra.' }],
});
const routes = await withDraft('speaking-routes', 'weeks', { week: DRAFT, prompt: 'Talk about a zebra.', route: [{ step: 'Zebra', language: 'My zebra is…' }], checklist: [] });

/** The answer of a real API route for the invented week, with a fake database. */
async function ask(route, body, { role = 'learner', published = false } = {}) {
  const table = (name) => {
    const data = name === 'profiles' ? { current_week: DRAFT, placement_result: null, role } : [];
    const query = new Proxy({}, { get: (_, method) => (method === 'then' ? (resolve) => resolve({ data, error: null }) : () => query) });
    return query;
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'someone' } }, error: null }) }, from: table };
  const { POST } = await loadAppModule(`src/app/api/week/${route}/route.ts`, {
    'next/server': { NextResponse: Response },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => client },
    '@/lib/b1b2/week-vocab-review': { updateReviewFromWeeklyPractice: async () => null },
    ...Object.fromEntries(['@/lib/curriculum/content', './content'].flatMap((folder) => [
      [`${folder}/week-details.mjs`, { weekDetails: details }],
      [`${folder}/vocabulary-exercises.mjs`, { vocabularyExercises: exercises }],
    ])),
    ...(published ? { './week-content-status.mjs': { canViewWeek: () => true, isLearnerVisibleWeek: () => true } } : {}),
  });
  const response = await POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ week: DRAFT, ...body }) }));
  return { status: response.status, body: await response.json() };
}

for (const [route, body] of [
  ['grammar/say-it-check', { id: 'X-S1', answer: 'the zebra' }],
  ['vocabulary/mark', { id: 'X-C1', answer: 'feed' }],
]) {
  test(`${route}: a loaded draft week stays closed; a published one is marked from the second file`, async () => {
    assert.deepEqual(await ask(route, body), { status: 403, body: { error: 'This week is not open yet.' } });
    for (const open of [{ published: true }, { role: 'teacher' }]) {
      const right = await ask(route, body, open);
      assert.deepEqual([right.status, right.body.correct], [200, true]);
    }
  });
}

test('the lists for the browser leave the draft week out', () => {
  assert.ok(routes.weeks.some((week) => week.week === DRAFT), 'the invented week is loaded');
  assert.deepEqual(publishedSpeakingRoutes(routes), publishedSpeakingRoutes());
  assert.deepEqual(weekVocabularyWords(details, exercises), weekVocabularyWords());
  assert.doesNotMatch(JSON.stringify([publishedSpeakingRoutes(routes), weekVocabularyWords(details, exercises)]), /zebra/i);
});

test('the browser gets the same speaking plans as before, for Weeks 1–4', () => {
  const list = BROWSER_CONTENT['lib/curriculum/speaking-routes.json']().weeks;
  assert.deepEqual(list.filter((week) => week.week <= 4), raw('speaking-routes-weeks-01-04.json').weeks);
});

test('no browser component reaches a loader', () => {
  const queue = browserComponents().map((file) => [file]);
  assert.ok(queue.length > 20, 'the browser components were found');
  const seen = new Set();
  while (queue.length) {
    const trail = queue.shift();
    for (const next of imports(trail.at(-1))) {
      if (seen.has(next)) continue;
      seen.add(next);
      assert.doesNotMatch(next.replaceAll('\\', '/'), /\/lib\/curriculum\/content\//, [...trail, next].join(' -> '));
      queue.push([...trail, next]);
    }
  }
});

/** These read a week file by its name, and why. Everything else uses a loader. */
const BY_NAME = {
  'scripts/lib/course-audio/listening-trial.mjs': 'audio scripts: a later step of the Week 5 plan',
  'scripts/lib/course-audio/say-it-trial.mjs': 'audio scripts',
  'scripts/lib/course-audio/speaking-trial.mjs': 'audio scripts',
  'scripts/real-model-eval/run-providers.mjs': 'a test with the real AI, on Week 4',
  'scripts/real-model-eval/run-writing.mjs': 'a test with the real AI, on Week 4',
  'scripts/real-model-eval/run.mjs': 'a test with the real AI, on Week 4',
  'supabase-b1-b2/scripts/build-details-seed.mjs': 'writes the frozen migration 0020, Weeks 1–4 only',
  'supabase-b1-b2/scripts/validate-details.mjs': 'the exact numbers of Weeks 1–4',
};

test('only the loaders read the week files by name', () => {
  const files = ['src', 'lib', 'components', 'utils', 'scripts', 'supabase-b1-b2/scripts']
    .flatMap((folder) => readdirSync(new URL(folder, root), { recursive: true }).map((file) => `${folder}/${file}`.replaceAll('\\', '/')))
    .filter((file) => /\.(?:tsx?|mjs|js)$/.test(file) && !file.startsWith('lib/curriculum/content/'));
  // A quoted name; comments may still mention a file.
  const named = files.filter((file) => /['"`][^'"`\n]*weeks-\d\d-\d\d[\w-]*\.json['"`]/.test(read(file).replaceAll('pronunciation-weeks-01-32', '')));
  assert.deepEqual(named.sort(), Object.keys(BY_NAME).sort());
});
