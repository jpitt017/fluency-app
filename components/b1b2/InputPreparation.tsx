'use client';

import { useId } from 'react';
import type { InputPreparation } from '@/lib/curriculum/learner-week';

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

/** Deliberately local only: no marking, submission, or progress side effects. */
export function PersonalResponse({ skill, prompt, notice }: { skill: 'read' | 'listen'; prompt: string; notice?: string }) {
  const id = useId();
  return <section className="space-y-3 rounded-xl bg-indigo-50 p-4" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`} className="text-lg font-semibold">After you {skill}</h3>
    <p>Optional — say your answer aloud or type it below. It isn&apos;t marked or saved.</p>
    <label htmlFor={id} className="block font-medium">{prompt}</label>
    <textarea id={id} rows={3} maxLength={2000} className="w-full rounded-xl border border-stone-300 bg-white p-3" />
    {notice && <p><strong>Notice for your task: </strong>{notice}</p>}
  </section>;
}
