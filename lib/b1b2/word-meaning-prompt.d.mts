export type WordMeaning = { name: false; card: string; kind: string; meaning: string; spanish: string; start: number; end: number };
export declare const WORD_MEANING_MODEL: string;
export declare const WORD_MEANING_SYSTEM_PROMPT: string;
export declare const WORD_MEANING_SETTINGS: { readonly model: string; readonly temperature: number; readonly maxCompletionTokens: number; readonly reasoningEffort: 'low' | 'medium' | 'high' };
export declare const WORD_KINDS: string[];
export declare function meaningFitsKind(kind: string, meaning: string, spanish: string): boolean;
export declare function wordMeaningMessages(sentence: string, word: number): { role: 'system' | 'user'; content: string }[];
export declare function readWordMeaning(parsed: unknown, sentence: string, word: number): { name: true } | WordMeaning | null;
