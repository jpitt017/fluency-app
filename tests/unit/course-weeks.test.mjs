// The course has 32 weeks, and the app saves work for each of them (PR 7 of
// docs/plans/week-5-plan.md). A limit is not permission: a draft week stays
// closed. Nothing here is real: the database and the learner are fakes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LAST_COURSE_WEEK, isCourseWeek } from '../../lib/curriculum/course-weeks.mjs';
import * as contentStatus from '../../lib/curriculum/week-content-status.mjs';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { grammarSentences } from '../../lib/curriculum/content/grammar-sentences.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const WEEK_NOT_OPEN = 'This week is not open yet.';

/** The real status file, with Weeks 1 to 32 published: how the app is once every week is open. */
const everyWeekOpen = {
  ...contentStatus,
  isLearnerVisibleWeek: (week) => isCourseWeek(week),
  canViewWeek: (_role, week) => isCourseWeek(week),
};

test('the course has Weeks 1 to 32, and a week is a whole number', () => {
  assert.equal(LAST_COURSE_WEEK, 32);
  for (const week of [1, 4, 5, 32]) assert.equal(isCourseWeek(week), true, String(week));
  for (const week of [0, 33, -1, 1.5, NaN, Infinity, null, undefined, '5', '05']) assert.equal(isCourseWeek(week), false, String(week));
});

// ------------------------------------------------ participle answers

/** A learner's answer to the participle check, and what was saved. */
async function markParticiple(week, { currentWeek = 32, source, status, answer = 'gone', saveError = null } = {}) {
  const saved = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'learner' } }, error: null }) },
    from: (table) => {
      const query = new Proxy({}, { get: (_, method) => {
        if (method === 'then') return (resolve) => resolve({ data: { current_week: currentWeek, placement_result: null, role: 'learner' }, error: null });
        if (method === 'insert') return async (row) => { saved.push([table, row]); return { error: saveError }; };
        return () => query;
      } });
      return query;
    },
  };
  const { POST } = await loadAppModule('src/app/api/participle/mark/route.ts', {
    'next/server': { NextResponse: Response },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => client },
    ...(status ? { './week-content-status.mjs': status } : {}),
  });
  const response = await POST(new Request('https://example.test', {
    method: 'POST', body: JSON.stringify({ week, source, base: 'go', type: 'gap', answer }),
  }));
  return { status: response.status, body: await response.json(), saved };
}

test('participle answers are saved in every open week from 1 to 32', async () => {
  for (const week of [1, 4, 5, 32]) {
    const { status, body, saved } = await markParticiple(week, { status: everyWeekOpen });
    assert.deepEqual([status, body.correct, body.saved], [200, true, true], `Week ${week}`);
    assert.deepEqual(saved, [['week_grammar_attempts', { user_id: 'learner', week_number: week, item_id: 'pp-go-g', answer: 'gone', correct: true }]]);
  }
});

test('Week 33, a draft week and a week not reached yet save nothing and give no answer', async () => {
  for (const [week, options, why] of [
    [33, { status: everyWeekOpen }, 'not in the course'],
    [33, { status: everyWeekOpen, source: 'labs' }, 'not in the course, from Practice'],
    [0, { status: everyWeekOpen }, 'not in the course'],
    [5, {}, 'Week 5 is a draft'],
    [5, { source: 'labs' }, 'Week 5 is a draft, from Practice'],
    [32, {}, 'Week 32 is a draft'],
    [4, { currentWeek: 1 }, 'a learner in Week 1'],
  ]) {
    const { status, body, saved } = await markParticiple(week, options);
    assert.deepEqual([status, body, saved], [403, { error: WEEK_NOT_OPEN }, []], `Week ${week}: ${why}`);
  }
});

test('practice without a week is still marked and not saved', async () => {
  const { status, body, saved } = await markParticiple(null, { source: 'labs' });
  assert.deepEqual([status, body.correct, body.saved, saved], [200, true, false, []]);
});

