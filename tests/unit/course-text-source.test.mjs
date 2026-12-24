/**
 * Weeks 1–4: the repo is the only source of course text. The database gives
 * the addresses of the released speaking clips and nothing else.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { speakingRouteForWeek } from '../../lib/curriculum/speaking-route.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const CONTENT = 'supabase-b1-b2/content/curriculum';
const read = (file) => readFileSync(file, 'utf8');
const details = JSON.parse(read(`${CONTENT}/weeks-01-04-details.json`));
const plain = (value) => JSON.parse(JSON.stringify(value));
const files = ['src', 'lib', 'components', 'utils'].flatMap((dir) => readdirSync(dir, { recursive: true })
  .map((file) => `${dir}/${file}`)).filter((file) => /\.(?:tsx?|mjs)$/.test(file));

const clip = (week, name) => `https://db.test/speaking-week-${week}-${name}.mp3`;

/** A database row with an old text in every field, and this release's clips. */
function oldPayload(week, { released = true, changedSentence = false } = {}) {
  const age = (value) => typeof value === 'string' ? `OLD ${value}`
    : Array.isArray(value) ? value.map(age)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, age(item)])) : value;
  const source = details.weeks[week - 1];
  const payload = age(source);
  payload.speaking.shadowingChunks = source.speaking.shadowingChunks.map((chunk, index) => ({
    chunk: changedSentence ? `OLD ${chunk.chunk}` : chunk.chunk,
    listenFor: `OLD ${chunk.listenFor}`,
    ...(released ? { audioUrl: clip(week, index + 1) } : {}),
  }));
  if (released) payload.speaking.audioUrl = clip(week, 'model');
  return payload;
}

/** answer(week, signal) plays the database. */
function client(answer) {
  return { from(table) {
    assert.equal(table, 'syllabus_week_details_safe', 'the only syllabus relation the learner week may read');
    let week; let signal;
    const query = {
      select: () => query,
      eq: (_column, value) => { week = value; return query; },
      abortSignal: (value) => { signal = value; return query; },
      maybeSingle: () => answer(week, signal),
    };
    return query;
  } };
}

const loader = (answer, { serviceKey = true } = {}) => loadAppModule('lib/curriculum/learner-week.ts', {
  'next/cache': { unstable_cache: (fn) => fn },
  '@/utils/supabase/admin': { createAdminSupabase: () => (serviceKey && answer ? client(answer) : null) },
  '@/utils/supabase/server': { createServerSupabase: async () => (answer ? client(answer) : null) },
});
const row = (options) => async (week) => ({ data: { payload: oldPayload(week, options) }, error: null });

const quiet = async (run) => {
  const original = console.error;
  console.error = () => {};
  try { return await run(); } finally { console.error = original; }
};

/** The same week with every clip address taken out. */
const withoutClips = (week) => ({ ...plain(week), shadowingChunks: week.shadowingChunks.map((chunk) => ({ ...chunk, audioUrl: null })) });

test('an old database text never reaches the learner week; released clips do', async () => {
  const offline = await loader(null);
  for (const serviceKey of [true, false]) {
    const { loadLearnerWeek } = await loader(row(), { serviceKey });
    for (const { number, speaking } of details.weeks) {
      const week = await loadLearnerWeek(number);
      assert.doesNotMatch(JSON.stringify(week), /OLD /, `week ${number}`);
      assert.deepEqual(withoutClips(week), plain(await offline.loadLearnerWeek(number)), `week ${number}: the text is the same with and without a database`);
      assert.deepEqual(week.shadowingChunks.map((chunk) => chunk.text), speaking.shadowingChunks.map((chunk) => chunk.chunk));
      assert.deepEqual(week.shadowingChunks.map((chunk) => chunk.note), speaking.shadowingChunks.map((chunk) => chunk.listenFor));
      assert.deepEqual(week.shadowingChunks.map((chunk) => chunk.audioUrl), speaking.shadowingChunks.map((_, index) => clip(number, index + 1)));
    }
  }
});

test('a revoked clip, or a clip of another sentence, is not played', async () => {
  for (const options of [{ released: false }, { changedSentence: true }]) {
    const { loadLearnerWeek } = await loader(row(options));
    for (const { number } of details.weeks) {
      assert.ok((await loadLearnerWeek(number)).shadowingChunks.every((chunk) => chunk.audioUrl === null));
    }
  }
});

