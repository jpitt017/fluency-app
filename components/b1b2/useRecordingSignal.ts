'use client';

import { useEffect } from 'react';

const RECORDING_EVENT = 'practice:recording';

/**
 * Tell the task bar that a recording is running. Moving to another step hides
 * the Stop button, so Back and Next wait until the recording has stopped.
 */
export function useAnnounceRecording(recording: boolean) {
  useEffect(() => {
    if (!recording) return;
    window.dispatchEvent(new CustomEvent(RECORDING_EVENT, { detail: true }));
    return () => { window.dispatchEvent(new CustomEvent(RECORDING_EVENT, { detail: false })); };
  }, [recording]);
}

export function useRecordingListener(onChange: (recording: boolean) => void) {
  useEffect(() => {
    const listen = (event: Event) => onChange((event as CustomEvent<boolean>).detail);
    window.addEventListener(RECORDING_EVENT, listen);
    return () => window.removeEventListener(RECORDING_EVENT, listen);
  }, [onChange]);
}
