import Link from 'next/link';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/**
 * The calm end of a task (7.55): the result, one thing that went well, one
 * thing to review, and the next task. No streaks and no confetti.
 */
export default function EndScreen({ title, score, well, review, next, nextPrimary = true, actions, children }: {
  title: string;
  score?: ReactNode;
  well?: ReactNode;
  review?: ReactNode;
  next?: { href: string; label: string } | null;
  nextPrimary?: boolean;
  /** Other things to do, before the next task. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label={title} data-testid="end-screen" className="space-y-4 rounded-card border border-success-line bg-success-soft p-4 sm:p-6">
      <h3 className="flex items-center gap-3 text-subheading font-semibold">
        <span aria-hidden="true" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-success text-white"><Check className="h-5 w-5" strokeWidth={3} /></span>
        {title}
      </h3>
      {score && <p role="status" className="text-body">{score}</p>}
      {(well || review) && (
        <dl className="grid gap-3 sm:grid-cols-2">
          {well && <div className="rounded-control border border-line bg-white p-3"><dt className="text-small font-semibold text-success">You did well</dt><dd className="text-body">{well}</dd></div>}
          {review && <div className="rounded-control border border-line bg-white p-3"><dt className="text-small font-semibold text-primary">Look at this again</dt><dd className="text-body">{review}</dd></div>}
        </dl>
      )}
      {children}
      {(actions || next) && (
        <div className={ACTION_ROW_CLASS}>
          {actions}
          {next && <Link href={next.href} prefetch={false} className={nextPrimary ? ACTION_BUTTON_CLASS : 'inline-flex min-h-11 items-center justify-center rounded-lg border border-primary bg-white px-4 py-2 text-sm font-semibold text-primary hover:bg-primary-soft'}>{next.label}</Link>}
        </div>
      )}
    </section>
  );
}
