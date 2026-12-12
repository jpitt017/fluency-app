'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AudioTransportControls, { formatClock } from './AudioTransportControls';
import { AUDIO_COMING_SOON_TEXT } from '@/lib/b1b2/speech';

/**
 * Plays the recorded model answer.
 *
 * Recorded file only. When the recording is missing or fails to load the learner
 * sees "Audio coming soon." and the transcript above stays on screen — the
 * browser's own voice is never used, because it sounds different on every
 * device.
 */
export default function SpeakingModelPlayer({ audioUrl }: { audioUrl: string | null }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [seconds, setSeconds] = useState(0);
  const [duration, setDuration] = useState(0);
  const [announcement, setAnnouncement] = useState('');
  // F7 (task 34c): a player that never loads used to sit at "0:00 / 0:00".
  // Until the file reports a real duration the controls are not shown, and if
  // it has not loaded within a few seconds the recorded audio counts as
  // missing, so the learner sees "Audio coming soon." instead of a dead player.
  const [loading, setLoading] = useState(Boolean(audioUrl));
  const unavailable = !audioUrl || failed;

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    if (!audioUrl) return undefined;
    const timer = setTimeout(() => {
      if (audioRef.current && audioRef.current.readyState < 1) setFailed(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [audioUrl]);

  useEffect(
    () => () => {
      audioRef.current?.pause();
    },
    [],
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) audio.pause();
    else {
      if (audio.ended) audio.currentTime = 0;
      void audio.play();
    }
  }, [playing]);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlaying(false);
    setSeconds(0);
    setAnnouncement('Stopped');
  }, []);

  const seek = useCallback(
    (to: number) => {
      if (!audioRef.current) return;
      const next = Math.min(Math.max(to, 0), duration);
      audioRef.current.currentTime = next;
      setSeconds(next);
      setAnnouncement(`${formatClock(next)} of ${formatClock(duration)}`);
    },
    [duration],
  );

  const toggleRate = useCallback(() => {
    const nextRate = rate === 0.75 ? 1 : 0.75;
    setRate(nextRate);
    if (audioRef.current) audioRef.current.playbackRate = nextRate;
  }, [rate]);

  return (
    <div className="space-y-2" data-testid="speaking-model-player">
      {unavailable ? (
        <p className="text-sm font-medium text-amber-900" data-testid="audio-coming-soon">
          {AUDIO_COMING_SOON_TEXT}
        </p>
      ) : (
        <>
          {/* Mounted while loading, so the metadata can arrive at all. */}
          <audio
            ref={audioRef}
            src={audioUrl ?? undefined}
            preload="metadata"
            onLoadedMetadata={() => {
              if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
                setDuration(audioRef.current.duration);
                // Never show transport controls at "0:00 / 0:00".
                setLoading(false);
              } else {
                setFailed(true);
                setLoading(false);
              }
              if (audioRef.current) audioRef.current.playbackRate = rate;
            }}
            onPlay={() => {
              setPlaying(true);
              setAnnouncement('Playing');
            }}
            onPause={() => {
              setPlaying(false);
              setAnnouncement(audioRef.current?.currentTime === 0 ? 'Stopped' : 'Paused');
            }}
            onEnded={() => {
              setPlaying(false);
              setSeconds(duration);
              setAnnouncement('Finished');
            }}
            onTimeUpdate={() => setSeconds(audioRef.current?.currentTime ?? 0)}
            onError={() => {
              setFailed(true);
              setLoading(false);
              setPlaying(false);
            }}
          />
          {loading ? (
            <p className="text-sm text-stone-700" data-testid="audio-loading">
              Loading the model audio…
            </p>
          ) : (
            <AudioTransportControls
              id="speaking-model-seek"
              positionLabel="Position in the speaking model"
              seconds={seconds}
              duration={duration}
              playing={playing}
              rate={rate}
              playLabel="Play model"
              tone="indigo"
              onToggle={toggle}
              onStop={stop}
              onSeek={seek}
              onToggleRate={toggleRate}
            />
          )}
        </>
      )}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
