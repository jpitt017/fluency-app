'use client';

import { useEffect, useState } from 'react';
import { britishVoiceAvailable } from './speech';

/**
 * Whether this device has a British English (`en-GB`) speech voice.
 *
 * The small TTS controls (a "Say it" line, a vocabulary card, a single word in
 * speaking feedback) only appear when one exists. Without it the learner keeps
 * the written form and the IPA, rather than hearing an American or robotic
 * substitute.
 */
export function useBritishVoice(): boolean {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    void britishVoiceAvailable().then((has) => {
      if (active) setAvailable(has);
    });
    return () => {
      active = false;
    };
  }, []);

  return available;
}
