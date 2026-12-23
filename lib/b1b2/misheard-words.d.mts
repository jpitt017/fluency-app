export const MAX_MISHEARD_WORDS: number;
export const MISHEARD_WORD_RULES: string;
export function likelyMisheardWords(raw: unknown, transcript: string): string[];
export function transcriptionErrorWords(transcript: string): string[];
export function guessedWords(corrections: unknown, transcript: string): string[];
export function mentionsMisheardWord(text: string, misheard: readonly string[]): boolean;
