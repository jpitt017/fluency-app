'use client';

import { useState } from 'react';
import { playAudioOrSpeak } from '@/lib/b1b2/speech';
import { useBritishVoice } from '@/lib/b1b2/use-british-voice';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';

/** A recorded file wins. Licensed server audio is the only fallback. */
export default function BritishAudioButton({ text, audioUrl, label = 'Listen' }: {
  text: string; audioUrl?: string | null; label?: string;
}) {
  const enabled = useBritishVoice();
  const [unavailable, setUnavailable] = useState(false);
  if ((!audioUrl && !enabled) || unavailable) return null;
  return <button type="button" className={ACTION_BUTTON_CLASS} onClick={async () => {
    const result = await playAudioOrSpeak(audioUrl, text);
    if (result !== 'audio' && result !== 'spoken') setUnavailable(true);
  }}>{label}</button>;
}
