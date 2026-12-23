'use client';

import { useId } from 'react';
import { Check, X } from 'lucide-react';
import { OPTION_STATE_TEXT, optionState } from '@/lib/curriculum/option-state.mjs';

const CARD_CLASS: Record<string, string> = {
  idle: 'border-line-strong bg-white hover:border-primary',
  selected: 'border-primary bg-primary-soft ring-1 ring-primary',
  correct: 'border-success bg-success-soft ring-1 ring-success',
  answer: 'border-success bg-success-soft ring-1 ring-success',
  wrong: 'border-error bg-error-soft ring-1 ring-error',
  other: 'border-line bg-white text-ink-soft',
};

/**
 * One full-width card per answer (7.49). Each card is a real radio button with
 * its label around it, so the whole card is the touch target and the arrow keys
 * work as usual. After Check, ✓ or ✗ and a few words show the result.
 */
export default function OptionCards({ name, options, value, onChange, disabled = false, labelledBy, result = null }: {
  name: string;
  options: string[];
  value: string;
  onChange: (option: string) => void;
  disabled?: boolean;
  /** Id of the question, when the cards are not inside a fieldset. */
  labelledBy?: string;
  /** The server's mark, or null before Check. */
  result?: { correct: boolean; correctAnswer?: string | null } | null;
}) {
  const baseId = useId();
  return (
    <div role={labelledBy ? 'radiogroup' : undefined} aria-labelledby={labelledBy} className="space-y-2">
      {options.map((option, index) => {
        const state = optionState({
          option, selected: value, checked: Boolean(result), correct: result?.correct, correctAnswer: result?.correctAnswer,
        });
        const stateText = (OPTION_STATE_TEXT as Record<string, string>)[state];
        const noteId = `${baseId}-${index}`;
        const right = state === 'correct' || state === 'answer';
        return (
          <div key={option} data-option-state={state}>
            <label className={`flex min-h-12 items-center gap-3 rounded-control border px-4 py-3 text-body focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${disabled ? '' : 'cursor-pointer'} ${CARD_CLASS[state]}`}>
              <input
                type="radio"
                name={name}
                value={option}
                checked={value === option}
                disabled={disabled}
                aria-describedby={stateText ? noteId : undefined}
                onChange={() => onChange(option)}
                className={right || state === 'wrong' ? 'sr-only' : 'h-5 w-5 shrink-0 accent-primary'}
              />
              {right && <Check aria-hidden="true" className="h-5 w-5 shrink-0 text-success" strokeWidth={3} />}
              {state === 'wrong' && <X aria-hidden="true" className="h-5 w-5 shrink-0 text-error" strokeWidth={3} />}
              {/* The label drops under a long answer instead of squeezing it. */}
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                <span className="min-w-0 flex-auto">{option}</span>
                {stateText && <span aria-hidden="true" className={`shrink-0 text-small font-semibold ${right ? 'text-success' : 'text-error'}`}>{state === 'answer' ? 'Correct answer' : 'Your answer'}</span>}
              </span>
            </label>
            {stateText && <span id={noteId} className="sr-only">{stateText}</span>}
          </div>
        );
      })}
    </div>
  );
}
