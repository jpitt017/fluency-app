'use client';

import { useEffect, useRef, useState } from 'react';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import type { FixSavedAnswer } from '@/lib/curriculum/week-practice-progress';
import { FormBox } from './FeedbackBits';
import { verdictSentence } from '@/lib/curriculum/learner-messages.mjs';
import { useFeedbackScroll } from './useFeedbackScroll';

export type FixMistakeItem = {
  id: string;
  kind: 'choice' | 'text' | 'multi-gap' | 'type-word' | 'gap-text';
  stepTitle: string;
  prompt: string;
  options?: string[];
  blanks?: number;
  hint?: string;
  sentence?: string;
  meaning?: string;
};

type FixResult = FixSavedAnswer & {
  spelling?: boolean;
};

/**
 * Sequential "Fix your mistakes" panel inside the Finish step.
 * Each mistake starts with a blank input/selection (not the old wrong answer),
 * checks deterministically against `/api/week/practice/fix` (zero AI), and
 * updates `fixAnswers` so the task ✓ only lights up once every mistake has
 * been through this flow.
 */
export default function FixMistakesPanel({
  week,
  skill,
  items,
  fixAnswers,
  signedIn,
  onFixed,
  onClose,
}: {
  week: number;
  skill: 'grammar' | 'vocabulary';
  items: FixMistakeItem[];
  fixAnswers: Record<string, FixSavedAnswer>;
  signedIn: boolean;
  onFixed: (id: string, result: FixSavedAnswer) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() => {
    const firstUnfixed = items.findIndex((item) => !fixAnswers[item.id]);
    return firstUnfixed >= 0 ? firstUnfixed : 0;
  });
  const [drafts, setDrafts] = useState<Record<string, string | string[]>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const feedbackRef = useRef<HTMLDivElement>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();

  const currentItem = items.length > 0 ? items[Math.min(index, items.length - 1)] : null;

  // After a fix check, scroll the feedback into view so a phone learner sees
  // it without scrolling. Do not jump when it is already visible.
  useEffect(() => {
    if (currentItem) {
      const savedFix = fixAnswers[currentItem.id] as FixResult | undefined;
      if (savedFix) scrollFeedbackIntoView(feedbackRef);
    }
  }, [currentItem, fixAnswers, scrollFeedbackIntoView]);

  if (!items.length || !currentItem) return null;

  const current = currentItem;
  const savedFix = fixAnswers[current.id] as FixResult | undefined;
  const blankCount = current.kind === 'multi-gap' ? Math.max(2, current.blanks ?? 2) : 1;
  const rawDraft = drafts[current.id];
  const singleValue = typeof rawDraft === 'string' ? rawDraft : '';
  const multiValues = Array.isArray(rawDraft)
    ? rawDraft
    : Array.from({ length: blankCount }, () => '');

  const canCheck = current.kind === 'multi-gap'
    ? multiValues.every((part) => part.trim().length > 0)
    : singleValue.trim().length > 0;

  async function submitCheck() {
    if (!signedIn || busy || !canCheck) return;
    setError('');
    setBusy(true);
    try {
      const answerPayload = current.kind === 'multi-gap' ? multiValues : singleValue;
      const response = await fetch('/api/week/practice/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          week,
          skill,
          id: current.id,
          answer: answerPayload,
        }),
      });
      const data = (await response.json().catch(() => null)) as (FixResult & { error?: string }) | null;
      if (!response.ok || !data || typeof data.correct !== 'boolean') {
        setError(data?.error ?? 'Could not check your answer. Please try again.');
        return;
      }
      onFixed(current.id, data);
    } catch {
      setError('Could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function goTo(nextIndex: number) {
    setError('');
    setIndex(Math.max(0, Math.min(items.length - 1, nextIndex)));
  }

  const fixedCount = items.filter((item) => Boolean(fixAnswers[item.id])).length;

  return (
    <section
      aria-label="Fix your mistakes"
      data-testid="fix-mistakes-panel"
      className="space-y-4 rounded-xl border border-indigo-200 bg-white p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-base font-semibold text-stone-900">
            Mistake {index + 1} of {items.length}
          </h4>
          <p className="text-sm text-stone-600">
            {current.stepTitle} · {fixedCount} of {items.length} checked
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-11 rounded-lg border border-stone-300 px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50"
        >
          Close
        </button>
      </div>

      <div className="space-y-3 rounded-lg bg-stone-50 p-4">
        <p className="font-medium text-stone-900">{current.prompt}</p>
        {current.sentence && (
          <p className="rounded-lg bg-white p-3 text-sm text-stone-800">{current.sentence}</p>
        )}
        {current.meaning && (
          <p className="text-sm text-stone-600">({current.meaning})</p>
        )}
        {current.hint && (
          <p className="text-sm text-stone-600">Letters: {current.hint}</p>
        )}

        {current.kind === 'choice' && current.options && (
          <div className="space-y-2">
            {current.options.map((option) => (
              <label
                key={option}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm"
              >
                <input
                  type="radio"
                  name={`fix-${current.id}`}
                  value={option}
                  checked={singleValue === option}
                  disabled={busy}
                  onChange={() => setDrafts((prev) => ({ ...prev, [current.id]: option }))}
                />
                <span>{option}</span>
              </label>
            ))}
          </div>
        )}

        {current.kind === 'gap-text' && current.options && (
          <div className="space-y-2">
            <label htmlFor={`fix-select-${current.id}`} className="block text-sm font-medium text-stone-700">
              Choose the missing word
            </label>
            <select
              id={`fix-select-${current.id}`}
              value={singleValue}
              disabled={busy}
              onChange={(event) => setDrafts((prev) => ({ ...prev, [current.id]: event.target.value }))}
              className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Choose a word…</option>
              {current.options.map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </div>
        )}

        {(current.kind === 'text' || current.kind === 'type-word') && (
          <div>
            <label htmlFor={`fix-input-${current.id}`} className="block text-sm font-medium text-stone-700">
              Your answer
            </label>
            <input
              id={`fix-input-${current.id}`}
              type="text"
              value={singleValue}
              disabled={busy}
              onChange={(event) => setDrafts((prev) => ({ ...prev, [current.id]: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && canCheck && !busy) {
                  event.preventDefault();
                  submitCheck();
                }
              }}
              className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              placeholder="Type your answer"
            />
          </div>
        )}

        {current.kind === 'multi-gap' && (
          <div className="space-y-2">
            {multiValues.map((val, gapIndex) => (
              <div key={gapIndex}>
                <label htmlFor={`fix-gap-${current.id}-${gapIndex}`} className="block text-sm font-medium text-stone-700">
                  Gap {gapIndex + 1}
                </label>
                <input
                  id={`fix-gap-${current.id}-${gapIndex}`}
                  type="text"
                  value={val}
                  disabled={busy}
                  onChange={(event) => {
                    const next = [...multiValues];
                    next[gapIndex] = event.target.value;
                    setDrafts((prev) => ({ ...prev, [current.id]: next }));
                  }}
                  className="mt-1 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                  placeholder={`Gap ${gapIndex + 1}`}
                />
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            disabled={!signedIn || busy || !canCheck}
            onClick={submitCheck}
            className={ACTION_BUTTON_CLASS}
          >
            {busy ? 'Checking…' : 'Check'}
          </button>
        </div>

        {error && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        {savedFix && (
          <div
            ref={feedbackRef}
            aria-live="polite"
            data-testid="fix-mistake-feedback"
            className={`space-y-1 rounded-lg border p-3 text-sm ${
              savedFix.correct ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-rose-300 bg-rose-50 text-rose-900'
            }`}
          >
            {savedFix.correct ? (
              <>
                <p className="font-semibold">{savedFix.message ?? verdictSentence('correct')}</p>
                {savedFix.correctSentence && <p>{savedFix.correctSentence}</p>}
                {savedFix.reason && <p>{savedFix.reason}</p>}
              </>
            ) : (
              <>
                <p className="font-semibold">{verdictSentence('wrong')}</p>
                {(savedFix.correctSentence || savedFix.correctAnswer) && (
                  <p>
                    <span className="font-semibold">Correct: </span>
                    {savedFix.correctSentence ?? savedFix.correctAnswer}
                  </p>
                )}
                {savedFix.whyNot && <p>{savedFix.whyNot}</p>}
                {savedFix.reason && <p>{savedFix.reason}</p>}
                {savedFix.example && savedFix.example !== savedFix.correctSentence && (
                  <p>Example: {savedFix.example}</p>
                )}
                {savedFix.pattern && <p>Pattern: ({savedFix.pattern})</p>}
                {savedFix.formBox && <FormBox formBox={savedFix.formBox} />}
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => goTo(index - 1)}
          className="min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-700 disabled:opacity-40"
        >
          Previous mistake
        </button>
        {index < items.length - 1 ? (
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            className={savedFix ? ACTION_BUTTON_CLASS : SECONDARY_ACTION_BUTTON_CLASS}
          >
            Next mistake
          </button>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className={savedFix ? ACTION_BUTTON_CLASS : SECONDARY_ACTION_BUTTON_CLASS}
          >
            Done
          </button>
        )}
      </div>
    </section>
  );
}
