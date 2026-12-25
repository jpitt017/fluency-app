'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import ReadyBox from './ReadyBox';
import type { InputPreparation } from '@/lib/curriculum/learner-week';

type ReflectionSaveState = 'idle' | 'saving' | 'saved' | 'failed' | 'unsupported';

type ReflectionSaveResponse = {
  saved?: boolean;
  supported?: boolean;
};

function persistedReflectionValue(value: string): string {
  return value.trim() ? value : '';
}

export function WordsToKnow({ words }: { words: InputPreparation['wordsToKnow'] }) {
  return <section className="space-y-2" aria-label="Words to know">
    <h3 className="font-semibold">Words to know</h3>
    <ul className="grid gap-3 sm:grid-cols-2">
      {words.map((word) => <li key={word.word} className="rounded-xl border border-stone-200 p-4">
        <p className="font-semibold text-indigo-800">{word.word}</p>
        <p className="mt-1 text-sm text-stone-800">{word.meaning}</p>
        <p lang="es" className="text-sm text-stone-600">{word.es}</p>
      </li>)}
    </ul>
  </section>;
}

/** Optional, unmarked response; signed-in learners can restore it on any device. */
export function PersonalResponse({
  week,
  skill,
  prompt,
  notice,
  signedIn,
  supported,
  initialResponse = '',
}: {
  week: number;
  skill: 'read' | 'listen';
  prompt: string;
  notice?: string;
  signedIn: boolean;
  /** False while additive migration 0107 is not available to this app. */
  supported: boolean;
  initialResponse?: string;
}) {
  const id = useId();
  const dbSkill = skill === 'read' ? 'reading' : 'listening';
  const [response, setResponse] = useState(initialResponse);
  const [saveState, setSaveState] = useState<ReflectionSaveState>(
    !signedIn ? 'idle' : !supported ? 'unsupported' : initialResponse.trim() ? 'saved' : 'idle',
  );
  const [retry, setRetry] = useState(0);
  const latestResponse = useRef(initialResponse);
  const lastSavedResponse = useRef(initialResponse);
  const pendingValues = useRef(new Set<string>());
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enqueueSaveRef = useRef<(value: string) => void>(() => undefined);

  const enqueueSave = useCallback((value: string) => {
    const persistedValue = persistedReflectionValue(value);
    if (!signedIn || !supported || persistedValue === lastSavedResponse.current || pendingValues.current.has(persistedValue)) return;
    pendingValues.current.add(persistedValue);
    setSaveState('saving');
    saveQueue.current = saveQueue.current.catch(() => undefined).then(async () => {
      try {
        const result = await fetch('/api/week/input/reflection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ week, skill: dbSkill, response: persistedValue }),
        });
        const data = await result.json().catch(() => null) as ReflectionSaveResponse | null;
        if (!result.ok) throw new Error('Reflection save failed');
        if (data?.supported === false) {
          if (persistedReflectionValue(latestResponse.current) === persistedValue) setSaveState('unsupported');
          return;
        }
        if (data?.saved !== true) throw new Error('Reflection save was not confirmed');
        lastSavedResponse.current = persistedValue;
        if (persistedReflectionValue(latestResponse.current) === persistedValue) setSaveState('saved');
      } catch {
        if (persistedReflectionValue(latestResponse.current) === persistedValue) setSaveState('failed');
      } finally {
        pendingValues.current.delete(persistedValue);
        // If an older queued request landed after the learner typed again,
        // enqueue the latest text once more so the account ends in UI order.
        const latest = latestResponse.current;
        const latestPersisted = persistedReflectionValue(latest);
        if (latestPersisted !== persistedValue
            && latestPersisted !== lastSavedResponse.current
            && !pendingValues.current.has(latestPersisted)) {
          enqueueSaveRef.current(latest);
        }
      }
    });
  }, [dbSkill, signedIn, supported, week]);

  useEffect(() => {
    enqueueSaveRef.current = enqueueSave;
  }, [enqueueSave]);

  useEffect(() => {
    if (persistedReflectionValue(response) === lastSavedResponse.current) return;
    if (!signedIn || !supported) return;
    const timer = setTimeout(() => {
      if (timerRef.current === timer) timerRef.current = null;
      enqueueSave(response);
    }, 650);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = null;
    };
  }, [enqueueSave, response, retry, signedIn, supported, week]);

  const saveNow = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    enqueueSave(response);
  }, [enqueueSave, response]);

  const statusText = !signedIn
    ? 'Sign in to save this reflection across devices.'
    : (!supported || saveState === 'unsupported')
      ? 'This reflection is not saved yet. Cross-device saving will be available when the database update is active.'
      : saveState === 'saving'
        ? 'Saving to your account…'
        : saveState === 'saved'
          ? response.trim() ? 'Saved to your account.' : 'Removed from your saved work.'
: saveState === 'failed'
          ? LEARNER_MESSAGES.saveFailed
            : 'Optional and unmarked. Write here to save this reflection to your account.';

  return <section className="space-y-3 rounded-xl bg-indigo-50 p-4" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`} className="text-lg font-semibold">After you {skill}</h3>
    <p>Optional — say your answer aloud or type it below. It isn&apos;t marked.</p>
    <label htmlFor={id} className="block font-medium">{prompt}</label>
    <ReadyBox value={response} className="min-h-24 w-full rounded-xl border border-stone-300 bg-white p-3">
      <textarea
        id={id}
        rows={3}
        maxLength={2000}
        value={response}
        onChange={(event) => {
          const value = event.target.value;
          latestResponse.current = value;
          setResponse(value);
          if (signedIn && supported) {
            const persistedValue = persistedReflectionValue(value);
            setSaveState(persistedValue === lastSavedResponse.current
              ? pendingValues.current.size > 0 ? 'saving' : persistedValue ? 'saved' : 'idle'
              : 'saving');
          }
        }}
        onBlur={saveNow}
        aria-describedby={`${id}-status`}
        className="w-full rounded-xl border border-stone-300 bg-white p-3"
      />
    </ReadyBox>
    <div className="flex flex-wrap items-center gap-3">
      <p id={`${id}-status`} role="status" aria-live="polite" className="text-sm text-stone-700">
        {statusText}
      </p>
      {saveState === 'failed' && <button type="button" onClick={() => setRetry((value) => value + 1)}
        className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800">
        Retry save
      </button>}
      {saveState === 'unsupported' && signedIn && <button type="button" onClick={() => window.location.reload()}
        className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800">
        Check again
      </button>}
    </div>
    {notice && <p><strong>Notice for your task: </strong>{notice}</p>}
  </section>;
}
