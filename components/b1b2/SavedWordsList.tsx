'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import type { SavedWord } from '@/lib/curriculum/saved-words.mjs';

/** The learner's saved words in My work (task 49 · 6.5). Only they can see them. */
export default function SavedWordsList({ words }: { words: (SavedWord & { week: number; skill: 'reading' | 'listening' })[] }) {
  const router = useRouter();
  const [gone, setGone] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  async function remove(id: string) {
    setBusyId(id);
    setFailedId(null);
    try {
      const response = await fetch('/api/week/saved-words', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
        body: JSON.stringify({ action: 'remove', id }),
      });
      const result = await response.json().catch(() => null) as { supported?: boolean } | null;
      if (!response.ok || !result?.supported) throw new Error(String(response.status));
      setGone((list) => [...list, id]);
      router.refresh();
    } catch {
      setFailedId(id);
    } finally {
      setBusyId(null);
    }
  }

  const shown = words.filter((word) => !gone.includes(word.id));
  return (
    <section className="space-y-4" data-testid="portfolio-saved-words">
      <div>
        <h2 className="font-serif text-xl font-bold text-stone-900">Saved words ({shown.length})</h2>
        <p className="mt-1 text-sm text-stone-600">Words you saved from the reading and listening texts. You practise them in Review. Only you can see these.</p>
      </div>
      {shown.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-sm text-stone-500">No saved words yet. Tap a word in a reading text or a transcript to save it.</div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map((word) => (
            <li key={word.id} className="space-y-2 rounded-2xl border border-stone-200 bg-white p-5">
              <p className="text-xs font-semibold text-indigo-700">Week {word.week} · {word.skill === 'reading' ? 'Reading' : 'Listening'}{word.status === 'waiting' && ' · Goes into Review next week'}</p>
              <h3 className="break-words font-semibold text-stone-900">{word.term}</h3>
              <p className="text-sm italic text-stone-700">“{word.sentence}”</p>
              {word.meaning ? <p className="text-sm text-stone-800">{word.meaning}{word.es && <span lang="es" className="block text-stone-600">{word.es}</span>}</p>
                : <p className="text-sm text-stone-600">No meaning yet. Open the text and tap the word to see it.</p>}
              {word.ai && <p className="inline-block rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">Made with AI</p>}
              <div>
                <button type="button" disabled={busyId !== null} onClick={() => void remove(word.id)} aria-label={`Remove ${word.term}`} className="min-h-11 text-sm font-semibold text-indigo-700 underline disabled:opacity-50">Remove</button>
                {failedId === word.id && <p role="alert" className="text-sm text-rose-700">{LEARNER_MESSAGES.saveFailed}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
