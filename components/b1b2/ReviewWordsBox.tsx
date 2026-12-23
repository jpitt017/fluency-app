'use client';

import { useCallback, useEffect, useState } from 'react';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { waitingWordsLine, type WordsBoxItem } from '@/lib/curriculum/extra-words.mjs';

type Loaded = { supported: boolean; items: WordsBoxItem[] };

/**
 * "These words go into Review" (task 49 · 5.1). It sits under the score in the
 * last step. The words are in Review as soon as the box appears; unticking one
 * saves straight away and never moves the learner on.
 */
export default function ReviewWordsBox({ week, skill }: { week: number; skill: 'reading' | 'listening' }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const send = useCallback(async (choice?: { id: string; kept: boolean }): Promise<Loaded | null> => {
    try {
      const response = await fetch('/api/week/words', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
        body: JSON.stringify({ week, skill, ...choice }),
      });
      if (!response.ok) return null;
      return (await response.json()) as Loaded;
    } catch {
      return null;
    }
  }, [week, skill]);

  const load = useCallback(async () => {
    const result = await send();
    setFailed(!result);
    if (result) setLoaded(result);
  }, [send]);

  useEffect(() => {
    let active = true;
    void send().then((result) => {
      if (!active) return;
      setFailed(!result);
      if (result) setLoaded(result);
    });
    return () => { active = false; };
  }, [send]);

  async function choose(item: WordsBoxItem, kept: boolean) {
    if (!item.id || savingId) return;
    setSavingId(item.id);
    setMessage('');
    const result = await send({ id: item.id, kept });
    if (result) setLoaded(result);
    setMessage(result ? LEARNER_MESSAGES.saved : LEARNER_MESSAGES.saveFailed);
    setSavingId(null);
  }

  if (loaded && (!loaded.supported || loaded.items.length === 0)) return null;
  const waiting = loaded?.items.filter((item) => item.status === 'waiting').length ?? 0;

  return (
    <section aria-labelledby={`${skill}-review-words`} data-testid="review-words-box" className="space-y-3 rounded-card border border-line bg-white p-4 sm:p-6">
      <h3 id={`${skill}-review-words`} className="text-subheading font-semibold">These words go into Review</h3>
      {!loaded && !failed && <p className="text-body text-ink-soft">Loading your words…</p>}
      {!loaded && failed && (
        <div className="space-y-2">
          <p role="alert" className="text-small text-error">{LEARNER_MESSAGES.saveFailed}</p>
          <button type="button" onClick={() => void load()} className={SECONDARY_ACTION_BUTTON_CLASS}>{LEARNER_MESSAGES.tryAgain}</button>
        </div>
      )}
      {loaded && <>
        <p className="text-body">Untick a word if you don&apos;t want to practise it.</p>
        <ul className="divide-y divide-line">
          {loaded.items.map((item) => {
            const text = <span className="min-w-0">
              <span className="block text-body font-semibold">{item.word}</span>
              <span className="block text-small text-ink-soft">{item.meaning}</span>
              {item.status === 'waiting' && <span className="block text-small font-semibold text-primary">Next week</span>}
              {item.status === 'course' && <span className="block text-small font-semibold text-success">Already in Review</span>}
              {item.status === 'reported' && <span className="block text-small text-ink-soft">You reported this card</span>}
            </span>;
            return <li key={item.word}>
              {item.id && item.status !== 'reported' ? (
                <label className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
                  <input
                    type="checkbox"
                    checked={item.status !== 'unticked'}
                    aria-disabled={savingId !== null}
                    onChange={(event) => void choose(item, event.target.checked)}
                    className="mt-0.5 h-6 w-6 shrink-0 accent-primary"
                  />
                  {text}
                </label>
              ) : (
                <div className="flex min-h-11 items-start gap-3 py-3"><span aria-hidden="true" className="mt-0.5 w-6 shrink-0 text-center font-bold text-success">{item.status === 'course' ? '✓' : ''}</span>{text}</div>
              )}
            </li>;
          })}
        </ul>
        {waiting > 0 && <p data-testid="words-waiting" className="rounded-control bg-primary-soft px-3 py-2 text-body">{waitingWordsLine(waiting)}</p>}
        <p role="status" className={`min-h-6 text-small ${message === LEARNER_MESSAGES.saveFailed ? 'text-error' : 'text-ink-soft'}`}>{message}</p>
      </>}
    </section>
  );
}
