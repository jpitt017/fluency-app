'use client';

import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { useEffect, useRef, useState } from 'react';
import { parseGapText, gapsCoverItems } from '@/lib/curriculum/vocabulary-gap-text.mjs';
import { SavedTick } from './PracticeFeedback';
import { CorrectSentence, ExampleWithWord } from './FeedbackBits';
import { LEARNER_MESSAGES, verdictPanelClass, verdictSentence } from '@/lib/curriculum/learner-messages.mjs';
import { withoutRepeats } from '@/lib/curriculum/feedback-lines.mjs';
import { VerdictLabel } from './LearnerFeedback';
import { usePageReady } from './ReadyBox';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';

type GapItem = { id: string; gap: number };
type Mark = {
  correct: boolean;
  feedback: string;
  nearly?: boolean;
  verdict?: 'correct' | 'nearly' | 'wrong' | 'retry';
  retry?: boolean;
  tries?: number;
  withHelp?: boolean;
  answer?: string;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  reason?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  word?: string | null;
  collocation?: string | null;
  hint?: string | null;
  addedToReview?: boolean;
};
type Saved = {
  answer: string;
  correct: boolean;
  reason: string | null;
  tries?: number;
  /** Typed recall only: the first wrong try is still waiting for a retry. */
  retry?: boolean;
  withHelp?: boolean;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  word?: string | null;
  collocation?: string | null;
  hint?: string | null;
};

const CHECK_ERROR = LEARNER_MESSAGES.saveFailed;

/**
 * Step 3: the gaps live inside the text.
 *
 * Each gap is a button in the paragraph. It opens the word box next to the gap
 * on a wide screen, or as a small fixed panel at the bottom of a phone. A word
 * already used in another gap is greyed out and cannot be picked again;
 * "Remove word" frees it. One Check marks every gap through the same server
 * route the single-question steps use, and the reasons are listed under the text.
 *
 * Keyboard and screen reader: the gap buttons sit in reading order inside the
 * paragraph; opening one moves focus into the box, Escape closes it and returns
 * focus to the gap; each marked gap is described by its result via
 * aria-describedby, and one polite status line announces the score.
 */
