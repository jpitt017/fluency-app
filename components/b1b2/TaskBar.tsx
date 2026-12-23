'use client';

import Link from 'next/link';
import type { Ref } from 'react';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

export type TaskBarAction = {
  /** Short text on the button: "Back", "Next", "Finish", or the next task: "Listening →". */
  text: string;
  /** What it does, for a screen reader; contains `text`. */
  label?: string;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  /** The one thing to do now, so it takes the main colour. */
  primary?: boolean;
};

function BarButton({ action }: { action: TaskBarAction }) {
  const className = `${action.primary ? ACTION_BUTTON_CLASS : SECONDARY_ACTION_BUTTON_CLASS} shrink-0 max-[359px]:px-2`;
  if (action.href) return <Link href={action.href} prefetch={false} aria-label={action.label} className={className}>{action.text}</Link>;
  return <button type="button" aria-label={action.label} disabled={action.disabled} onClick={action.onClick} className={className}>{action.text}</button>;
}

/**
 * Back · where you are · Next, always at the bottom of the screen (7.46). It is
 * sticky and not fixed, so at the end of the page it rests under the task and
 * never covers the last line.
 */
export default function TaskBar({ label, back, next, position, detail, dockRef, className = '' }: {
  label: string;
  back: TaskBarAction;
  next: TaskBarAction | null;
  position: string;
  detail?: string | null;
  /** A row above the buttons; the listening player docks here. */
  dockRef?: Ref<HTMLDivElement>;
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-task-bar
      className={`sticky bottom-0 z-20 -mx-4 -mb-4 rounded-b-card border-t border-line bg-white sm:-mx-6 sm:-mb-6 ${className}`}
    >
      {dockRef && <div ref={dockRef} />}
      <div className="flex items-center justify-between gap-2 px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6">
      <BarButton action={back} />
      <p className="min-w-0 text-center text-small leading-tight text-ink-soft">
        <span className="block font-semibold text-ink">{position}</span>
        {detail && <span className="block">{detail}</span>}
      </p>
      {next ? <BarButton action={next} /> : <span className="w-11 shrink-0" />}
      </div>
    </div>
  );
}
