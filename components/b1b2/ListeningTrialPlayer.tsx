'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import AudioTransportControls, { formatClock } from './AudioTransportControls';
import { DOCKED_PLAYER_CLASS, isListeningPlayerPastViewport } from '@/lib/curriculum/week-input-ui.mjs';
import {
  AI_TRIAL_LABEL,
  TRIAL_PLAYS_SUGGESTED,
  isReportablePlay,
  playsUsed,
  trialPlayKey,
  type PlayableTrial,
} from '@/lib/curriculum/listening-audio';

/**
 * Player for the Weeks 1–4 listening AI recordings.
 *
 * - Labelled "AI voice (British)", as the listening production notes require.
 * - **No limit.** There used to be a hard two-play cap; it is gone. "Listen once
 *   for the main idea, then once more for the detail" is guidance, shown here
 *   and nowhere else, and the number of plays is reported so a teacher can see
 *   who is leaning on replay. Guidance, not a gate.
 * - Draggable progress bar, ±5 s buttons, play/pause, elapsed and total time
 *   (the length is known before Play), and 0.8× / 1× from the second listen.
 *   Space toggles playback and ← → skip 5 s, unless focus is already inside a
 *   control, where those keys must keep their normal meaning.
 * - One player (Task 49 · 7.13). `children` are the questions and the transcript
 *   gate; once the learner scrolls past the player it docks, as one short row,
 *   on top of the task bar until the listening section ends.
 *
 * Accessibility notes, since this is a media player:
 * - Every control is a real <button> with an accessible name, so screen readers
 *   get play state through aria-pressed and the time through a polite live region.
 *   The time region is deliberately NOT read on every timeupdate; it is announced
 *   only when playback starts, pauses or a seek completes.
 * - The seek bar is an <input type="range">, which brings keyboard support,
 *   pointer dragging and the correct role for free.
 * - Touch targets are at least 44×44 px on phones (`min-h-11 min-w-11`).
 */

/** localStorage-backed play counter, read through useSyncExternalStore. */
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

export { formatClock };

export default function ListeningTrialPlayer({ trial, dock, children }: {
  trial: PlayableTrial;
  /** The row in the task bar where the player docks. */
  dock: HTMLElement | null;
  children?: ReactNode;
}) {
  const storageKey = trialPlayKey(trial.week);
  const used = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return playsUsed(window.localStorage.getItem(storageKey));
      } catch {
        return 0;
      }
    },
    () => 0,
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [seconds, setSeconds] = useState(0);
  const [duration, setDuration] = useState(trial.durationSeconds);
  const [announcement, setAnnouncement] = useState('');
  /** The player's own height while docked, kept as a gap so nothing jumps. */
  const [dockedGap, setDockedGap] = useState<number | null>(null);
  const docked = dockedGap !== null && dock !== null;

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  // Dock only after the player has been scrolled above the viewport. Being below
  // it (reading section) must not put a listening control over the reading
  // questions. IntersectionObserver alone misses a jump from below to above the
  // viewport: both positions are non-intersecting.
  useEffect(() => {
    const node = anchorRef.current;
    if (!node) return;
    let frame: number | null = null;
    const update = () => {
      frame = null;
      const box = node.getBoundingClientRect();
      const sectionBelow = (sectionRef.current?.getBoundingClientRect().bottom ?? 0) > 0;
      const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      const past = isListeningPlayerPastViewport(box, headerBottom) && sectionBelow;
      setDockedGap((gap) => (past ? gap ?? box.height : null));
    };
    const scheduleUpdate = () => {
      if (frame === null) frame = window.requestAnimationFrame(update);
    };
    const intersection = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(scheduleUpdate);
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleUpdate);
    intersection?.observe(node);
    resize?.observe(node);
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    scheduleUpdate();
    return () => {
      intersection?.disconnect();
      resize?.disconnect();
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, []);

  /** Report a play to the server; failing must never interrupt listening. */
  const report = useCallback((count: number) => {
    if (!isReportablePlay(trial.week, count)) return;
    void fetch('/api/week/listening-play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week: trial.week, count }),
      keepalive: true,
    }).catch(() => {
      // The count is a teaching signal. Losing one is not worth an error message.
    });
  }, [trial.week]);

  const remember = useCallback(
    (next: number) => {
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        // Private mode or blocked storage: the page view holds the count instead.
      }
      notify();
      report(next);
    },
    [storageKey, report],
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    // A fresh play from the start counts as a new listen. Resuming after a pause
    // does not: the learner is continuing the same listen.
    if (audio.currentTime === 0 || audio.ended) remember(used + 1);
    void audio.play();
  }, [playing, remember, used]);

  const seek = useCallback((to: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    audio.currentTime = Math.min(Math.max(to, 0), audio.duration);
    setSeconds(audio.currentTime);
    setAnnouncement(`${formatClock(audio.currentTime)} of ${formatClock(audio.duration)}`);
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setSeconds(0);
    setAnnouncement('Stopped');
  }, []);

  const suggestedDone = used >= TRIAL_PLAYS_SUGGESTED;
  // The first listen is at normal speed; the choice appears once it is over.
  const showSpeed = suggestedDone || (used > 0 && !playing && seconds === 0);

  const controls = (
    <div
      className={docked ? DOCKED_PLAYER_CLASS : 'space-y-3 rounded-control border border-line bg-info-soft p-4'}
      data-testid="listening-trial-player"
      data-docked={docked}
    >
      <div className={docked ? 'sr-only' : ''}>
        <p className="text-body font-semibold">{AI_TRIAL_LABEL}</p>
        {trial.speakers && <p className="text-small text-ink-soft">Speakers: {trial.speakers}</p>}
      </div>
      <AudioTransportControls
        id={`trial-seek-${trial.week}`}
        positionLabel="Position in the track"
        seconds={seconds}
        duration={duration}
        playing={playing}
        rate={rate}
        playLabel={used === 0 ? 'Play the track' : 'Play again'}
        tone="indigo"
        onToggle={toggle}
        onStop={stop}
        onSeek={seek}
        onRate={setRate}
        showSpeed={showSpeed}
        compact={docked}
      />
      {/* Guidance, never a gate. */}
      {!docked && <p className="text-small text-ink-soft">
        {suggestedDone
          ? 'You have listened twice. Play it again as often as you need.'
          : 'Listen once for the main idea, then once more for the detail.'}
      </p>}
    </div>
  );

  return (
    <div ref={sectionRef}>
      {/* The sound stays here while the buttons move to the bar, so it never stops. */}
      <audio
        ref={audioRef}
        src={trial.audioUrl}
        preload="metadata"
        onLoadedMetadata={() => {
          const audio = audioRef.current;
          if (audio && Number.isFinite(audio.duration)) setDuration(audio.duration);
          if (audio) audio.playbackRate = rate;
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
          setSeconds(0);
          setAnnouncement('Finished');
          const audio = audioRef.current;
          if (audio) audio.currentTime = 0;
        }}
        onTimeUpdate={() => setSeconds(audioRef.current?.currentTime ?? 0)}
      />
      <div ref={anchorRef} style={docked ? { height: dockedGap ?? undefined } : undefined}>
        {docked && dock ? createPortal(controls, dock) : controls}
      </div>
      {/* Announced on play/pause/seek only, not on every timeupdate. */}
      <p role="status" aria-live="polite" className="sr-only">{announcement}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
