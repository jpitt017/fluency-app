'use client';

import { useEffect, useState } from 'react';
import { britishVoiceAvailable } from './speech';

/** Whether licensed British server audio is enabled; never detects device voices. */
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