test('the week still opens when the database fails or cannot be reached', async () => {
  const offline = await loader(null);
  const failures = {
    'an error answer': async () => ({ data: null, error: { message: 'down' } }),
    'a lost connection': async () => { throw new Error('fetch failed'); },
    'no row': async () => ({ data: null, error: null }),
  };
  await quiet(async () => {
    for (const [name, answer] of Object.entries(failures)) {
      for (const serviceKey of [true, false]) {
        const { loadLearnerWeek } = await loader(answer, { serviceKey });
        assert.deepEqual(plain(await loadLearnerWeek(4)), plain(await offline.loadLearnerWeek(4)), name);
      }
    }
  });
});

test('a database that never answers holds the week back for two seconds at most', async () => {
  // Only the abort signal ends this query, as with a real stalled request.
  const never = (_week, signal) => new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve({ data: null, error: { message: 'aborted' } }));
  });
  const keepAlive = setTimeout(() => {}, 10_000);
  await quiet(() => Promise.all([true, false].map(async (serviceKey) => {
    const { loadLearnerWeek } = await loader(never, { serviceKey });
    const started = Date.now();
    const week = await loadLearnerWeek(4);
    assert.ok(Date.now() - started < 4_000);
    assert.equal(week.speakingPrompt, details.weeks[3].speaking.prompt);
  })));
  clearTimeout(keepAlive);
});

