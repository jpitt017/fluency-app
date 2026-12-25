'use client';

import { useEffect, useState } from 'react';
import { recordedSeconds, TALK_TARGET, talkLengthHint } from '@/lib/b1b2/talk-length.mjs';

/**
 * The seconds of a talk while it is being recorded, with the target. Show it
 * only during a recording: it starts at 0 each time it appears. It reads the
 * clock, so a phone that slows the page down still shows the right number.
 */
export default function TalkTimer() {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const startedAt = Date.now();
    const id = window.setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => window.clearInterval(id);
  }, []);
  const { seconds, label } = recordedSeconds(elapsed);
  return (
    <div data-testid="talk-timer" className="text-sm text-stone-800">
      <p>
        {/* A timer role is not read aloud every second. */}
        <span role="timer" aria-label="Recording time" className="font-semibold tabular-nums text-rose-700">{label}</span>
        {' · '}
        <span>{TALK_TARGET}</span>
      </p>
      <p aria-live="polite">{talkLengthHint(seconds)}</p>
    </div>
  );
}
