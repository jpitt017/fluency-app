import 'server-only';
import { notFound } from 'next/navigation';
import { getViewer } from '@/lib/b1b2/data';
import { currentLearnerWeek } from './current-week';
import { learnerWeekFromParam } from './syllabus';
import { canViewWeek, clampToLearnerVisibleWeek } from './week-content-status';

/**
 * Who is looking at Practice, and for which week. `fromWeek` is true when the
 * learner came from a week page (?week=N); without it the tools are free
 * practice at the learner's current week.
 */
export async function loadPracticeWeek(weekParam: string | string[] | undefined) {
  const viewer = await getViewer();
  const requestedWeek = weekParam ? learnerWeekFromParam(weekParam) : await currentLearnerWeek();
  if (weekParam && !canViewWeek(viewer.role, requestedWeek)) notFound();
  const weekNumber = canViewWeek(viewer.role, requestedWeek) ? requestedWeek : clampToLearnerVisibleWeek(requestedWeek);
  return { viewer, weekNumber, fromWeek: Boolean(weekParam) };
}
