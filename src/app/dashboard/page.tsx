import Link from 'next/link';
import { WeeklyPaceSelector } from '@/components/b1b2/DashboardControls';
import WeekTaskCards from '@/components/b1b2/WeekTaskCards';
import { loadDashboard, loadHeaderSummary, loadObservabilitySummary, loadParticipleSecurity, loadReviewQueue } from '@/lib/b1b2/data';
import ExtraInputCard from '@/components/b1b2/ExtraInputCard';
import { reviewCountLine } from '@/lib/b1b2/review-queue.mjs';
import { loadExtraInput } from '@/lib/curriculum/extra-input.mjs';
import AiUsageDisclosure from '@/components/b1b2/AiUsageDisclosure';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { canViewWeek, isStaffRole } from '@/lib/curriculum/week-content-status';
import { dashboardWeekFor, openedLearnerWeeks, parseRequestedWeek } from '@/lib/curriculum/dashboard-weeks.mjs';
import { getWeek as getWeekFromCatalogue, loadSyllabusContent } from '@/lib/curriculum/syllabus';
import { loadWeekProgress } from '@/lib/curriculum/week-progress';
import { loadRecordings } from '@/lib/curriculum/work-storage';
import { oneLineSpeakingFeedback, speakingWorkCards } from '@/lib/curriculum/portfolio-speaking.mjs';
import LocalDateTime from '@/components/b1b2/LocalDateTime';
import { WEEK_TASKS, weekUnlockLead } from '@/lib/curriculum/week-tasks.mjs';
import { loadUnseenTeacherFeedbackCount } from '@/lib/curriculum/teacher-feedback';
import { createServerSupabase } from '@/utils/supabase/server';

import { ensureWeeklyPracticeSummary } from '@/lib/curriculum/week-practice-auto-finish';

