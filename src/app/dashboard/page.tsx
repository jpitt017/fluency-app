import Link from 'next/link';
import { WeeklyPaceSelector } from '@/components/b1b2/DashboardControls';
import WeekProgressList from '@/components/b1b2/WeekProgressList';
import { loadDashboard, loadHeaderSummary, loadObservabilitySummary, loadParticipleSecurity, loadReviewQueue } from '@/lib/b1b2/data';
import AiUsageDisclosure from '@/components/b1b2/AiUsageDisclosure';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { canViewWeek, clampToLearnerVisibleWeek, isStaffRole } from '@/lib/curriculum/week-content-status';
import { learnerWeekFromParam, loadSyllabusContent } from '@/lib/curriculum/syllabus';
import { loadWeekProgress } from '@/lib/curriculum/week-progress';
import { loadUnseenTeacherFeedbackCount } from '@/lib/curriculum/teacher-feedback';
import { createServerSupabase } from '@/utils/supabase/server';

import { ensureWeeklyPracticeSummary } from '@/lib/curriculum/week-practice-auto-finish';

/** "Review · about 8 minutes", or an honest line when nothing is due. */
function reviewLabel(review: { totalDue: number; queue: { minutes: number } }) {
  if (review.totalDue === 0) return 'Review · nothing due';
  const minutes = Math.max(1, review.queue.minutes || 1);
  return `Review · about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

export const dynamic = 'force-dynamic';
type DashboardProps = { searchParams: Promise<{ week?: string | string[] }> };

export default async function DashboardPage({ searchParams }: DashboardProps) {
  const param = (await searchParams).week;
  const [summary, data, currentWeek] = await Promise.all([
    loadHeaderSummary(), loadDashboard(), currentLearnerWeek(),
  ]);
  const staff = isStaffRole(summary.role);
  const requestedWeek = param && (summary.role === 'admin' || !summary.signedIn) ? learnerWeekFromParam(param) : currentWeek;
  const weekNumber = canViewWeek(summary.role, requestedWeek) ? requestedWeek : clampToLearnerVisibleWeek(requestedWeek);
  const syllabus = await loadSyllabusContent(weekNumber);
  if (data.userId) await ensureWeeklyPracticeSummary(weekNumber);
  const [review, weekProgress, participleSecurity, unseenFeedback] = await Promise.all([
    loadReviewQueue(), loadWeekProgress(data.userId, weekNumber), loadParticipleSecurity(),
    // New teacher feedback since the learner last looked at any of it. One
    // marker on their profile, so this is a comparison and not a read flag.
    (async () => {
      if (!data.userId) return 0;
      return loadUnseenTeacherFeedbackCount(await createServerSupabase(), data.userId);
    })(),
  ]);
  const week = syllabus.weeks.find((item) => item.number === weekNumber);
  const obs = staff ? await loadObservabilitySummary(7) : null;
  if (!data.signedIn) return <main className="mx-auto max-w-3xl px-4 py-16">
    <h1 className="font-serif text-3xl font-semibold">Your dashboard</h1>
    <p className="mt-3">See your goal for the week, practise your mistakes and check your progress.</p>
    <Link className="mt-5 inline-block rounded-xl bg-indigo-700 px-5 py-3 text-white" href="/login?next=/dashboard">Sign in</Link>
  </main>;
  return <main className="mx-auto max-w-5xl space-y-6 px-4 py-10">
    <RefreshCurrentWeekOnVisit enabled currentWeek={!param ? weekNumber : undefined} />
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6">
      <h1 className="font-serif text-3xl font-semibold">Start this week</h1>
      <p className="mt-2 font-semibold">Week {weekNumber}: {week?.theme}</p>
      <p className="mt-2">By the end of this week I can… {week?.cefr.canDo}</p>
      <Link href={`/week/${weekNumber}`} className="mt-4 inline-block rounded-xl bg-indigo-700 px-5 py-3 font-semibold text-white">Start this week</Link>
    </section>
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-serif text-2xl font-semibold">Review</h2>
      {/* The dashboard promise (requirement 3d): how long today's review is,
          from the cards that will actually be shown, not from the backlog. */}
      <p className="mt-2 font-semibold" data-testid="dashboard-review-time">
        {reviewLabel(review)}
      </p>
      <p className="mt-1 text-sm">
        {review.totalDue} cards due today · {review.reviewedToday} cards finished today
      </p>
      <p className="mt-1 text-sm font-semibold" data-testid="dashboard-verb-forms">{participleSecurity}</p>
      <Link href="/review" className="mt-3 inline-block font-semibold text-indigo-700">Practise your mistakes →</Link>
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
        <Link href="/portfolio" className="text-sm font-semibold text-indigo-800 underline">
          Read it →
        </Link>
      </section>
    )}
    <section className="rounded-2xl border border-stone-200 bg-white p-6">
      <h2 className="font-serif text-2xl font-semibold">Your progress</h2>
      <WeekProgressList week={weekNumber} progress={weekProgress} />
      <AiUsageDisclosure />
    </section>
    <WeeklyPaceSelector currentHours={data.weeklyGoalHours} />
    {staff && obs && <details className="rounded-xl border border-stone-200 bg-white p-5"><summary>Service statistics</summary>
      <p>Requests: {obs.total_requests} · Average: {obs.avg_latency_ms} ms · Failures: {obs.failure_count}</p>
      <p className="mt-1">TTS characters this month: {(obs.tts_monthly_chars ?? 0).toLocaleString('en-GB')} / {(obs.tts_monthly_char_limit ?? 40000).toLocaleString('en-GB')}</p>
    </details>}
  </main>;
}
