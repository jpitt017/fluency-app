'use client';

import { useId, useState, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * "Step 2 of 6 · Practise" and a progress bar (7.48). On a phone the steps are
 * in a list that opens from the same line; on a wider screen they are one row.
 */
export default function TaskStepper({ label, steps, current, onSelect, headingRef }: {
  /** Name of the step list, e.g. "Grammar steps". */
  label: string;
  steps: { title: string; complete?: boolean }[];
  current: number;
  onSelect: (index: number) => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const total = steps.length;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 ref={headingRef} tabIndex={-1} data-practice-step-heading className="min-w-0 text-small font-semibold text-ink">
          Step {current + 1} of {total} · {steps[current]?.title}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
          className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1 text-small font-semibold text-primary sm:hidden"
        >
          All steps
          <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <div
        role="progressbar"
        aria-label={`Step ${current + 1} of ${total}`}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={current + 1}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${((current + 1) / total) * 100}%` }} />
      </div>
      <nav id={listId} aria-label={label} className={`${open ? 'grid' : 'hidden'} gap-1 rounded-control border border-line bg-white p-2 sm:flex sm:flex-wrap sm:gap-2 sm:border-0 sm:p-0`}>
        {steps.map((step, index) => {
          const active = index === current;
          return (
            <button
              key={step.title}
              type="button"
              aria-current={active ? 'step' : undefined}
              aria-label={`${index + 1}. ${step.title}${step.complete ? ', done' : ''}`}
              onClick={() => { setOpen(false); onSelect(index); }}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-small font-semibold ${
                active ? 'border-primary bg-primary text-white' : 'border-line bg-white text-ink hover:border-primary hover:bg-primary-soft'
              }`}
            >
              <span>{index + 1}. {step.title}</span>
              {step.complete && <span aria-hidden="true" className={active ? 'text-white' : 'text-success'}>✓</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
