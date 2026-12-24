'use client';

import { useState } from 'react';
import { RECORDING_DELETED_MESSAGE } from '@/lib/b1b2/recording-retention.mjs';

export default function SpeakingRecording({
  recordingUrl,
  label = 'Speaking recording',
  dataTestId,
  deleted = false,
}: {
  recordingUrl?: string | null;
  label?: string;
  dataTestId?: string;
  /** The audio was deleted after 12 months, so there is nothing to record again. */
  deleted?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (deleted) {
    return (
      <p data-testid="recording-deleted" className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-sm text-stone-600">
        {RECORDING_DELETED_MESSAGE}
      </p>
    );
  }

  if (!recordingUrl || failed) {
    return (
      <p className="rounded-lg border border-stone-200 bg-stone-50 p-2.5 text-sm text-stone-600">
        Recording unavailable – ask the learner to re-record
      </p>
    );
  }

  return (
    <audio
      controls
      preload="none"
      src={recordingUrl}
      aria-label={label}
      data-testid={dataTestId}
      onError={() => setFailed(true)}
      className="h-8 w-full"
    />
  );
}
