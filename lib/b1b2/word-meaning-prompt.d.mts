export type WordMeaning = { name: false; card: string; meaning: string; spanish: string; start: number; end: number };
export declare const WORD_MEANING_SYSTEM_PROMPT: string;
export declare function wordMeaningMessages(sentence: string, word: number): { role: 'system' | 'user'; content: string }[];
export declare function readWordMeaning(parsed: unknown, sentence: string, word: number): { name: true } | WordMeaning | null;
