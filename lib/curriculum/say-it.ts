import { courseAudioUrl } from './course-audio-address.mjs';

export type SayItEntry = {
  written: string;
  /** British IPA for every sound the note talks about. */
  said: string;
  ipa?: string;
  /** The note, with respellings in quotes and no IPA. */
  tip: string;
  /** The recorded British clip. Without one the line has no Listen button. The content has only its file; `learnerSayItLines` adds the address. */
  audioUrl?: string | null;
};

/**
 * "Listen and say" promises a recording, so a week uses that name only when
 * every line has one. Until then the panel is "Say it".
 */
export function sayItHasAudio(entries: readonly { audioUrl?: string | null }[]): boolean {
  return entries.length > 0 && entries.every((entry) => Boolean(entry.audioUrl?.trim()));
}

/** The lines as the learner gets them, each with the full address of its clip. */
export function learnerSayItLines(entries: readonly SayItEntry[] = []): SayItEntry[] {
  return entries.map((entry) => ({ ...entry, audioUrl: courseAudioUrl(entry.audioUrl) }));
}

/** The note in parts: **was** marks the word it explains, shown in bold. */
export function sayItNoteParts(tip: string): { text: string; bold: boolean }[] {
  return tip.split('**').map((text, index) => ({ text, bold: index % 2 === 1 })).filter((part) => part.text);
}

/** A quick check as the learner gets it: no answer, only what they can choose. */
export type SayItCheck = { id: string; question: string; options: string[]; audioUrl: string | null };

type AuthoredCheck = { id: string; question: string; options: string[]; answer: string; audioText?: string; audioUrl?: string | null };

/**
 * A check that asks "Which do you hear?" is shown only once its clip exists.
 * Some checks reuse a line's clip, and that line's words are on the page, so the
 * clip's own address would give the answer away. The browser gets a neutral
 * address instead, and the server finds the clip.
 */
export function learnerSayItChecks(checks: readonly AuthoredCheck[] = [], week: number): SayItCheck[] {
  return checks
    .filter((check) => !check.audioText || check.audioUrl)
    .map(({ id, question, options, audioUrl }) => ({ id, question, options: [...options], audioUrl: audioUrl ? `/api/week/grammar/say-it-audio?week=${week}&id=${id}` : null }));
}

/**
 * One respelling for each sound, shown once at the top of every Say it panel
 * (task 49 · 7.42). A respelling is never a real word with a different sound.
 */
export const SOUND_KEY: { spelling: string; word: string; ipa: string }[] = [
  { spelling: 'uh', word: 'about', ipa: '/ə/' },
  { spelling: 'eye', word: 'my', ipa: '/aɪ/' },
  { spelling: 'ah', word: 'father', ipa: '/ɑː/' },
  { spelling: 'oo', word: 'food', ipa: '/uː/' },
  { spelling: 'air', word: 'hair', ipa: '/eə/' },
  { spelling: 'eer', word: 'deer', ipa: '/ɪə/' },
  { spelling: 'ur', word: 'turn', ipa: '/ɜː/' },
];
