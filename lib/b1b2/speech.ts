import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from './deletion-epoch.mjs';

/**
 * Playback helpers.
 *
 * The rule for recorded audio (speaking models, listening tracks, shadowing
 * clips): play the file, or show "Audio coming soon". Never synthesise it in the
 * browser — the browser's voice differs per device (robotic on one machine, a
 * different accent on the next), which made the same model answer sound like a
 * different speaker to every learner.
 *
 * A small British-English TTS path remains for single words and short phrases
 * ("Say it", a vocabulary card, a chat reply). It forces `en-GB`, picks a
 * British voice, and gives up (text/IPA only) when the device has none — it
 * never falls back to an American or other English voice.
 */

export const AUDIO_COMING_SOON_TEXT = 'Audio coming soon.';

/** A device voice that is actually British English (`en-GB`, en_GB). */
export function isBritishEnglishVoice(voice: { lang?: string } | null | undefined): boolean {
  return Boolean(voice?.lang && /^en[-_]gb$/i.test(String(voice.lang).trim()));
}

/** The British voice to use, or `null` when the device has none. */
export function pickBritishVoice<T extends { lang?: string }>(voices: T[]): T | null {
  return voices.find((voice) => isBritishEnglishVoice(voice)) ?? null;
}

export function loadEnglishVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.resolve([]);
  }

  const synth = window.speechSynthesis;
  const existing = synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (existing.length > 0) {
    return Promise.resolve(existing);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener('voiceschanged', finish);
      resolve(synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en')));
    };

    synth.addEventListener('voiceschanged', finish);
    window.setTimeout(finish, 350);
  });
}

/** True when this device can speak British English (used to show a Listen control). */
export async function britishVoiceAvailable(): Promise<boolean> {
  return Boolean(pickBritishVoice(await loadEnglishVoices()));
}

export type SpeakResult = 'spoken' | 'no-british-voice' | 'unsupported' | 'empty';

/**
 * Speak a short phrase with a British voice.
 *
 * Returns `'no-british-voice'` instead of speaking when the device has only
 * other accents, so the caller can leave the answer as text/IPA. There is
 * deliberately no fallback voice and no `en-US` option.
 */
export async function speakPhrase(text: string, rate = 0.95): Promise<SpeakResult> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return 'unsupported';
  if (!text.trim()) return 'empty';
  const voice = pickBritishVoice(await loadEnglishVoices());
  if (!voice) return 'no-british-voice';
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-GB';
  utterance.rate = rate;
  utterance.voice = voice;
  synth.speak(utterance);
  return 'spoken';
}

let activeAudioElement: HTMLAudioElement | null = null;

export function stopActiveAudio() {
  if (activeAudioElement) {
    activeAudioElement.pause();
    activeAudioElement.currentTime = 0;
    activeAudioElement = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/** Play a recorded audio file. No file, or a failed file, means no sound. */
export async function playRecordedAudio(
  audioUrl: string | null | undefined,
  rate = 0.95,
): Promise<'audio' | 'unavailable'> {
  stopActiveAudio();
  if (!audioUrl || typeof window === 'undefined') return 'unavailable';
  try {
    const audio = new Audio(audioUrl);
    audio.playbackRate = rate;
    activeAudioElement = audio;
    await audio.play();
    return 'audio';
  } catch {
    activeAudioElement = null;
    return 'unavailable';
  }
}

/**
 * Chat replies have no recorded file, so they use the British TTS path. A
 * recorded URL always wins; a failed or missing file never synthesises a model
 * answer — callers that play model audio use `playRecordedAudio`.
 */
export async function playAudioOrSpeak(
  audioUrl: string | null | undefined,
  fallbackText: string,
  rate = 0.95,
): Promise<'audio' | 'unavailable' | SpeakResult> {
  if (audioUrl) return playRecordedAudio(audioUrl, rate);
  return speakPhrase(fallbackText, rate);
}

const improvedTtsBlobCache = new Map<string, string | 'unavailable'>();

export function clearImprovedAnswerTtsCache() {
  stopActiveAudio();
  for (const val of improvedTtsBlobCache.values()) {
    if (val !== 'unavailable' && typeof URL !== 'undefined') {
      try {
        URL.revokeObjectURL(val);
      } catch {
        /* ignore */
      }
    }
  }
  improvedTtsBlobCache.clear();
}

/**
 * Plays the recorded British TTS file for "Your answer, improved".
 *
 * The file comes from the server (`/api/speaking/improved-tts`, UK voice). When
 * it is unavailable — disabled, capped, or still being prepared — the answer
 * stays as text and the card says "Audio coming soon"; the browser voice is
 * never used, because it made the same improved answer sound like a different
 * speaker on every device.
 */
export async function playImprovedAnswerTts(params: {
  cacheKey: string;
  text: string;
  kind?: 'attempt' | 'take';
  id?: string | null;
  rate?: number;
  onEnd?: () => void;
}): Promise<'audio' | 'unavailable'> {
  const { cacheKey, text, kind, id, rate = 0.92, onEnd } = params;
  stopActiveAudio();
  if (!text.trim() || typeof window === 'undefined') {
    onEnd?.();
    return 'unavailable';
  }

  let cached = improvedTtsBlobCache.get(cacheKey);
  if (!cached && kind && id) {
    try {
      const res = await fetch(
        `/api/speaking/improved-tts?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}`,
        { headers: { [DELETION_EPOCH_HEADER]: browserDeletionGeneration() }, cache: 'no-store' },
      );
      if (res.status === 200) {
        const blob = await res.blob();
        if (blob.size > 0) {
          cached = URL.createObjectURL(blob);
          improvedTtsBlobCache.set(cacheKey, cached);
        }
      } else if (
        res.status === 204 ||
        res.status === 401 ||
        res.status === 404 ||
        res.status === 429
      ) {
        cached = 'unavailable';
        improvedTtsBlobCache.set(cacheKey, cached);
      }
    } catch {
      cached = 'unavailable';
      improvedTtsBlobCache.set(cacheKey, cached);
    }
  }

  if (!cached || cached === 'unavailable') {
    onEnd?.();
    return 'unavailable';
  }

  try {
    const audio = new Audio(cached);
    audio.playbackRate = rate;
    audio.onended = () => {
      if (activeAudioElement === audio) activeAudioElement = null;
      onEnd?.();
    };
    audio.onerror = () => {
      if (activeAudioElement === audio) activeAudioElement = null;
      onEnd?.();
    };
    activeAudioElement = audio;
    await audio.play();
    return 'audio';
  } catch {
    activeAudioElement = null;
    onEnd?.();
    return 'unavailable';
  }
}
