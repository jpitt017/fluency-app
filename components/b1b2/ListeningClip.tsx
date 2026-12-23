'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/**
 * One sentence of the week's track, for a language question. It plays part of
 * the same file as the main player, and only one of the two sounds at a time.
 */
export default function ListeningClip({ src, start, end }: { src: string; start: number; end: number }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    // Another player started: stop this one.
    function onOtherPlay(event: Event) {
      if (event.target !== audioRef.current) audioRef.current?.pause();
    }
    document.addEventListener('play', onOtherPlay, true);
    return () => {
      document.removeEventListener('play', onOtherPlay, true);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, []);

  function watchEnd() {
    const audio = audioRef.current;
    if (!audio || audio.paused) return;
    // `timeupdate` comes about four times a second, which is late enough to let
    // the next sentence start.
    if (audio.currentTime >= end) audio.pause();
    else frameRef.current = requestAnimationFrame(watchEnd);
  }

  function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      return;
    }
    document.querySelectorAll('audio').forEach((other) => { if (other !== audio) other.pause(); });
    // Before the file is known the #t= part of the address sets the start.
    if (audio.readyState >= 1) audio.currentTime = start;
    setFailed(false);
    audio.play().catch((error: unknown) => {
      if ((error as { name?: string })?.name !== 'AbortError') setFailed(true);
    });
  }

  return (
    <div className="space-y-2">
      <audio
        ref={audioRef}
        src={`${src}#t=${start},${end}`}
        preload="metadata"
        onPlay={() => { setPlaying(true); watchEnd(); }}
        onTimeUpdate={() => { const audio = audioRef.current; if (audio && !audio.paused && audio.currentTime >= end) audio.pause(); }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button type="button" data-testid="listening-clip" onClick={toggle} className={`${SECONDARY_ACTION_BUTTON_CLASS} gap-2`}>
        {playing ? <Square aria-hidden="true" className="h-4 w-4 fill-current" /> : <Play aria-hidden="true" className="h-4 w-4 fill-current" />}
        {playing ? 'Stop' : 'Listen to the clip'}
      </button>
      {failed && <p role="alert" className="text-small text-error">We could not play the clip. Please try again.</p>}
    </div>
  );
}
