// Every API route that takes a week asks the one shared check, checkWeekOpen().
// Part 1 runs each route with a closed, an unpublished and an open week. Part 2
// fails when a new route has no check, or no written reason why it needs none.
// Nothing here is real: the database, the AI and the learner are all fakes.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NextRequest, NextResponse } from 'next/server.js';
import * as savedWordFunctions from '../../lib/curriculum/saved-words.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';
import { isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';

const CLOSED = 'This week is not open yet.';
const ID = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
/** The first week in preparation: Week 5 today, a later one when it is published. */
const DRAFT = Array.from({ length: 32 }, (_, index) => index + 1).find((week) => !isLearnerVisibleWeek(week));
const LATER = 3;
const TEXT = 'I have lived here for two years, and I like my street.';

// Real questions of the open weeks, so an open week gives its normal answer.
const content = (file) => JSON.parse(readFileSync(new URL(`../../supabase-b1-b2/content/curriculum/${file}.json`, import.meta.url), 'utf8'));
const details = content('weeks-01-04-details');
const vocabulary = content('vocabulary-exercises-weeks-01-04-v2');
const unknown = { id: 'x', answer: 'x' };
const choice = (item) => (item ? { id: item.id, answer: item.options[item.answer_index] } : unknown);
const grammarItem = (week) => {
  const item = details.weeks.find((entry) => entry.number === week)?.grammar.practice.items.find((entry) => entry.options?.length && typeof entry.key === 'string');
  return item ? { id: item.id, answer: item.key } : unknown;
};
const sayIt = (week) => {
  const item = details.weeks.find((entry) => entry.number === week)?.grammar.sayItChecks[0];
  return item ? { id: item.id, answer: item.answer } : unknown;
};
const readingItem = (week) => {
  const item = details.reading.weeks.find((entry) => entry.week === week)?.questions[0];
  return item ? { id: item.id, answer: item.key } : unknown;
};

/** What the fake learner is, and everything the route did. */
let state;
const start = (next) => { state = { signedIn: true, role: 'learner', currentWeek: 1, rowWeek: 1, writes: [], reads: [], ai: 0, drafts: [], ...next }; };

const ROWS = {
  profiles: () => (state.unreadable ? null : { current_week: state.currentWeek, placement_result: null, role: state.role }),
  week_speaking_takes: () => ({ id: ID, week_number: state.rowWeek }),
  writing_submissions: () => ({ id: ID, week_number: state.rowWeek, feedback: {}, body: TEXT, corrections: [] }),
};
function table(name) {
  let row = false;
  const query = new Proxy({}, {
    get(_, method) {
      if (method === 'then') {
        const data = ROWS[name]?.() ?? null;
        const answer = { data: row ? data : data ? [data] : [], error: null, count: 0 };
        return (resolve, reject) => Promise.resolve(answer).then(resolve, reject);
      }
      return () => {
        if (['insert', 'update', 'upsert', 'delete'].includes(method)) state.writes.push(`${name}.${method}`);
        if (method === 'single' || method === 'maybeSingle') row = true;
        return query;
      };
    },
  });
  state.reads.push(name);
  return query;
}
const client = {
  auth: { getUser: async () => ({ data: { user: state.signedIn ? { id: USER } : null }, error: null }) },
  from: table,
  rpc: async (name) => { state.writes.push(`rpc ${name}`); return { data: null, error: { message: 'fake database' } }; },
  storage: { from: () => ({
    upload: async () => { state.writes.push('storage.upload'); return { data: null, error: { message: 'fake storage' } }; },
    download: async () => ({ data: null, error: { message: 'fake storage' } }),
    list: async () => ({ data: [], error: null }),
    remove: async () => ({ data: [], error: null }),
  }) },
};
const noAi = () => { throw new Error('no AI in a unit test'); };
const stubs = {
  'next/server': { NextRequest, NextResponse },
  '@/utils/supabase/server': { createServerSupabase: async () => client },
  '@/utils/supabase/admin': { createAdminSupabase: () => client },
  '@/lib/b1b2/ai-guard': {
    enforceAiUsage: async () => {
      state.ai += 1;
      return { allowed: false, userId: state.signedIn ? USER : null, headers: {}, response: NextResponse.json({ error: 'No checks left.' }, { status: 429 }) };
    },
  },
  '@/lib/b1b2/groq-client': { AI_TIME_LIMITS: {}, createGroqClient: noAi },
  '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
  '@/lib/b1b2/deletion-generation.mjs': {
    explicitEpochWasReplaced: async () => false,
    requireCurrentDeletionGeneration: async () => null,
    requireUploadEpochForFencedRequest: async () => null,
    readDeletionGeneration: async () => null,
    hasExplicitUploadGeneration: () => false,
  },
};
const practiceItem = {
  reviewPracticeItemWeek: () => state.rowWeek,
  checkReviewPracticeItem: () => ({ correct: true, correctAnswer: 'x', reason: 'x' }),
};
const savedWords = {
  ...savedWordFunctions,
  readSavedWord: async () => ({ supported: true, ok: true, row: { id: ID, source: 'personal', status: 'active', week_number: state.rowWeek, skill: 'reading', meaning: 'a meaning', text_start: 0 } }),
};

const json = (body, method = 'POST') => new NextRequest('https://example.test/api', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const query = (params) => new NextRequest(`https://example.test/api?${new URLSearchParams(params)}`);
const recording = (fields) => {
  const form = new FormData();
  form.set('audio', new File([new Uint8Array(4000)], 'a.webm', { type: 'audio/webm' }));
  for (const [key, value] of Object.entries(fields)) form.set(key, String(value));
  return new NextRequest('https://example.test/api', { method: 'POST', body: form });
};

/**
 * [route, request for a week, options]
 *  open: the status an open week gives here when it is not 200. These routes go
 *        on to their next rule, such as "answer the questions first", because the
 *        fake learner has saved nothing. AI routes stop at the fake allowance: 429.
 *  row: the week comes from the learner's own saved row, not from the request.
 */
const ROUTES = [
  ['week/grammar/mark', (week) => json({ week, ...grammarItem(week) })],
  ['week/grammar/say-it-check', (week) => json({ week, ...sayIt(week) })],
  ['week/vocabulary/mark', (week) => json({ week, ...choice(vocabulary.weeks.find((entry) => entry.week === week)?.chooseVerb[0]) })],
  ['week/input', (week) => json({ week, skill: 'reading' }), { open: 400 }],
  ['week/input/mark', (week) => json({ week, skill: 'reading', ...readingItem(week) })],
  ['week/input/reflection', (week) => json({ week, skill: 'reading', response: TEXT })],
  ['week/reading/gloss', (week) => json({ week, itemId: 'x', answer: 'x' }), { open: 403 }],
  ['week/listening/gloss', (week) => json({ week, itemId: 'x', answer: 'x' }), { open: 400 }],
  ['week/listening-play', (week) => json({ week, count: 1 }), { open: 204 }],
  ['week/words', (week) => json({ week, skill: 'reading', id: ID, kept: true }), { open: 400 }],
  ['week/saved-words', (week) => json({ action: 'save', week, skill: 'reading', position: 1 }), { name: 'save', open: 503 }],
  ['week/saved-words', () => json({ action: 'meaning', id: ID }), { name: 'meaning', row: true, stubs: { '@/lib/curriculum/saved-words.mjs': savedWords } }],
  ['week/sentence', (week) => json({ week, id: `W${week}-U1`, answer: TEXT }), { open: 400 }],
  ['week/sentence/example', (week) => query({ week, id: `W${week}-U1`, number: 1 }), { method: 'GET', visitor: true }],
  ['week/practice/finish', (week) => json({ week, skill: 'grammar' }), { open: 400 }],
  ['week/practice/fix', (week) => json({ week, skill: 'grammar', id: `W${week}-C1`, answer: 'x' }), { open: 409 }],
  ['week/speaking/capture', (week) => recording({ weekNumber: week, kind: 'first' }), { open: 400 }],
  ['week/speaking/check', () => json({ takeId: ID }), { row: true, open: 409 }],
  ['speaking/chat', (weekNumber) => json({ weekNumber, messages: [{ role: 'user', content: TEXT }] }), { ai: true }],
  ['speaking/evaluate', (weekNumber) => json({ weekNumber, transcript: TEXT }), { name: 'text', ai: true }],
  ['speaking/evaluate', (grammarWeek) => json({ grammarWeek, transcript: TEXT }), { name: 'grammar week', ai: true }],
  ['speaking/evaluate', (weekNumber) => recording({ weekNumber }), { name: 'recording', ai: true }],
  ['speaking/part3/turn', (weekNumber) => recording({ weekNumber, messages: '[]' }), { open: 429 }],
  ['writing/correct', (weekNumber) => json({ weekNumber, text: TEXT }), { ai: true }],
  ['writing/revision-skip', () => json({ submissionId: ID, reason: 'I have no more time this week.' }), { row: true }],
  ['mediation/feedback', (week) => json({ week, answer: TEXT, text: TEXT }), { ai: true }],
  ['participle/mark', (week) => json({ week, base: 'go', type: 'gap', answer: 'gone' }), { visitor: true }],
  ['review/practice-check', () => json({ itemId: 'x', answer: 'x' }), { row: true, stubs: { '@/lib/curriculum/review-enrichment': practiceItem } }],
  // A Say it clip is open for every published week, as the week pages are.
  ['week/grammar/say-it-audio', (week) => query({ week, id: 'none' }), { method: 'GET', visitor: true, practice: true, open: 404 }],
];

const loaded = new Map();
const quiet = {};
before(async () => {
  for (const name of ['error', 'info', 'warn']) { quiet[name] = console[name]; console[name] = () => {}; }
  delete process.env.GROQ_API_KEY;
  for (const entry of ROUTES) {
    const [route, , options = {}] = entry;
    loaded.set(entry, (await loadAppModule(`src/app/api/${route}/route.ts`, { ...stubs, ...options.stubs }))[options.method ?? 'POST']);
  }
});
after(() => Object.assign(console, quiet));

async function call(entry, week, learner) {
  start({ rowWeek: week, ...learner });
  const response = await loaded.get(entry)(entry[1](week));
  const body = await response.clone().json().catch(() => null);
  return { status: response.status, message: body?.error ?? body?.message ?? null };
}
/** Refused, with no AI check, nothing saved and nothing counted. */
function assertRefused(result, why) {
  assert.deepEqual(result, { status: 403, message: CLOSED }, why);
  assert.equal(state.ai, 0, `${why}: no AI check`);
  assert.deepEqual(state.writes, [], `${why}: nothing saved`);
}
const assertNotRefused = (result, why) => assert.notEqual(result.message, CLOSED, why);

for (const entry of ROUTES) {
  const [route, , options = {}] = entry;
  test(`${route}${options.name ? ` (${options.name})` : ''}: closed, unpublished and open week`, async () => {
    if (!options.practice) assertRefused(await call(entry, LATER, { currentWeek: 1 }), 'a week the learner has not reached');
    // The stored week can be 5 as soon as Week 4 is done.
    assertRefused(await call(entry, DRAFT, { currentWeek: DRAFT }), 'a reached week that is not published');
    assertRefused(await call(entry, DRAFT, { currentWeek: 32 }), 'an unpublished week for a learner far ahead');

    for (const week of [1, LATER]) {
      const open = await call(entry, week, { currentWeek: LATER });
      assertNotRefused(open, `open Week ${week}`);
      assert.equal(open.status, options.open ?? (options.ai ? 429 : 200), `open Week ${week}: ${open.message}`);
      if (options.ai) assert.equal(state.ai, 1, `open Week ${week} goes on to the AI check`);
    }

    // Staff: the same rule for the stored week; canViewWeek() opens the draft.
    for (const role of ['teacher', 'admin']) {
      assertNotRefused(await call(entry, DRAFT, { currentWeek: DRAFT, role }), `a draft week for a ${role} who has reached it`);
      if (!options.practice) assertRefused(await call(entry, DRAFT, { currentWeek: 1, role }), `a draft week for a ${role} who has not reached it`);
    }

    if (!options.practice) {
      const unknown = await call(entry, LATER, { unreadable: true });
      assert.equal(unknown.status, 503, 'progress that cannot be read opens nothing');
      assert.equal(state.ai, 0);
      assert.deepEqual(state.writes, []);
    }
  });
}

for (const entry of ROUTES.filter(([, , options]) => options?.visitor)) {
  test(`${entry[0]}: a visitor keeps Week 1 and gets no unpublished week`, async () => {
    assertNotRefused(await call(entry, 1, { signedIn: false }), 'Week 1');
    assertRefused(await call(entry, DRAFT, { signedIn: false }), 'an unpublished week');
  });
}

test('other routes still ask a visitor to sign in, with the same answer for every week', async () => {
  for (const entry of ROUTES.filter(([route, , options]) => !options?.visitor && route !== 'week/listening-play')) {
    const answers = [];
    for (const week of [1, LATER, DRAFT]) {
      const { status, message } = await call(entry, week, { signedIn: false });
      assert.deepEqual(state.writes, [], entry[0]);
      answers.push(`${status} ${message}`);
    }
    assert.equal(new Set(answers).size, 1, `${entry[0]}: ${answers}`);
    assert.match(answers[0], entry[2]?.ai ? /^429 / : /^401 /, entry[0]);
  }
});

test('Practice topics stay open for every published week, and closed for a draft week', async () => {
  const topics = {
    'speaking/chat': (weekNumber) => json({ weekNumber, source: 'labs', messages: [{ role: 'user', content: TEXT }] }),
    'speaking/evaluate': (weekNumber) => json({ weekNumber, source: 'labs', transcript: TEXT }),
    'speaking/part3/turn': (weekNumber) => recording({ weekNumber, source: 'labs' }),
    'participle/mark': (week) => json({ week, source: 'labs', base: 'go', type: 'gap', answer: 'gone' }),
  };
  for (const [route, request] of Object.entries(topics)) {
    const POST = loaded.get(ROUTES.find(([name]) => name === route));
    const ask = async (week, learner) => {
      start(learner);
      const response = await POST(request(week));
      return { status: response.status, message: (await response.json()).error ?? null };
    };
    assertNotRefused(await ask(4, { currentWeek: 1 }), `${route}: Week 4 topic for a Week 1 learner`);
    assertRefused(await ask(DRAFT, { currentWeek: DRAFT }), `${route}: a draft week's topic`);
  }
});

test('a week that is not in the course is closed, not an error', async () => {
  const mark = ROUTES[0];
  for (const week of [0, -1, 33]) assertRefused(await call(mark, week, { currentWeek: 32, role: 'admin' }), `Week ${week}`);
});

test('a working draft is always kept, so a refusal can never lose text', async () => {
  const { POST } = await loadAppModule('src/app/api/writing/draft/route.ts', {
    ...stubs,
    '@/lib/curriculum/work-storage': { saveDraft: async (_client, _user, target, text) => { state.drafts.push([target.weekNumber, text]); return { ok: true, updatedAt: 'now' }; } },
  });
  for (const week of [1, LATER, DRAFT]) {
    start({ currentWeek: 1 });
    const response = await POST(json({ source: 'week', weekNumber: week, text: TEXT }));
    assert.equal(response.status, 200);
    assert.deepEqual(state.drafts, [[week, TEXT]]);
    assert.equal(state.ai, 0);
  }
});

// ---------------------------------------------------------------- Part 2

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(`${root}${file}`, 'utf8');

/** Routes whose week check is in the shared function that does the work. */
const CHECK_IN_LIB = {
  'week/practice/finish': 'lib/curriculum/week-practice-finish.ts',
  'week/practice/fix': 'lib/curriculum/week-practice-fix.ts',
};
/** Routes that touch a week but must not refuse one. */
const NO_CHECK_NEEDED = {
  'writing/draft': "saves only the learner's working draft; a refusal could lose text",
  'week/refresh': 'works out the current week; returns a number, no content',
  'week/speaking/recording/[attemptId]/[take]': "plays the learner's own saved recording",
  'week/speaking/take/[takeId]': "plays the learner's own saved recording",
  'speaking/part3/recording/[turnId]': "plays the learner's own saved recording",
  'speaking/improved-tts': "reads out the learner's own improved answer",
  'checkpoints/portfolio': "lists the learner's own saved work",
  'feedback/report': "reports feedback on the learner's own saved work",
  'review/report': "reports the learner's own Review card",
  issues: 'a problem report stores the current week as a number',
  'monitor/errors': 'an error report; no content',
  'teacher/review': "staff only: a learner's saved work",
  'placement/complete': 'sets the start week; returns no content',
  'cron/retention': 'a scheduled job, not a learner route',
};
/** Routes with no week at all. Part 2 fails if one of these starts to read a week. */
const NO_WEEK = ['account/delete-data', 'ai/usage', 'checkpoints/recording/[attemptId]', 'cron/deletion-safety', 'extra-input',
  'feedback/undo-card', 'issues/[id]/attachment', 'mediation/dispute', 'participle/session', 'placement/score', 'review/check-rewrite',
  'review/more', 'speaking/transcribe', 'srs/review', 'stripe/checkout', 'stripe/webhook', 'teacher/feedback', 'teacher/pilot', 'version'];

const code = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
/** The shared check is called, and its answer is used. */
const asksTheCheck = (source) => /await checkWeekOpen\(/.test(code(source)) && /!access\.ok/.test(code(source))
  && /from '(?:@\/lib\/curriculum|\.)\/week-access'/.test(code(source));

/** What is wrong with one route, or null. */
function routeProblem(route, source) {
  if (asksTheCheck(source)) return null;
  if (route in CHECK_IN_LIB) {
    const file = CHECK_IN_LIB[route];
    const name = file.replace(/^lib\/curriculum\/|\.ts$/g, '');
    return code(source).includes(`@/lib/curriculum/${name}'`) && asksTheCheck(read(file)) ? null : `${route}: ${file} must call checkWeekOpen()`;
  }
  if (route in NO_CHECK_NEEDED) return null;
  if (NO_WEEK.includes(route)) return /week/i.test(code(source)) ? `${route} now uses a week: call checkWeekOpen()` : null;
  return `${route}: call checkWeekOpen(), or add the route here with the reason why not`;
}

const allRoutes = readdirSync(`${root}src/app/api`, { recursive: true }).map((file) => file.replaceAll('\\', '/'))
  .filter((file) => /(?:^|\/)route\.[jt]sx?$/.test(file));

test('every API route asks the shared week check, or says why it does not', () => {
  assert.ok(allRoutes.length > 50, 'the routes were found');
  const problems = allRoutes.map((file) => routeProblem(file.replace(/\/route\.[jt]sx?$/, ''), read(`src/app/api/${file}`))).filter(Boolean);
  assert.deepEqual(problems, []);
});

test('each route with the check is also run above, and the lists name real routes', () => {
  const names = allRoutes.map((file) => file.replace(/\/route\.[jt]sx?$/, ''));
  const checked = names.filter((name) => name in CHECK_IN_LIB || asksTheCheck(read(`src/app/api/${name}/route.ts`)));
  assert.deepEqual([...new Set(ROUTES.map(([route]) => route))].sort(), checked.sort());
  for (const name of [...Object.keys(CHECK_IN_LIB), ...Object.keys(NO_CHECK_NEEDED), ...NO_WEEK]) assert.ok(names.includes(name), name);
});

test('no route makes its own week rule from the stored week', () => {
  const own = allRoutes.filter((file) => /stored-current-week|readStored(?:CurrentWeek|Progress)/.test(code(read(`src/app/api/${file}`))));
  assert.deepEqual(own, []);
});

test('the guard finds a new weekly route without the check', () => {
  const open = "export async function POST(request) { const { week } = await request.json(); return Response.json(details.weeks[week]); }";
  const good = "import { checkWeekOpen } from '@/lib/curriculum/week-access';\nconst access = await checkWeekOpen({ client, userId, week });\nif (!access.ok) return refuse(access);";
  assert.match(routeProblem('week/new-step', open), /call checkWeekOpen/);
  assert.match(routeProblem('week/new-step', `// await checkWeekOpen( !access.ok\n${open}`), /call checkWeekOpen/, 'a comment is not a check');
  assert.match(routeProblem('week/new-step', good.replace('if (!access.ok) return refuse(access);', '')), /call checkWeekOpen/, 'the answer must be used');
  assert.match(routeProblem('version', open), /now uses a week/);
  assert.equal(routeProblem('week/new-step', good), null);
});