test('before 0112 the database refuses a later week: the learner still gets the mark', async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const { status, body } = await markParticiple(5, { status: everyWeekOpen, saveError: { message: 'week_grammar_attempts_week_number_check' } });
    assert.deepEqual([status, body.correct, body.saved], [200, true, false]);
  } finally {
    console.error = quiet;
  }
});

// ------------------------------------------------------------ listening

const AUDIO = 'https://example.test/course-audio/';
const released = (week) => ({ week, audio_url: `${AUDIO}week-${week}.mp3`, captions_url: null, source: 'ai-trial', duration_seconds: 140, released: true });

/** What the page gets for a week, with these rows in the database. */
async function playable(week, rows) {
  const { loadPlayableTrialAudio } = await loadAppModule('lib/curriculum/load-listening-audio.ts', {
    '@/utils/supabase/server': { createServerSupabase: async () => ({ from: () => ({ select: async () => ({ data: rows, error: null }) }) }) },
  });
  return loadPlayableTrialAudio(week);
}

test('a released track plays in Weeks 1, 4 and 5, with its speakers', async () => {
  const rows = [1, 4, 5].map(released);
  const speakers = {
    1: 'Host (southern English) · Ellie (Scottish)',
    4: 'Joanne (Yorkshire)',
    5: 'Kirsty (Scottish) · Gareth (Welsh) · Denise (Midlands)',
  };
  for (const week of [1, 4, 5]) {
    const trial = await playable(week, rows);
    assert.deepEqual([trial.week, trial.audioUrl, trial.speakers, trial.durationSeconds], [week, `${AUDIO}week-${week}.mp3`, speakers[week], 140]);
  }
});

test('no track plays without a release, or in a week with no script', async () => {
  for (const week of [1, 4, 5]) {
    assert.equal(await playable(week, []), null, `Week ${week}: no row`);
    assert.equal(await playable(week, [{ ...released(week), released: false }]), null, `Week ${week}: not released`);
  }
  // Even a released row plays nothing here: Weeks 31 and 32 have no script, and there is no Week 33.
  // AGENTS.md gives Week 31 as the safe example: if this fails, choose another week there.
  assert.equal(contentStatus.isLearnerVisibleWeek(31), false);
  for (const week of [31, 32, 33, 0]) assert.equal(await playable(week, [released(week)]), null, `Week ${week}`);
});

// ----------------------------------------------------- grammar "Use it"

test('"Use it" needs its support in every week, and every written week has it', async () => {
  const { learnerGrammar } = await loadAppModule('lib/curriculum/learner-grammar.ts');
  for (const week of weekDetails.weeks.map((entry) => entry.number)) {
    const items = learnerGrammar(week).steps.find((step) => step.title === 'Use it').items;
    assert.ok(items.length > 0 && items.every((item) => item.useItSupport?.pattern), `Week ${week}`);
  }
  for (const week of [32, 33]) assert.equal(learnerGrammar(week), null, `Week ${week} has no grammar yet`);

  // Without it, the week stops with a clear message, in Week 5 as in Week 1.
  const missing = { grammarUseItSupport: (week) => ({ ...grammarSentences.weeks.find((entry) => entry.week === week), items: [] }) };
  const broken = await loadAppModule('lib/curriculum/learner-grammar.ts', { './week-sentence-support': missing });
  for (const week of [1, 5]) assert.throws(() => broken.learnerGrammar(week), new RegExp(`Missing Use it support for W${week}-`));
});

// ------------------------------------------------------ the teacher's page

const pageStubs = (requireTeacherViewer) => ({
  '@/lib/auth/require-teacher': { requireTeacherViewer },
  'next/navigation': { notFound: () => { throw new Error('not found'); } },
  'next/link': { __esModule: true, default: ({ children }) => children },
});
async function teacherPage(week) {
  const { default: Page } = await loadAppModule('src/app/curriculum/weeks/[week]/page.tsx', pageStubs(async () => ({ id: 'teacher', role: 'teacher' })));
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ week }) }));
}

