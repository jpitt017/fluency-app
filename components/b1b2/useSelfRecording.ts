'use client';

import { useAnnounceRecording } from './useRecordingSignal';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Record yourself and listen back, on this device only: nothing is uploaded.
 * Shared by Pronunciation practice and the Say it lines.
 */
export function useSelfRecording({ onStream, onStopped }: {
  onStream?: (stream: MediaStream) => void;
  onStopped?: (recording: Blob) => void;
} = {}) {
  const [recording, setRecording] = useState(false);
  useAnnounceRecording(recording);
  const [seconds, setSeconds] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const urlRef = useRef<string | null>(null);
  const mounted = useRef(true);

  const replaceUrl = useCallback((next: string | null) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = next;
    setUrl(next);
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    setRecording(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      // Leaving the page while recording must turn the microphone off.
      mounted.current = false;
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, []);

  const start = useCallback(async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (!mounted.current) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        replaceUrl(URL.createObjectURL(blob));
        onStopped?.(blob);
      };
      onStream?.(stream);
      recorderRef.current = recorder;
      recorder.start();
      setSeconds(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      setError('Microphone access is unavailable in this browser.');
    }
  }, [onStream, onStopped, replaceUrl]);

  const clear = useCallback(() => replaceUrl(null), [replaceUrl]);
  return { recording, seconds, url, error, start, stop, clear };
}
