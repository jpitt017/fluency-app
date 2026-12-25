'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import ReadyBox, { usePageReady } from './ReadyBox';
import {
  EXTRA_INPUT_DAY_FULL, EXTRA_INPUT_MAX_MINUTES, EXTRA_INPUT_MAX_NOTE, EXTRA_INPUT_TARGET, extraInputEntry, extraInputGoalReached, extraInputText,
  type ExtraInput, type ExtraInputSkill,
} from '@/lib/curriculum/extra-input.mjs';

const BOX_CLASS = 'mt-1 min-h-12 w-full rounded-control border border-line-strong bg-white px-3 text-body font-normal';
const CLOSED_BOX_CLASS = `${BOX_CLASS} py-2`;
const SKILLS: { key: ExtraInputSkill; label: string }[] = [{ key: 'listening', label: 'Listening or watching' }, { key: 'reading', label: 'Reading' }];
/** The saved value stays "listening"; only the words on the page say "or watching". */
const skillLabel = (skill: ExtraInputSkill) => SKILLS.find(({ key }) => key === skill)?.label ?? skill;

/** This week's listening and reading outside the course. Always optional. */
export default function ExtraInputCard({ minutes, entries }: Pick<ExtraInput, 'minutes' | 'entries'>) {
  const router = useRouter();
  // Before the scripts run, a submit would be the browser's own: it loads the page again.
  const ready = usePageReady();
  const [skill, setSkill] = useState<ExtraInputSkill>('listening');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  // One id per entry: a second tap, or a retry, cannot save it twice.
  const entryId = useRef<string | null>(null);

  async function send(request: () => Promise<Response>, onSaved?: () => void) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await request();
      if (response.status === 409) {
        // The limit, not a fault: what the learner typed stays in the form.
        setMessage({ text: EXTRA_INPUT_DAY_FULL, failed: true });
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      onSaved?.();
      setMessage({ text: LEARNER_MESSAGES.saved, failed: false });
      router.refresh();
    } catch (error) {
      console.error('[extra-input] save failed:', error);
      setMessage({ text: LEARNER_MESSAGES.saveFailed, failed: true });
    } finally {
      setBusy(false);
    }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    entryId.current ??= crypto.randomUUID();
    const entry = extraInputEntry({ id: entryId.current, skill, minutes: Number(time), note });
    if (!entry) {
      setMessage({ text: `Write a number of minutes from 1 to ${EXTRA_INPUT_MAX_MINUTES}.`, failed: true });
      return;
    }
    void send(() => fetch('/api/extra-input', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
      body: JSON.stringify(entry),
    }), () => { entryId.current = null; setTime(''); setNote(''); });
  }

  const remove = (id: string) => void send(() => fetch(`/api/extra-input?id=${id}`, {
    method: 'DELETE', headers: { [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
  }));

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6" data-testid="extra-input" aria-labelledby="extra-input-heading">
      <h2 id="extra-input-heading" className="font-serif text-2xl font-semibold">Extra listening and reading</h2>
      <p className="mt-2 font-semibold" data-testid="extra-input-total">{extraInputText(minutes)}</p>
      {extraInputGoalReached(minutes) && <p className="mt-1 font-semibold text-success" data-testid="extra-input-goal">Goal reached ✓</p>}
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-stone-200" aria-hidden="true">
        <div data-testid="extra-input-bar" className="h-full bg-primary" style={{ width: `${Math.min(100, (minutes / EXTRA_INPUT_TARGET) * 100)}%` }} />
      </div>
      <p className="mt-2 text-sm">Did you watch, listen to or read something in English this week? Add your minutes here. This is optional. You don&apos;t need it to open the next week.</p>
      <form onSubmit={add} className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">What did you do?
            <ReadyBox className={CLOSED_BOX_CLASS}><select value={skill} onChange={(event) => setSkill(event.target.value as ExtraInputSkill)} className={BOX_CLASS}>
              {SKILLS.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select></ReadyBox>
          </label>
          <label className="text-sm font-semibold">Minutes
            <ReadyBox className={CLOSED_BOX_CLASS}><input type="number" inputMode="numeric" min={1} max={EXTRA_INPUT_MAX_MINUTES} step={1} required value={time} onChange={(event) => setTime(event.target.value)} className={BOX_CLASS} /></ReadyBox>
          </label>
        </div>
        <label className="block text-sm font-semibold">What was it about? (optional)
          <ReadyBox className={CLOSED_BOX_CLASS}><input type="text" maxLength={EXTRA_INPUT_MAX_NOTE} value={note} onChange={(event) => setNote(event.target.value)} aria-describedby="extra-input-private" className={BOX_CLASS} /></ReadyBox>
        </label>
        <p id="extra-input-private" className="text-sm text-stone-600">Only you can read this line. Your teacher sees only the minutes.</p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!ready || busy} className={ACTION_BUTTON_CLASS}>Add minutes</button>
          {message && <p role={message.failed ? 'alert' : 'status'} className={`text-small ${message.failed ? 'text-error' : 'text-ink-soft'}`}>{message.text}</p>}
        </div>
      </form>
      {entries.length > 0 && <ul className="mt-4 divide-y divide-line border-t border-line" aria-label="This week">
        {entries.map((entry) => <li key={entry.id} className="flex items-center justify-between gap-3 py-2">
          <p className="min-w-0 text-sm"><span className="font-semibold">{skillLabel(entry.skill)} · {entry.minutes} min</span>{entry.note && <span className="block break-words text-stone-600">{entry.note}</span>}</p>
          <button type="button" disabled={busy} onClick={() => remove(entry.id)} aria-label={`Remove ${entry.minutes} minutes: ${skillLabel(entry.skill)}`} className="min-h-11 shrink-0 px-2 text-sm font-semibold text-primary underline">Remove</button>
        </li>)}
      </ul>}
    </section>
  );
}
