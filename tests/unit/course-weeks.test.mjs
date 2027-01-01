// The course has 32 weeks, and the app saves work for each of them (PR 7 of
// docs/plans/week-5-plan.md). A limit is not permission: a draft week stays
// closed. Nothing here is real: the database and the learner are fakes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { LAST_COURSE_WEEK, isCourseWeek } from '../../lib/curriculum/course-weeks.mjs';
import * as contentStatus from '../../lib/curriculum/week-content-status.mjs';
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
  // Even a released row plays nothing here: Week 32 has no script, and there is no Week 33.
  for (const week of [32, 33, 0]) assert.equal(await playable(week, [released(week)]), null, `Week ${week}`);
});
