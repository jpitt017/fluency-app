'use client';

import type { ReactNode } from 'react';
import { KEPT_RECORDING_SIGNED_OUT, KEPT_RECORDING_TITLE, TRY_SAVING_AGAIN } from '@/lib/b1b2/kept-recording.mjs';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/**
 * A recording that could not be saved: why, the recording itself, and the two
 * ways on. It takes the place of the Record button, so the same two choices
 * look the same wherever the learner records.
 */
export default function KeptRecordingPanel({ kept, disabled = false, onRetry, recordAgain }: {
  kept: { url: string; status: 'saving' | 'failed'; message: string };
  disabled?: boolean;
  onRetry: () => void;
  recordAgain: ReactNode;
}) {
  const saving = kept.status === 'saving';
  return (
    <section
      aria-label={KEPT_RECORDING_TITLE}
      data-testid="kept-recording"
      className="w-full space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
    >
      <div role="alert" className="space-y-1">
        <p className="font-semibold">{KEPT_RECORDING_TITLE}</p>
        <p>{kept.message}</p>
      </div>
      {kept.message === KEPT_RECORDING_SIGNED_OUT && (
        <a href="/login" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">Sign in (new tab)</a>
      )}
      <audio controls src={kept.url} aria-label="Your recording, not saved yet" className="w-full max-w-full" />
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" disabled={disabled || saving} onClick={onRetry} className={ACTION_BUTTON_CLASS}>
          {saving ? 'Saving…' : TRY_SAVING_AGAIN}
        </button>
        {!saving && recordAgain}
      </div>
    </section>
  );
}
