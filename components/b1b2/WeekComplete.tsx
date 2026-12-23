import Link from 'next/link';
import EndScreen from './EndScreen';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/**
 * The end of a week (7.55): the can-do with its tick, what is open now, and
 * what is left for anyone who wants more. It says a week is open only when the
 * server has opened it.
 */
export default function WeekComplete({ week, canDo, tasksLeft, nextWeekOpen, nextWeekVisible }: {
  week: number;
  canDo: string;
  tasksLeft: number;
  nextWeekOpen: boolean;
  nextWeekVisible: boolean;
}) {
  return (
    <EndScreen
      title={`Week ${week} finished`}
      next={nextWeekOpen ? { href: `/week/${week + 1}`, label: `Next: Week ${week + 1} →` } : null}
      actions={nextWeekVisible ? null : <Link href="/labs" prefetch={false} className={SECONDARY_ACTION_BUTTON_CLASS}>Practise more</Link>}
    >
      <p data-testid="week-can-do" className="rounded-control border border-line bg-white p-3 text-body">
        <span aria-hidden="true" className="font-semibold text-success">✓ </span><strong>Now I can… </strong>{canDo}.
      </p>
      {nextWeekOpen && <p role="status" className="text-body font-semibold">Week {week + 1} is open.</p>}
      {!nextWeekVisible && week < 32 && <p className="text-body">Week {week + 1} is not ready yet. You can practise more until it opens.</p>}
      {tasksLeft > 0 && <p className="text-small text-ink-soft">{tasksLeft === 1 ? '1 task is' : `${tasksLeft} tasks are`} still here if you want more practice.</p>}
    </EndScreen>
  );
}
