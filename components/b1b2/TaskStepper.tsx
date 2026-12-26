'use client';

import { useId, useState, type RefObject } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * "Step 2 of 6 · Practise" and a progress bar (7.48). On a phone the steps are
 * in a list that opens from the same line; on a wider screen they are one row.
 */
export default function TaskStepper({ label, steps, current, onSelect, headingRef, disabled = false }: {
  /** Name of the step list, e.g. "Grammar steps". */
  label: string;
  /**
   * An optional step has no number: it never counts towards the task. A `later`
   * step counts from the start, but opens only after an earlier step. A `skipped`
   * step still counts, but it is never shown as finished.
   */
  steps: { title: string; complete?: boolean; optional?: boolean; later?: boolean; skipped?: boolean }[];
  current: number;
  onSelect: (index: number) => void;
  headingRef?: RefObject<HTMLHeadingElement | null>;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const counted = steps.filter((step) => !step.optional);
  const total = counted.length;
  const shown = steps[current];
  // On an optional step the bar shows the counted steps already behind it.
  const position = shown?.optional ? steps.slice(0, current).filter((step) => !step.optional).length : counted.indexOf(shown) + 1;
  const place = shown?.optional ? 'Optional' : `Step ${position} of ${total}`;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 ref={headingRef} tabIndex={-1} data-practice-step-heading className="min-w-0 text-small font-semibold text-ink">
          {place} · {shown?.title}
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
        aria-label={place}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={position}
        className="h-2 overflow-hidden rounded-full bg-line"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${(position / total) * 100}%` }} />
      </div>
      <nav id={listId} aria-label={label} className={`${open ? 'grid' : 'hidden'} gap-1 rounded-control border border-line bg-white p-2 sm:flex sm:flex-wrap sm:gap-2 sm:border-0 sm:p-0`}>
        {steps.map((step, index) => {
          const active = index === current;
          const closed = step.later || step.skipped;
          const name = step.optional ? `${step.title} (optional)` : `${counted.indexOf(step) + 1}. ${step.title}`;
          return (
            <button
              key={step.title}
              type="button"
              aria-current={active ? 'step' : undefined}
              data-later={step.later || undefined}
              data-skipped={step.skipped || undefined}
              aria-label={`${name}${step.complete ? ', done' : step.skipped ? ', skipped' : step.later ? ', opens later' : ''}`}
              disabled={closed || (disabled && !active)}
              onClick={() => { setOpen(false); onSelect(index); }}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-small font-semibold ${
                active ? 'border-primary bg-primary text-white' : closed ? 'border-line bg-stone-50 text-ink-soft' : 'border-line bg-white text-ink hover:border-primary hover:bg-primary-soft'
              }`}
            >
              <span>{name}</span>
              {step.complete && <span aria-hidden="true" className={active ? 'text-white' : 'text-success'}>✓</span>}
              {step.later && <span className="shrink-0 text-small font-normal">Opens later</span>}
              {step.skipped && <span className="shrink-0 text-small font-normal">Skipped</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
