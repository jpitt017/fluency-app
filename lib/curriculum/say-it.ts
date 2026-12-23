export type SayItEntry = {
  written: string;
  /** British IPA for every sound the note talks about. */
  said: string;
  ipa?: string;
  /** The note, with respellings in quotes and no IPA. */
  tip: string;
  /** The recorded British clip. Without one the line has no Listen button. */
  audioUrl?: string | null;
};

/** A quick check as the learner gets it: no answer, only what they can choose. */
export type SayItCheck = { id: string; question: string; options: string[]; audioUrl: string | null };

type AuthoredCheck = { id: string; question: string; options: string[]; answer: string; audioText?: string; audioUrl?: string | null };

/** A check that asks "Which do you hear?" is shown only once its clip exists. */
export function learnerSayItChecks(checks: readonly AuthoredCheck[] = []): SayItCheck[] {
  return checks
    .filter((check) => !check.audioText || check.audioUrl)
    .map(({ id, question, options, audioUrl }) => ({ id, question, options: [...options], audioUrl: audioUrl ?? null }));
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
