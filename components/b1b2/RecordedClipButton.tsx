'use client';

import { useEffect, useState } from 'react';
import { playRecordedAudio, stopActiveAudio } from '@/lib/b1b2/speech';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/**
 * Plays a recorded clip when the learner taps, and never by itself. It has no
 * computer voice, so show it only where a clip exists.
 */
export default function RecordedClipButton({ audioUrl, word }: { audioUrl: string; word: string }) {
  const [failed, setFailed] = useState(false);
  // The clip stops when the learner goes on to the next card.
  useEffect(() => stopActiveAudio, []);
  return (
    <div>
      <button
        type="button"
        aria-label={`Listen to “${word}”`}
        className={SECONDARY_ACTION_BUTTON_CLASS}
        // iPhone allows sound only when play() starts in the tap itself.
        onClick={() => void playRecordedAudio(audioUrl, 1).then((result) => setFailed(result !== 'audio'))}
      >
        Listen
      </button>
      {failed && <p role="status" className="mt-1 text-sm text-stone-800">The audio didn’t play. Please try again.</p>}
    </div>
  );
}
