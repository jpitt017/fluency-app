export const MAX_MISHEARD_WORDS: number;
export const MISHEARD_WORD_RULES: string;
export function likelyMisheardWords(raw: unknown, transcript: string): string[];
export function correctsMisheardWord(original: string, corrected: string, misheard: readonly string[]): boolean;
