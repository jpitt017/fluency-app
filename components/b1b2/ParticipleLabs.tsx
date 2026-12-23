'use client';

import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { useState } from 'react';
import ParticipleSession from './ParticipleSession';
import { PARTICIPLE_GROUP_LABELS } from '@/lib/curriculum/past-participles.mjs';
import type { ParticipleItem } from '@/lib/curriculum/participle-practice.mjs';

const GROUPS: { key: string; label: string; hint: string }[] = [
  { key: 'ALL', label: 'All verbs', hint: 'Every pattern mixed' },
  { key: 'AAA', label: PARTICIPLE_GROUP_LABELS.AAA, hint: 'cut · put · let: the verb does not change' },
  { key: 'ABA', label: PARTICIPLE_GROUP_LABELS.ABA, hint: 'come · become · run: the participle looks like the base' },
  { key: 'iau', label: PARTICIPLE_GROUP_LABELS.iau, hint: 'begin · drink · swim: i, then a, then u' },
  { key: 'ABB', label: PARTICIPLE_GROUP_LABELS.ABB, hint: 'buy · keep · make: past and participle are the same' },
  { key: 'ABC', label: PARTICIPLE_GROUP_LABELS.ABC, hint: 'go · write · choose: all three forms are different' },
];

/**
 * Labs "Verb forms": an optional short session by pattern group, at most
 * ten verbs a round. Items are fetched from the server (prompts only, no
 * answers) and marked there; "Another round" moves on through the group.
 */
export default function ParticipleLabs({ signedIn, week }: { signedIn: boolean; week: number | null }) {
  const [group, setGroup] = useState('ALL');
  const [items, setItems] = useState<ParticipleItem[] | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);

  async function start(nextGroup: string, nextOffset: number) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/participle/session?group=${encodeURIComponent(nextGroup)}&offset=${nextOffset}`);
      const data = (await response.json().catch(() => null)) as { items?: ParticipleItem[]; error?: string } | null;
      if (!response.ok || !data?.items) {
        setError(data?.error || 'We could not start verb practice. Please try again.');
        setItems(null);
        return;
      }
      setItems(data.items);
      setRound((value) => value + 1);
    } catch {
      setError('We could not start verb practice. Please try again.');
      setItems(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold">Verb forms</h3>
        <p className="mt-1 text-sm text-stone-600">
          Practise irregular past participles (gone, made, seen) in short rounds. Mistakes go to Review.
        </p>
      </div>
      <div role="radiogroup" aria-label="Verb group" className="flex flex-wrap gap-2">
        {GROUPS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={group === option.key}
            disabled={busy}
            onClick={() => {
              setGroup(option.key);
              setOffset(0);
              setItems(null);
            }}
            className={`min-h-11 rounded-xl border-2 px-4 py-2 text-sm font-semibold transition ${
              group === option.key
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-stone-300 bg-white text-stone-900 hover:border-indigo-400'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="text-sm text-stone-600">{GROUPS.find((option) => option.key === group)?.hint}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void start(group, offset)}
          // D1: while a session is open its Check is the one primary; restarting
          // the bank is a secondary action.
          className={items ? SECONDARY_ACTION_BUTTON_CLASS : ACTION_BUTTON_CLASS}
        >
          {busy ? 'Starting…' : items ? 'Start again' : 'Start verb practice'}
        </button>
        {items && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              const nextOffset = offset + items.length;
              setOffset(nextOffset);
              void start(group, nextOffset);
            }}
            className={SECONDARY_ACTION_BUTTON_CLASS}
          >
            Another round
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {items && (
        <ParticipleSession
          key={`${group}-${round}`}
          items={items}
          source="labs"
          week={week}
          signedIn={signedIn}
          allowSignedOut
        />
      )}
    </div>
  );
}
