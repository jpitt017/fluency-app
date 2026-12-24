'use client';

import { useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { RECORDING_DELETED_MESSAGE } from '@/lib/b1b2/recording-retention.mjs';

/** A clear play button for one of the learner's own recordings (Task 49 · 7.9). */
export default function MyRecording({ src, label, deleted = false }: { src: string; label: string; deleted?: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [used, setUsed] = useState(false);
  const [failed, setFailed] = useState(false);
  if (deleted) return <p className="text-sm text-stone-600" data-testid="recording-deleted">{RECORDING_DELETED_MESSAGE}</p>;
  if (!src || failed) return <p className="text-sm text-stone-600">We could not play this recording. Please refresh the page, or message your teacher.</p>;
  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          const player = audio.current;
          if (!player) return;
          setUsed(true);
          if (playing) player.pause();
          else void player.play().catch(() => {});
        }}
        aria-label={`${playing ? 'Pause' : 'Play'}: ${label}`}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-900 hover:bg-indigo-50"
      >
        {playing ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        {playing ? 'Pause' : 'Play your recording'}
      </button>
      <audio
        ref={audio}
        controls={used}
        preload="none"
        src={src}
        aria-label={label}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
        className={used ? 'w-full' : 'hidden'}
      />
    </div>
  );
}
