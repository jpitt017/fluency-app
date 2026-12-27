import Link from 'next/link';
import { notFound } from 'next/navigation';
import DeletionEpochSync from '@/components/b1b2/DeletionEpochSync';
import OpenWeekTaskFromHash from '@/components/b1b2/OpenWeekTaskFromHash';
import RefreshCurrentWeekOnVisit from '@/components/b1b2/RefreshCurrentWeekOnVisit';
import RememberWeek from '@/components/b1b2/RememberWeek';
import WeekComplete from '@/components/b1b2/WeekComplete';
import WeekTaskCards from '@/components/b1b2/WeekTaskCards';
import { getViewer } from '@/lib/b1b2/data';
import { loadPageDeletionEpoch } from '@/lib/b1b2/page-deletion-epoch';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { loadSyllabusContent } from '@/lib/curriculum/syllabus';
import { canViewWeek } from '@/lib/curriculum/week-content-status';
import { ensureWeeklyPracticeSummary } from '@/lib/curriculum/week-practice-auto-finish';
import { loadWeekProgress } from '@/lib/curriculum/week-progress';
import { weekTasksFor } from '@/lib/curriculum/week-task-list';
import { WEEK_OVERVIEW_ANCHOR, weekNeededTasksDone, weekUnlockLead } from '@/lib/curriculum/week-tasks.mjs';

export const dynamic = 'force-dynamic';

/** The short week page: title, can-do and six task cards (7.46). */
export default async function LearnerWeekPage({ params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  if (!/^(?:[1-9]|[12][0-9]|3[0-2])$/.test(n)) notFound();
  const number = Number(n);
  const viewer = await getViewer();
  if (!canViewWeek(viewer.role, number)) notFound();
  // The epoch is read from the database on every load of this page, never
  // taken from a cookie or storage that may predate a deletion elsewhere.
  const [details, syllabus, deletionEpoch, currentWeek] = await Promise.all([
    loadLearnerWeek(number), loadSyllabusContent(), loadPageDeletionEpoch(), currentLearnerWeek(),
  ]);
  const week = syllabus.weeks.find((item) => item.number === number);
  if (!week) notFound();
  if (details && viewer.user?.id) await ensureWeeklyPracticeSummary(number);
  const progress = details ? await loadWeekProgress(viewer.user?.id ?? null, number) : null;

  const taskKeys = weekTasksFor(number).map((task) => task.key);
  const nextWeekVisible = number < 32 && canViewWeek(null, number + 1);
  const weekFinished = Boolean(progress) && weekNeededTasksDone(progress, { nextOpened: currentWeek > number });

  return <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:py-10">
    <DeletionEpochSync generation={deletionEpoch?.generation ?? null} completedAt={deletionEpoch?.completedAt ?? null} />
    <RefreshCurrentWeekOnVisit enabled={viewer.signedIn} currentWeek={currentWeek} />
    {!viewer.signedIn && <RememberWeek week={number} />}
    <header>
      <p className="text-small font-semibold text-primary">Week {number}</p>
      <h1 tabIndex={-1} data-route-heading className="font-serif text-title font-semibold">{week.theme}</h1>
      {!weekFinished && <p className="mt-4 rounded-card bg-success-soft p-4 text-body"><strong>By the end of this week I can… </strong>{week.cefr.canDo}.</p>}
    </header>
    {progress && weekFinished && <WeekComplete
      week={number}
      canDo={week.cefr.canDo}
      tasksLeft={taskKeys.filter((key) => !progress[key as keyof typeof progress]?.done).length}
      speakingLeft={!progress.speaking.done}
      nextWeekOpen={nextWeekVisible && currentWeek > number}
      nextWeekVisible={nextWeekVisible}
    />}
    {details && progress ? <section id={WEEK_OVERVIEW_ANCHOR} className="scroll-mt-20 space-y-4">
      <OpenWeekTaskFromHash week={number} />
      <h2 className="text-heading font-semibold">This week&apos;s tasks</h2>
      <WeekTaskCards
        week={number}
        progress={progress}
        available={taskKeys}
        unlockLead={weekUnlockLead({ week: number, currentWeek, nextWeekVisible, progress })}
      />
    </section> : <section id="week-activities-unavailable" className="scroll-mt-20 rounded-card border border-line p-5">
      <h2 tabIndex={-1} className="font-semibold">Week {number} activities are coming soon</h2>
      <p className="mt-2 text-sm">This week&apos;s tasks aren&apos;t ready yet. You can practise in Practice.</p>
      <Link className="mt-3 inline-block text-primary underline" href="/labs">Free practice</Link>
    </section>}
  </main>;
}