/** "Review · about 8 minutes", or an honest line when nothing is due. */
function reviewLabel(review: { totalDue: number; queue: { minutes: number; shown: number } }) {
  if (review.totalDue === 0) return 'Review · nothing due';
  if (review.queue.shown === 0) return 'Review · done for today';
  const minutes = Math.max(1, review.queue.minutes || 1);
  return `Review · about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

/**
 * One line per opened week: "Week 1 · 5 of 6 ✓" linking to /week/1. Earlier
 * weeks stay reachable after the current week moves on; a week that has not
 * opened yet is never listed, because `openedLearnerWeeks` stops at the
 * learner's current week.
 */
function OpenedWeeks({
  weeks, weekNumber, currentWeek, progressByWeek, themes,
}: {
  weeks: number[];
  weekNumber: number;
  currentWeek: number;
  progressByWeek: Record<number, { done: number; total: number }>;
  themes: Record<number, string>;
}) {
  if (weeks.length <= 1) return null;
  return <section className="rounded-2xl border border-stone-200 bg-white p-6" data-testid="dashboard-opened-weeks">
    <h2 className="font-serif text-2xl font-semibold">Your weeks</h2>
    <p className="mt-1 text-sm text-stone-600">Every week you have opened stays here. Go back any time.</p>
    <ul className="mt-4 grid gap-2">
      {weeks.map((number) => {
        const progress = progressByWeek[number] ?? { done: 0, total: WEEK_TASKS.length };
        const complete = progress.total > 0 && progress.done >= progress.total;
        const showing = number === weekNumber;
        return <li key={number}>
          <Link
            href={number === currentWeek ? '/dashboard' : `/dashboard?week=${number}`}
            prefetch={false}
            aria-current={showing ? 'page' : undefined}
            className={`flex min-h-16 flex-wrap items-center justify-between gap-2 rounded-xl border p-3 hover:border-indigo-400 ${showing ? 'border-indigo-300 bg-indigo-50/40' : 'border-stone-200'}`}
          >
            <span>
              <strong>Week {number}</strong>
              <span className="mt-1 block text-sm text-stone-600">{themes[number] ?? ''}</span>
            </span>
            <span className="text-sm font-semibold" data-testid={`dashboard-week-${number}-progress`}>
              {progress.done} of {progress.total} {complete ? '✓' : ''}
            </span>
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}

export const dynamic = 'force-dynamic';
type DashboardProps = { searchParams: Promise<{ week?: string | string[] }> };

export default async function DashboardPage({ searchParams }: DashboardProps) {
  const param = (await searchParams).week;
  const [summary, data, currentWeek] = await Promise.all([
    loadHeaderSummary(), loadDashboard(), currentLearnerWeek(),
  ]);
  const staff = isStaffRole(summary.role);
  // A learner may go back to any week they have opened, never forward to a week
  // that has not opened yet; the advance rule itself lives in
  // `refresh_current_week()` and is untouched.
  const requestedWeek = parseRequestedWeek(param);
  const weekNumber = dashboardWeekFor({
    role: summary.role, signedIn: Boolean(summary.signedIn), requestedWeek, currentWeek,
  });
  // The visible history is the current week plus every open week before it.
  const openedWeeks = summary.signedIn && !staff ? openedLearnerWeeks(currentWeek) : [];
  const historyWeeks = openedWeeks.includes(weekNumber) ? openedWeeks : [weekNumber];
  const syllabus = await loadSyllabusContent(weekNumber);
  if (data.userId) await ensureWeeklyPracticeSummary(weekNumber);
  const [review, weekProgress, participleSecurity, unseenFeedback, latestSpeaking, extraInput] = await Promise.all([
    loadReviewQueue(), loadWeekProgress(data.userId, weekNumber), loadParticipleSecurity(),
    // New teacher feedback since the learner last looked at any of it. One
    // marker on their profile, so this is a comparison and not a read flag.
    (async () => {
      if (!data.userId) return 0;
      return loadUnseenTeacherFeedbackCount(await createServerSupabase(), data.userId);
    })(),
    // The newest checked piece of speaking, named the same way as in My work.
    (async () => {
      const client = data.userId ? await createServerSupabase() : null;
      if (!client || !data.userId) return null;
      return speakingWorkCards(await loadRecordings(client, data.userId, { limit: 20 })).find((card) => card.feedback) ?? null;
    })(),
    (async () => {
      const client = data.userId ? await createServerSupabase() : null;
      return client && data.userId ? loadExtraInput(client, data.userId) : null;
    })(),
  ]);
  // Each opened week keeps its own line, so an earlier week's progress is still
  // visible after the current week moves on. The week loaded above is reused
  // rather than read twice.
  const historyProgress = await Promise.all(historyWeeks.map(async (number) =>
    [number, number === weekNumber ? weekProgress : await loadWeekProgress(data.userId, number)] as const));
  const historyThemes: Record<number, string> = {};
  for (const number of historyWeeks) {
    // The bundled catalogue has every week's theme; `syllabus` above only
    // carries the week this request renders.
    historyThemes[number] = getWeekFromCatalogue(number)?.theme ?? '';
  }
  const historyCounts: Record<number, { done: number; total: number }> = {};
  for (const [number, progress] of historyProgress) {
    const total = WEEK_TASKS.length;
    historyCounts[number] = {
      done: WEEK_TASKS.filter((task) => progress[task.key as keyof typeof progress]?.done).length,
      total,
    };
  }
  const week = syllabus.weeks.find((item) => item.number === weekNumber);
  // Once a task is done the learner is continuing, not starting (7.53).
  const doneTasks = historyCounts[weekNumber]?.done ?? 0;
  const startLabel = doneTasks > 0 || weekNumber !== currentWeek
    ? `Continue Week ${weekNumber} · ${doneTasks} of ${WEEK_TASKS.length} done`
    : 'Start this week';
  const obs = staff ? await loadObservabilitySummary(7) : null;
  if (!data.signedIn) return <main className="mx-auto max-w-3xl px-4 py-16">
    <h1 className="font-serif text-3xl font-semibold">Your dashboard</h1>
    <p className="mt-3">See your goal for the week, practise your mistakes and check your progress.</p>
    <Link className="mt-5 inline-block rounded-xl bg-indigo-700 px-5 py-3 text-white" href="/login?next=/dashboard">Sign in</Link>
  </main>;
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-10">
    <RefreshCurrentWeekOnVisit enabled currentWeek={weekNumber === currentWeek ? weekNumber : undefined} />
    {weekNumber !== currentWeek && <p className="text-sm text-stone-600">
      You are looking back at Week {weekNumber}. Your current week is Week {currentWeek}.{' '}
      <Link href="/dashboard" className="font-semibold text-indigo-700 underline">Back to Week {currentWeek} →</Link>
    </p>}
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
      <h1 className="font-serif text-3xl font-semibold">{startLabel}</h1>
      <p className="mt-2 font-semibold">Week {weekNumber}: {week?.theme}</p>
      <p className="mt-2">By the end of this week I can… {week?.cefr.canDo}.</p>
      <Link href={`/week/${weekNumber}`} className="mt-4 inline-block rounded-xl bg-indigo-700 px-5 py-3 font-semibold text-white">
        {startLabel}
      </Link>
    </section>
    {!staff && !data.telemetry.placementRecommendation && (
      <section className="rounded-2xl border border-indigo-200 bg-indigo-50 p-6" data-testid="dashboard-level-test">
        <h2 className="font-serif text-2xl font-semibold">Level test</h2>
        <p className="mt-2">You haven&apos;t done the level test yet. It takes about 30 minutes and shows your level.</p>
        <Link href="/onboarding/placement" className="mt-1 inline-flex min-h-11 items-center font-semibold text-indigo-700 underline">Do the level test →</Link>
      </section>
    )}
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-serif text-2xl font-semibold">Review</h2>
      {/* The dashboard promise (requirement 3d): how long today's review is,
          from the cards that will actually be shown, not from the backlog. */}
      <p className="mt-2 font-semibold" data-testid="dashboard-review-time">
        {reviewLabel(review)}
      </p>
      <p className="mt-1 text-sm">
        {review.totalDue > 0 && <span data-testid="review-count">{reviewCountLine(review.queue.shown, review.queue.remaining)}</span>}
        {review.totalDue > 0 && <br />}
        {review.reviewedToday} {review.reviewedToday === 1 ? 'card' : 'cards'} reviewed today
      </p>
      <p className="mt-1 text-sm font-semibold" data-testid="dashboard-verb-forms">{participleSecurity}</p>
      <Link href="/review" className="mt-1 inline-flex min-h-11 items-center font-semibold text-indigo-700">Practise your mistakes →</Link>
    </section>
    {unseenFeedback > 0 && (
      <section
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-5"
        data-testid="teacher-feedback-badge"
      >
        <p className="text-sm font-semibold text-amber-950">
          <span className="mr-2 inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-amber-500 px-1.5 text-xs font-bold text-white">
            {unseenFeedback}
          </span>
          New teacher feedback {unseenFeedback === 1 ? 'is' : 'are'} waiting on your work.
        </p>
        <Link href="/portfolio" className="inline-flex min-h-11 items-center text-sm font-semibold text-indigo-800 underline">
          Read it →
        </Link>
      </section>
    )}
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-serif text-2xl font-semibold">Your progress</h2>
      <div className="mt-4"><WeekTaskCards
        week={weekNumber}
        progress={weekProgress}
        unlockLead={weekUnlockLead({ week: weekNumber, currentWeek, nextWeekVisible: weekNumber < 32 && canViewWeek(null, weekNumber + 1), progress: weekProgress })}
      /></div>
      <AiUsageDisclosure />
    </section>
    <section className="rounded-2xl border border-stone-200 bg-white p-6" data-testid="dashboard-latest-speaking">
      <h2 className="font-serif text-2xl font-semibold">Latest speaking</h2>
      {latestSpeaking ? <>
        <p className="mt-2 font-semibold">{latestSpeaking.name}</p>
        <p className="text-sm text-stone-600"><LocalDateTime iso={latestSpeaking.createdAt} /></p>
        <p className="mt-2 text-sm">{oneLineSpeakingFeedback(latestSpeaking.feedback, latestSpeaking.turns)}</p>
        <Link href="/portfolio" className="mt-1 inline-flex min-h-11 items-center font-semibold text-indigo-700">See it in My work →</Link>
      </> : <p className="mt-2 text-sm">Your latest checked speaking shows here after you record a talk.</p>}
    </section>
    {extraInput?.supported && <ExtraInputCard minutes={extraInput.minutes} entries={extraInput.entries} />}
    <OpenedWeeks weeks={historyWeeks} weekNumber={weekNumber} currentWeek={currentWeek} progressByWeek={historyCounts} themes={historyThemes} />
    <WeeklyPaceSelector currentHours={data.weeklyGoalHours} />
    {staff && obs && <details className="rounded-xl border border-stone-200 bg-white p-5"><summary>Service statistics</summary>
      <p>Requests: {obs.total_requests} · Average: {obs.avg_latency_ms} ms · Failures: {obs.failure_count}</p>
      <p className="mt-1">TTS characters this month: {(obs.tts_monthly_chars ?? 0).toLocaleString('en-GB')} / {(obs.tts_monthly_char_limit ?? 40000).toLocaleString('en-GB')}</p>
    </details>}
  </main>;
}