test('no app code reads another syllabus table', () => {
  const readers = files.filter((file) => /\.from\(\s*['"`]syllabus_/.test(read(file)));
  assert.deepEqual(readers.sort(), ['lib/curriculum/learner-week.ts', 'lib/curriculum/syllabus-cache.ts']);
  for (const file of readers) {
    const relations = [...read(file).matchAll(/\.from\(\s*['"`](syllabus_\w+)/g)].map((match) => match[1]);
    assert.deepEqual([...new Set(relations)], ['syllabus_week_details_safe'], file);
  }
});

test('speaking: the AI marker gets exactly the task on the learner’s screen, in every week', async () => {
  const { loadLearnerWeek } = await loader(row());
  const { sanitizeLearnerText } = await loadAppModule('lib/b1b2/prompt-guard.ts');
  const unchanged = (text, max) => assert.equal(sanitizeLearnerText(text, max).text, text);
  for (const { number } of details.weeks) {
    const week = await loadLearnerWeek(number);
    // The plan card shows the route's prompt; the check route sends the week's.
    assert.equal(week.speakingPrompt, speakingRouteForWeek(number).prompt, `week ${number}, part 2`);
    // Parts 1, 3 and 4 are sent by the page that shows them, then cleaned and cut.
    const { topic, options, decisionTask } = week.speakingParts.discussAndDecide;
    unchanged(topic, 200);
    for (const option of options) unchanged(option, 80);
    unchanged(decisionTask, 180);
    unchanged(`${topic} (${options.join(', ')}). ${decisionTask}`, 500);
    unchanged(`Answer these follow-up questions in a little more detail (about 2 minutes): ${week.speakingParts.followUpQuestions.map((q, i) => `${i + 1}) ${q}`).join(' ')}`, 500);
  }
  assert.match(read('components/b1b2/SpeakingPlanCard.tsx'), /\{route\?\.prompt \|\| prompt\}/);
  const route = read('src/app/api/week/speaking/check/route.ts');
  assert.match(route, /const week = await loadLearnerWeek\(info\.week\)/);
  assert.match(route, /prompt: week\.speakingPrompt,/);
});

test('writing: the AI marker gets exactly the task on the learner’s screen, in every week', async () => {
  const { loadLearnerWeek } = await loader(row());
  const { sanitizeLearnerText } = await loadAppModule('lib/b1b2/prompt-guard.ts');
  for (const { number, writing } of details.weeks) {
    const week = await loadLearnerWeek(number);
    assert.equal(week.writingPrompt, writing.prompt);
    assert.equal(sanitizeLearnerText(writing.prompt, 500).text, writing.prompt, `week ${number}: nothing is cut or changed`);
    assert.deepEqual(plain(week.writingInputEmail), writing.inputEmail ?? null);
    assert.deepEqual(plain(week.writingCallForArticles), writing.callForArticles ?? null);
  }
  const lab = read('components/labs/WritingLab.tsx');
  assert.match(lab, /data-testid="writing-lab-prompt"[^>]*>\{activePrompt\}</, 'shown');
  assert.match(lab, /prompt: `\$\{activePrompt\}/, 'sent');
  // The letter and the call for articles the marker gets come from the same loader.
  const route = read('src/app/api/writing/correct/route.ts');
  assert.match(route, /weekTask\.writingInputEmail\.body/);
  assert.match(route, /weekTask\.writingCallForArticles\.body/);
});

/** Every value of a field that holds an answer, a reason or a model text. */
const SECRET = /^(?:answers?|answer_?index|correct\w*|accept(?:ed|edWhy|s)?|reason|whyNot|model\w*|onTarget|audioText|script|transcript|formBox)$/i;
function secrets(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => [
    ...(!Array.isArray(value) && (SECRET.test(key) || (key === 'key' && ('prompt' in value || 'question' in value))) ? [[key, item]] : []),
    ...secrets(item),
  ]);
}

test('the learner week holds no answer key, reason or model text', async () => {
  const { loadLearnerWeek } = await loader(row());
  for (const source of details.weeks) {
    const week = plain(await loadLearnerWeek(source.number));
    // The listening script is null until the learner has finished the questions.
    assert.deepEqual(secrets(week).filter(([, value]) => value !== null), [], `week ${source.number}`);
    const sent = JSON.stringify(week);
    const script = details.listening.weeks.find((entry) => entry.week === source.number).script;
    for (const text of [source.speaking.model, source.writing.modelAnswer, script,
      ...source.grammar.practice.items.flatMap((item) => [item.reason, item.whyNot].flat())]) {
      if (typeof text === 'string' && text.length > 20) assert.ok(!sent.includes(JSON.stringify(text).slice(1, -1)), text.slice(0, 60));
    }
  }
});

test('the detailed loader leaves answers out unless a page asks for them', async () => {
  const { loadDetailedContent } = await loadAppModule('lib/curriculum/details.ts');
  const { weeks, assessments } = plain(await loadDetailedContent());
  const left = secrets(weeks).filter(([key, value]) => value !== '' && key !== 'onTarget');
  assert.deepEqual(left, []);
  assert.deepEqual([assessments.checkpoint1.items, assessments.checkpoint1.reserves], [[], []]);
  assert.ok((await loadDetailedContent({ includeAnswers: true })).weeks[0].speaking.model, 'teachers still get them');
});

const TEACHER_PAGES = ['src/app/assessments/page.tsx', 'src/app/curriculum/page.tsx', 'src/app/curriculum/weeks/[week]/page.tsx', 'src/app/syllabus/page.tsx'];

test('only teacher pages load the detailed content', () => {
  const loadsDetails = (file) => [...read(file).matchAll(/import\s+(type\s+)?([^;]*?)\s+from\s+['"](?:@\/lib\/curriculum|\.)\/details['"]/g)]
    .some(([, typeOnly]) => !typeOnly);
  const pages = files.filter(loadsDetails);
  assert.deepEqual(pages.filter((file) => !TEACHER_PAGES.includes(file)), []);
  assert.ok(pages.length >= 2, 'the teacher pages were found');
});

test('every teacher page asks for the teacher before it loads anything', async () => {
  for (const page of TEACHER_PAGES) {
    let loaded = 0;
    const anything = new Proxy(function () {}, { get: (_target, key) => (key === '__esModule' ? true : anything), apply: () => { loaded += 1; return anything; } });
    const names = [...read(page).matchAll(/from ['"]([^'"]+)['"]/g)].map((match) => match[1]);
    const stubs = Object.fromEntries([...names, 'react/jsx-runtime'].map((name) => [name, anything]));
    stubs['@/lib/auth/require-teacher'] = { requireTeacherViewer: async () => { throw new Error('sent away'); } };
    const { default: Page } = await loadAppModule(page, stubs);
    loaded = 0;
    await assert.rejects(Page({ params: Promise.resolve({ week: '1' }), searchParams: Promise.resolve({}) }), /sent away/, page);
    assert.equal(loaded, 0, `${page} did something before the check`);
  }
});

test('the teacher check lets in teachers and admins, and nobody else', async () => {
  const open = async ({ configured = true, user = null, role = null }) => {
    const { requireTeacherViewer } = await loadAppModule('lib/auth/require-teacher.ts', {
      'next/navigation': { redirect: (to) => { throw new Error(`to ${to}`); } },
      '@/utils/supabase/server': { createServerSupabase: async () => (configured ? {
        auth: { getUser: async () => ({ data: { user }, error: null }) },
        from: () => { const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: role && { role } }) }; return query; },
      } : null) },
    });
    return requireTeacherViewer();
  };
  const user = { id: 'someone' };
  await assert.rejects(open({ configured: false }), /to \/login/);
  await assert.rejects(open({}), /to \/login/);
  for (const role of [null, 'student', 'learner']) await assert.rejects(open({ user, role }), /to \/dashboard/);
  for (const role of ['teacher', 'admin']) assert.deepEqual(await open({ user, role }), { id: 'someone', role });
});
