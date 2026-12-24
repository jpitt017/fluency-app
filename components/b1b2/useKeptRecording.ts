'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { onLearningDataDeleted } from '@/lib/b1b2/learning-data-deleted.mjs';
import { useLeaveWarning } from './useLeaveWarning';

/**
 * One recording that is not saved yet. It lives in this page's memory only —
 * never in browser storage — until the save succeeds, the learner records
 * again, or they delete their data.
 */
export type KeptRecording<Meta = undefined> = {
  blob: Blob;
  url: string;
  /** The data generation when the recording started. */
  generation: string;
  /** The same for every attempt to save this recording, so it is never saved twice. */
  saveKey: string;
  meta: Meta;
  status: 'saving' | 'failed';
  /** Empty until a save has failed. */
  message: string;
};

function newSaveKey() {
  // Only a secure page has randomUUID; without a key the save still works.
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : '';
}

export function useKeptRecording<Meta = undefined>({ recording = false }: { recording?: boolean } = {}) {
  const [kept, setKept] = useState<KeptRecording<Meta> | null>(null);
  const current = useRef<KeptRecording<Meta> | null>(null);
  const mounted = useRef(true);

  const replace = useCallback((next: KeptRecording<Meta> | null) => {
    const previous = current.current;
    if (previous && previous.url !== next?.url) URL.revokeObjectURL(previous.url);
    current.current = next;
    if (mounted.current) setKept(next);
  }, []);

  /** Keep a new recording while it is being saved. It replaces the one before it. */
  const hold = useCallback((blob: Blob, generation: string, meta: Meta) => {
    const next: KeptRecording<Meta> = {
      blob, url: URL.createObjectURL(blob), generation, saveKey: newSaveKey(), meta, status: 'saving', message: '',
    };
    replace(next);
    return next;
  }, [replace]);

  // A late answer for a recording that is no longer here changes nothing.
  const update = useCallback((recordingUrl: string, change: Partial<KeptRecording<Meta>>) => {
    if (current.current?.url === recordingUrl) replace({ ...current.current, ...change });
  }, [replace]);
  const retrying = useCallback((item: KeptRecording<Meta>) => update(item.url, { status: 'saving' }), [update]);
  const failed = useCallback((item: KeptRecording<Meta>, message: string) => update(item.url, { status: 'failed', message }), [update]);
  const drop = useCallback(() => replace(null), [replace]);

  useEffect(() => {
    mounted.current = true;
    const stopListening = onLearningDataDeleted(() => replace(null));
    return () => {
      mounted.current = false;
      stopListening();
      if (current.current) URL.revokeObjectURL(current.current.url);
      current.current = null;
    };
  }, [replace]);

  useLeaveWarning(recording || kept !== null);

  return { kept, hold, retrying, failed, drop };
}
