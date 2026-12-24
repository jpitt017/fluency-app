import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from './deletion-epoch.mjs';
import { noticeDataDeletedElsewhere } from './data-deleted-elsewhere.mjs';

/** Recorded British audio only. The compatibility names below now refer to
 * server-generated files, never the device voice. */
export const AUDIO_COMING_SOON_TEXT = 'Audio coming soon.';
export function isBritishEnglishVoice(voice: { lang?: string } | null | undefined): boolean {
  return Boolean(voice?.lang && /^en[-_]gb$/i.test(voice.lang.trim()));
}
export function pickBritishVoice<T extends { lang?: string }>(voices: T[]): T | null {
  return voices.find(isBritishEnglishVoice) ?? null;
}
export async function loadEnglishVoices(): Promise<SpeechSynthesisVoice[]> { return []; }
export async function britishVoiceAvailable(): Promise<boolean> {
  // The dynamic server layout projects only a public capability boolean.
  // No background request can outlive a page during iPhone navigation.
  return typeof document !== 'undefined'
    && document.documentElement.dataset.britishAudioEnabled === 'true';
}
export type SpeakResult = 'spoken' | 'no-british-voice' | 'unsupported' | 'empty';
const phraseAudio = new Map<string, string>();
export async function speakPhrase(text: string, rate = 0.95): Promise<SpeakResult> {
  if (!text.trim()) return 'empty';
  if (typeof window === 'undefined') return 'unsupported';
  const key = `${browserDeletionGeneration()}:${text}`;
  let url = phraseAudio.get(key);
  if (!url) {
    try {
      const response = await fetch('/api/speaking/improved-tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: browserDeletionGeneration() },
        body: JSON.stringify({ text }), cache: 'no-store',
      });
      if (response.status === 409) noticeDataDeletedElsewhere(409, await response.json().catch(() => null));
      if (response.status !== 200) return 'no-british-voice';
      const blob = await response.blob();
      if (!blob.size) return 'no-british-voice';
      url = URL.createObjectURL(blob);
      phraseAudio.set(key, url);
    } catch { return 'no-british-voice'; }
  }
  return await playRecordedAudio(url, rate) === 'audio' ? 'spoken' : 'no-british-voice';
}

let activeAudioElement: HTMLAudioElement | null = null;

export function stopActiveAudio() {
  if (activeAudioElement) {
    activeAudioElement.pause();
    activeAudioElement.currentTime = 0;
    activeAudioElement = null;
  }
}

/** Play a recorded audio file. No file, or a failed file, means no sound. */
export async function playRecordedAudio(
  audioUrl: string | null | undefined,
  rate = 0.95,
): Promise<'audio' | 'unavailable'> {
  stopActiveAudio();
  if (!audioUrl || typeof window === 'undefined') return 'unavailable';
  let audio: HTMLAudioElement | null = null;
  try {
    audio = new Audio(audioUrl);
    audio.playbackRate = rate;
    activeAudioElement = audio;
    await audio.play();
    return 'audio';
  } catch {
    // A second tap stops a clip that is still loading. That is not a broken file.
    if (activeAudioElement !== audio) return 'audio';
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
  for (const url of phraseAudio.values()) URL.revokeObjectURL(url);
  phraseAudio.clear();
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
      } else if (res.status === 409) {
        noticeDataDeletedElsewhere(409, await res.json().catch(() => null));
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