test('a teacher sees the reading and listening of Weeks 1, 4 and 5', async () => {
  for (const [week, group] of [[1, '1–4'], [4, '1–4'], [5, '5–8']]) {
    const html = await teacherPage(String(week));
    for (const mode of ['listening', 'reading']) {
      assert.ok(html.includes(`aria-label="Full ${mode} spec"`), `Week ${week} ${mode}`);
      assert.ok(html.includes(`Sourced from the Weeks ${group} ${mode} brief`), `Week ${week} ${mode}`);
      assert.ok(html.includes(weekDetails[mode].weeks.find((entry) => entry.week === week).questions[0].id));
    }
  }
});

test('the page of an unwritten week has no panels, and Week 33 has no page', async () => {
  assert.doesNotMatch(await teacherPage('32'), /Full (?:listening|reading) spec/);
  for (const week of ['0', '33', 'x']) await assert.rejects(teacherPage(week), /not found/);
});

// -------------------------------------------------------- Week 5 is a draft

test('the real status file: Weeks 1-4 are open, and Week 5 and later are closed to learners', () => {
  for (const week of [1, 2, 3, 4]) assert.equal(contentStatus.canViewWeek('learner', week), true);
  assert.equal(contentStatus.getWeekContentStatus(5), 'draft');
  for (const week of [5, 32, 33]) for (const role of ['learner', null]) assert.equal(contentStatus.canViewWeek(role, week), false);
});

test('a learner gets "not found" on every page of a closed week, before anything is loaded', async () => {
  for (const page of ['src/app/week/[n]/page.tsx', 'src/app/week/[n]/[task]/page.tsx']) {
    let loaded = 0;
    const anything = new Proxy(function () {}, {
      get: (_target, key) => (key === '__esModule' ? true : anything),
      apply: () => { loaded += 1; return anything; },
    });
    const names = [...readFileSync(page, 'utf8').matchAll(/from ['"]([^'"]+)['"]/g)].map((match) => match[1]);
    const stubs = Object.fromEntries([...names, 'react/jsx-runtime'].map((name) => [name, anything]));
    Object.assign(stubs, {
      'next/navigation': { notFound: () => { throw new Error('not found'); }, redirect: () => { throw new Error('redirect'); } },
      '@/lib/curriculum/week-content-status': contentStatus,
      '@/lib/curriculum/week-content-status.mjs': contentStatus,
      '@/lib/curriculum/learner-week': { loadLearnerWeek: async () => { throw new Error('opened'); } },
    });
    const open = async (n, role) => {
      stubs['@/lib/b1b2/data'] = { getViewer: async () => ({ role, user: { id: 'someone' }, signedIn: true }) };
      const { default: Page } = await loadAppModule(page, stubs);
      loaded = 0;
      return Page({ params: Promise.resolve({ n, task: 'listening' }) });
    };
    for (const n of ['5', '32', '33', '05', '0']) {
      await assert.rejects(open(n, 'learner'), /not found/, `${page}, Week ${n}`);
      assert.equal(loaded, 0, `${page} loaded something for Week ${n}`);
    }
    // The same pages do go on for an open week, and for a teacher who checks the draft.
    for (const n of ['1', '4']) await assert.rejects(open(n, 'learner'), /opened/, `${page}, Week ${n}`);
    await assert.rejects(open('5', 'teacher'), /opened/, page);
  }
});

test('no browser file has the Week 5 track, its speakers or the server list of tracks', () => {
  const files = new Set(browserComponents());
  for (const file of files) for (const next of imports(file)) files.add(next);
  assert.ok([...files].some((file) => file.endsWith('listening-audio.ts')), 'the browser does load the early tracks');
  for (const file of files) {
    assert.doesNotMatch(file, /listening-track|weeks-05-08/);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /Switched On|Kirsty|Gareth|Denise/, file);
  }
});
