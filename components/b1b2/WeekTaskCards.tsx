import Link from 'next/link';
import { BookA, BookOpen, Headphones, KeyRound, Mic, PenLine, Puzzle, type LucideIcon } from 'lucide-react';
import {
  WEEK_TASKS,
  weekTaskHref,
  weekTaskMinutesText,
  weekTaskNeededText,
  weekTaskStatus,
} from '@/lib/curriculum/week-tasks.mjs';
import type { WeekProgress, WeekTaskKey } from '@/lib/curriculum/week-progress';

const ICONS: Record<WeekTaskKey, LucideIcon> = {
  grammar: Puzzle,
  vocabulary: BookA,
  reading: BookOpen,
  listening: Headphones,
  speaking: Mic,
  writing: PenLine,
};

const CHIP_CLASS: Record<string, string> = {
  done: 'border-success-line bg-success-soft text-success',
  'in-progress': 'border-primary-line bg-primary-soft text-primary',
  'not-started': 'border-line bg-white text-ink-soft',
};

/**
 * The six task cards, the same on the week page and the dashboard: an icon, the
 * time, a status in words and colour, how much is done, and which tasks the
 * learner needs before the next week opens.
 */
export default function WeekTaskCards({
  week,
  progress,
  available,
  unlockLead = null,
}: {
  week: number;
  progress: WeekProgress;
  /** Tasks this week has; every task when it is left out. */
  available?: string[];
  /** "To open Week 2,", or null when the next week is already open. */
  unlockLead?: string | null;
}) {
  const tasks = WEEK_TASKS.filter((task) => !available || available.includes(task.key));
  const doneCount = tasks.filter((task) => progress[task.key as WeekTaskKey]?.done).length;
  return (
    <div className="space-y-4">
      <div>
        <p className="font-semibold" aria-live="polite">{doneCount} of {tasks.length} tasks done</p>
        <div
          role="progressbar"
          aria-label="This week's task progress"
          aria-valuemin={0}
          aria-valuemax={tasks.length}
          aria-valuenow={doneCount}
          className="mt-2 h-2 overflow-hidden rounded-full bg-line"
        >
          <div className="h-full rounded-full bg-success" style={{ width: `${tasks.length ? (doneCount / tasks.length) * 100 : 0}%` }} />
        </div>
      </div>
      {unlockLead && (
        <p className="flex items-start gap-2 text-small text-ink-soft">
          <KeyRound aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{unlockLead} finish Speaking, Writing, and either Reading or Listening.</span>
        </p>
      )}
      <ul className="grid gap-3 sm:grid-cols-2">
        {tasks.map((task) => {
          const item = progress[task.key as WeekTaskKey];
          const Icon = ICONS[task.key as WeekTaskKey];
          const status = weekTaskStatus(item);
          const needed = unlockLead && !item.done ? weekTaskNeededText(task.key) : null;
          const percent = item.done ? 100 : item.total ? Math.round((item.itemsAnswered / item.total) * 100) : 0;
          return (
            <li key={task.key}>
              <Link
                href={weekTaskHref(week, task.key)}
                prefetch={false}
                data-task-card={task.key}
                className="flex h-full gap-3 rounded-card border border-line bg-white p-4 shadow-card transition-colors hover:border-primary"
              >
                <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary">
                  <Icon className="h-5 w-5" strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <span className="text-body font-semibold text-ink">{task.label}</span>
                    <span data-status={status.key} className={`rounded-full border px-2.5 py-0.5 text-small font-semibold ${CHIP_CLASS[status.key]}`}>{status.label}</span>
                  </span>
                  <span className="mt-1 block text-small text-ink-soft">
                    {weekTaskMinutesText(task.minutes)}
                    {!item.done && item.itemsAnswered > 0 && item.total > 0 && ` · ${item.itemsAnswered} of ${item.total} done`}
                  </span>
                  <span aria-hidden="true" className="mt-2 block h-1.5 overflow-hidden rounded-full bg-line">
                    <span className={`block h-full rounded-full ${item.done ? 'bg-success' : 'bg-primary'}`} style={{ width: `${percent}%` }} />
                  </span>
                  {needed && (
                    <span className="mt-2 flex items-center gap-1.5 text-small font-semibold text-ink">
                      <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0" />{needed}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="text-small text-ink-soft">Minutes are estimates.</p>
    </div>
  );
}
