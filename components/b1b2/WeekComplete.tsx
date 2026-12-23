import Link from 'next/link';
import EndScreen from './EndScreen';
import { SECONDARY_ACTION_BUTTON_CLASS, weekEndTitle, weekTaskHref } from '@/lib/curriculum/week-tasks.mjs';

/**
 * The end of a week (7.55): the can-do with its tick, what is open now, and
 * what is left. "Week 1 finished" is only for all the tasks, and a week is
 * called open only when the server has opened it.
 */
export default function WeekComplete({ week, canDo, tasksLeft, speakingLeft, nextWeekOpen, nextWeekVisible }: {
  week: number;
  canDo: string;
  /** All tasks that are not done, speaking included. */
  tasksLeft: number;
  /** The long turn is saved, but the Part 3 discussion is not finished. */
  speakingLeft: boolean;
  nextWeekOpen: boolean;
  nextWeekVisible: boolean;
}) {
  const moreTasks = tasksLeft - Number(speakingLeft);
  return (
    <EndScreen
      title={weekEndTitle({ week, tasksLeft, nextWeekOpen })}
      next={nextWeekOpen ? { href: `/week/${week + 1}`, label: `Next: Week ${week + 1} →` } : null}
      actions={nextWeekVisible ? null : <Link href="/labs" prefetch={false} className={SECONDARY_ACTION_BUTTON_CLASS}>Practise more</Link>}
    >
      <p data-testid="week-can-do" className="rounded-control border border-line bg-white p-3 text-body">
        <span aria-hidden="true" className="font-semibold text-success">✓ </span><strong>Now I can… </strong>{canDo}.
      </p>
      {nextWeekOpen && tasksLeft === 0 && <p role="status" className="text-body font-semibold">Week {week + 1} is open.</p>}
      {speakingLeft && (
        <p className="text-body">
          Your speaking discussion is still to do.{' '}
          <Link href={weekTaskHref(week, 'speaking')} prefetch={false} className="inline-flex min-h-11 items-center font-semibold text-primary underline">Go to Speaking</Link>
        </p>
      )}
      {!nextWeekVisible && week < 32 && <p className="text-body">Week {week + 1} is not ready yet. You can practise more until it opens.</p>}
      {moreTasks > 0 && <p className="text-small text-ink-soft">{moreTasks === 1 ? '1 task is' : `${moreTasks} tasks are`} still here if you want more practice.</p>}
    </EndScreen>
  );
}