export default function GapText({
  week,
  text,
  signedIn,
  saved,
  onAnswered,
  onChanged,
  onCheckingChange,
  finishing = false,
}: {
  week: number;
  text: { instruction: string; body: string; wordBox: string[]; items: GapItem[] };
  signedIn: boolean;
  /** The saved answers, so a reload shows the words already placed and marked. */
  saved?: Record<string, Saved>;
  onAnswered: (id: string, correct: boolean) => void;
  /** An edited answer needs checking again before finishing the practice. */
  onChanged: (id: string) => void;
  onCheckingChange?: (checking: boolean) => void;
  finishing?: boolean;
}) {
  const segments = parseGapText(text.body, text.items);
  const complete = gapsCoverItems(segments, text.items);

  const [choices, setChoices] = useState<Record<number, string>>(() => {
    const restored: Record<number, string> = {};
    for (const item of text.items) {
      const answer = saved?.[item.id]?.answer;
      if (answer) restored[item.gap] = answer;
    }
    return restored;
  });
  const [marks, setMarks] = useState<Record<number, Mark>>(() => {
    const restored: Record<number, Mark> = {};
    for (const item of text.items) {
      const entry = saved?.[item.id];
      if (!entry?.answer) continue;
      if (entry.retry) {
        restored[item.gap] = {
          correct: false,
          verdict: 'retry',
          retry: true,
          feedback: verdictSentence('wrong', { retry: true }),
          tries: entry.tries ?? 1,
          answer: entry.answer,
          hint: entry.hint,
        };
      } else if (entry.correct) {
        restored[item.gap] = {
          correct: true,
          verdict: 'correct',
          feedback: entry.reason ?? 'That is right.',
          reason: entry.reason,
          tries: entry.tries ?? 1,
          withHelp: entry.withHelp,
          answer: entry.answer,
          meaning: entry.meaning,
          example: entry.example,
          word: entry.word,
          collocation: entry.collocation,
        };
      } else {
        restored[item.gap] = {
          correct: false,
          verdict: 'wrong',
          feedback: entry.reason ?? verdictSentence('wrong'),
          reason: entry.reason,
          tries: entry.tries ?? 1,
          answer: entry.answer,
          correctAnswer: entry.correctAnswer,
          correctSentence: entry.correctSentence,
          whyNot: entry.whyNot,
          meaning: entry.meaning,
          example: entry.example,
          word: entry.word,
          collocation: entry.collocation,
        };
      }
    }
    return restored;
  });
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [openGap, setOpenGap] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedTick, setSavedTick] = useState(false);
  const ready = usePageReady();
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(
    marks,
    Object.keys(marks).length > 0,
  );

  const gapButtons = useRef(new Map<number, HTMLButtonElement | null>());
  const boxRef = useRef<HTMLSpanElement | null>(null);

  // Opening the box moves focus to the chosen word, or the first free one.
  useEffect(() => {
    if (openGap === null) return;
    const box = boxRef.current;
    if (!box) return;
    const target =
      box.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
      box.querySelector<HTMLButtonElement>('button[data-word]:not(:disabled)');
    target?.focus();
  }, [openGap]);

  // A click outside the box and its gap closes it, without stealing focus.
  useEffect(() => {
    if (openGap === null) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (boxRef.current?.contains(target)) return;
      if (gapButtons.current.get(openGap as number)?.contains(target)) return;
      setOpenGap(null);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [openGap]);

  if (!complete) return null; // the caller keeps the plain version for a mismatched bank

  // A gap keeps at most two checks (typed items): once its mark is final,
  // the word stays locked. A first-check retry mark stays editable.
  const finalMark = (gap: number) => {
    const mark = marks[gap];
    return mark && !mark.retry ? mark : undefined;
  };
  const usedInGap = (word: string, except: number) => {
    for (const item of text.items) {
      if (item.gap !== except && choices[item.gap] === word) return item.gap;
    }
    return null;
  };
  const allFilled = text.items.every((item) => Boolean(choices[item.gap]));

  function closeBox(refocus: boolean, gap: number | null = openGap) {
    setOpenGap(null);
    if (refocus && gap !== null) gapButtons.current.get(gap)?.focus();
  }

  function clearMark(gap: number) {
    const item = text.items.find((entry) => entry.gap === gap);
    if (item) onChanged(item.id);
    setMarks((prev) => {
      const next = { ...prev };
      delete next[gap];
      return next;
    });
    setErrors((prev) => {
      const next = { ...prev };
      delete next[gap];
      return next;
    });
    setSavedTick(false);
  }

  function choose(word: string) {
    if (openGap === null) return;
    const gap = openGap;
    if (finalMark(gap)) return;
    if (choices[gap] !== word) {
      setChoices((prev) => ({ ...prev, [gap]: word }));
      clearMark(gap);
    }
    closeBox(true, gap);
  }

  function removeWord() {
    if (openGap === null) return;
    const gap = openGap;
    if (finalMark(gap)) return;
    setChoices((prev) => {
      const next = { ...prev };
      delete next[gap];
      return next;
    });
    clearMark(gap);
    closeBox(true, gap);
  }

  async function checkAll() {
    // Freeze the choices until the server has marked them. Otherwise a result
    // for the old choice could appear beside a word selected during the request.
    setOpenGap(null);
    setBusy(true);
    onCheckingChange?.(true);
    try {
      await checkSelectedGaps();
    } finally {
      setBusy(false);
      onCheckingChange?.(false);
    }
  }

  async function checkSelectedGaps() {
    setSavedTick(false);
    setErrors({});
    const pending = text.items.filter((item) => {
      const mark = marks[item.gap];
      return !mark || Boolean(mark.retry);
    });
    // One request per unfinished gap through the same marking route as every
    // other step: the answer bank stays on the server and each attempt is saved.
    const results = await Promise.all(
      pending.map(async (item) => {
        try {
          const response = await fetch('/api/week/vocabulary/mark', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ week, id: item.id, answer: choices[item.gap] }),
          });
          const data = (await response.json().catch(() => null)) as
            | (Mark & { error?: string })
            | null;
          if (!response.ok || !data) {
            console.error('[vocabulary] gap check failed:', item.id, data?.error ?? response.status);
            return { item, error: data?.error || CHECK_ERROR };
          }
          return { item, data };
        } catch (err) {
          console.error('[vocabulary] gap check failed:', item.id, err);
          return { item, error: CHECK_ERROR };
        }
      }),
    );
    const nextMarks: Record<number, Mark> = { ...marks };
    const nextErrors: Record<number, string> = {};
    let failures = 0;
    for (const result of results) {
      if (result.data) {
        const data = result.data;
        nextMarks[result.item.gap] = {
          ...data,
          feedback: data.feedback ?? data.reason ?? (data.correct ? 'That is right.' : verdictSentence('wrong')),
        };
        if (!data.retry) onAnswered(result.item.id, data.correct);
      } else {
        failures += 1;
        nextErrors[result.item.gap] = result.error as string;
      }
    }
    requestFeedbackScroll();
    setMarks(nextMarks);
    setErrors(nextErrors);
    setSavedTick(failures === 0);
  }

  // The summary reflects the final state, whether it was just checked or
  // restored from the server after a reload.
  const allResolved = text.items.every((item) => {
    const mark = marks[item.gap];
    return mark && !mark.retry;
  });
  const rightCount = text.items.filter((item) => marks[item.gap]?.correct).length;
  const boxId = 'gap-word-box';

  return (
    <div ref={feedbackRef} className="space-y-3" data-testid="gap-text">
      <p className="text-body leading-[3.25rem]" data-testid="gap-text-body">
        {segments.map((segment, index) => {
          if (segment.type === 'text') return <span key={index}>{segment.text}</span>;
          const gap = segment.gap;
          const chosen = choices[gap];
          const mark = marks[gap];
          const error = errors[gap];
          const resultId = `gap-result-${gap}`;
          const open = openGap === gap;
          return (
            <span key={index}>
              <span className="relative inline-block align-baseline">
                <button
                  type="button"
                  ref={(element) => {
                    gapButtons.current.set(gap, element);
                  }}
                  data-testid={`gap-button-${gap}`}
                  disabled={busy || Boolean(finalMark(gap))}
                  aria-expanded={open}
                  aria-controls={open ? boxId : undefined}
                  aria-describedby={mark || error ? resultId : undefined}
                  aria-label={
                    finalMark(gap)
                      ? `Gap ${gap}${chosen ? `: ${chosen}.` : ''} Checked`
                      : `Gap ${gap}${chosen ? `: ${chosen}. Change word` : ': choose a word'}`
                  }
                  onClick={() => (open ? closeBox(true, gap) : setOpenGap(gap))}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && open) closeBox(true, gap);
                  }}
                  className={`mx-0.5 inline-flex min-h-11 items-center rounded-control border px-2 text-left text-small leading-snug font-semibold ${
                    mark
                      ? mark.correct
                        ? 'border-success bg-success-soft text-success'
                        : mark.verdict === 'nearly'
                          ? 'border-warning bg-warning-soft text-warning'
                          : 'border-error bg-error-soft text-error'
                      : chosen
                        ? 'border-primary bg-primary-soft text-primary'
                        : 'border-line-strong bg-white text-ink-soft'
                  }`}
                >
                  {chosen ?? `(${gap}) choose word`}{mark && <span aria-hidden="true"> {mark.correct ? '✓' : '✗'}</span>}
                </button>
                {open && !finalMark(gap) && (
                  <span
                    ref={boxRef}
                    id={boxId}
                    role="dialog"
                    aria-label={`Word box for gap ${gap}`}
                    data-testid="gap-word-box"
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.stopPropagation();
                        closeBox(true, gap);
                      }
                    }}
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpenGap(null);
                    }}
                    className="fixed inset-x-3 bottom-3 z-50 block max-h-[45vh] overflow-y-auto rounded-xl border border-stone-300 bg-white p-3 text-left shadow-lg sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:z-20 sm:mt-1 sm:max-h-72 sm:w-72"
                  >
                    <span className="mb-2 block text-sm font-semibold text-stone-600">
                      Choose a word for gap {gap}
                    </span>
                    <span className="block space-y-1">
                      {text.wordBox.map((word) => {
                        const usedIn = usedInGap(word, gap);
                        const selected = chosen === word;
                        return (
                          <button
                            key={word}
                            type="button"
                            data-testid="gap-word-option"
                            data-word={word}
                            disabled={usedIn !== null}
                            aria-pressed={selected}
                            onClick={() => choose(word)}
                            className={`block min-h-11 w-full rounded-lg border px-3 py-2 text-left text-sm font-medium ${
                              usedIn !== null
                                ? 'cursor-not-allowed border-stone-200 bg-stone-50 text-stone-600'
                                : selected
                                  ? 'border-indigo-400 bg-indigo-50 text-indigo-900'
                                  : 'border-stone-200 bg-white text-stone-800 hover:bg-stone-100'
                            }`}
                          >
                            {word}
                            {usedIn !== null && (
                              <span className="text-sm font-normal"> · used in gap {usedIn}</span>
                            )}
                          </button>
                        );
                      })}
                    </span>
                    {chosen && (
                      <button
                        type="button"
                        data-testid="gap-remove-word"
                        onClick={removeWord}
                        className="mt-2 min-h-11 px-2 text-sm font-semibold text-indigo-700 underline"
                      >
                        Remove word
                      </button>
                    )}
                  </span>
                )}
              </span>
            </span>
          );
        })}
      </p>
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          data-testid="gap-check"
          disabled={!ready || !signedIn || busy || finishing || !allFilled}
          onClick={checkAll}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        <SavedTick saved={savedTick} saving={busy} />
        {signedIn && !allFilled && (
          <span className="text-small text-ink-soft">Choose a word for every gap to check.</span>
        )}
      </div>
      {/* Results sit under the text, so the text stays easy to read. */}
      {text.items.some((item) => marks[item.gap] || errors[item.gap]) && (
        <ul className="space-y-2" aria-label="Your answers">
          {text.items.map(({ gap }) => {
            const chosen = choices[gap];
            const mark = marks[gap];
            const error = errors[gap];
            if (!mark && !error) return null;
            const resultId = `gap-result-${gap}`;
            const notes = withoutRepeats([mark?.correctSentence ?? mark?.correctAnswer], {
              reason: mark?.reason ?? mark?.feedback, whyNot: mark?.whyNot, example: mark?.example, pattern: mark?.pattern,
            });
            return (
                <li
                  key={gap}
                  id={resultId}
                  data-testid={`gap-result-${gap}`}
                  className={`block text-small ${error ? 'text-error' : verdictPanelClass(mark?.correct ? 'correct' : mark?.verdict === 'nearly' ? 'nearly' : 'wrong')}`}
                >
                  <span className="mb-1 block font-semibold text-ink">Gap {gap}{chosen && `: ${chosen}`}</span>
                  {error ?? (mark?.retry ? (
                    <span>
                      <VerdictLabel verdict="wrong" retry />
                      {mark.hint && <span className="block">{mark.hint}</span>}
                    </span>
                  ) : mark?.correct ? (
                    <span>
                      <VerdictLabel verdict="correct" withHelp={mark.withHelp} />{' '}
                      {notes.reason}
                      {notes.example && (
                        <span className="block">
                          Example: {mark?.word
                            ? <ExampleWithWord example={notes.example} word={mark.word} />
                            : notes.example}
                        </span>
                      )}
                      {notes.pattern && <span className="block">Pattern: ({notes.pattern})</span>}
                    </span>
                  ) : (
                    <span className="block space-y-1">
                      <VerdictLabel verdict={mark?.verdict === 'nearly' ? 'nearly' : 'wrong'} />
                      {mark?.correctAnswer && (
                        <span className="block">
                          <span className="font-semibold">Correct: </span>
                          {mark.correctSentence
                            ? <CorrectSentence sentence={mark.correctSentence} word={mark.correctAnswer} answer={choices[gap] ?? ''} />
                            : mark.correctAnswer}
                        </span>
                      )}
                      {notes.reason && <span className="block">{notes.reason}</span>}
                      {notes.whyNot && <span className="block">{notes.whyNot}</span>}
                      {notes.example && (
                        <span className="block">
                          Example: {mark?.word
                            ? <ExampleWithWord example={notes.example} word={mark.word} />
                            : notes.example}
                        </span>
                      )}
                      {notes.pattern && <span className="block">Pattern: ({notes.pattern})</span>}
                    </span>
                  ))}
                </li>
            );
          })}
        </ul>
      )}
      {allResolved && (
        <p role="status" data-testid="gap-summary" className="text-body font-semibold">
          You got {rightCount} of {text.items.length} right.
        </p>
      )}
    </div>
  );
}
