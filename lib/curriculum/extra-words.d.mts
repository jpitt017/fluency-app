import type { SupabaseClient } from '@supabase/supabase-js';

export type ExtraWordStatus = 'active' | 'waiting' | 'unticked' | 'reported' | 'removed' | 'course';
export type WordsBoxItem = { word: string; meaning: string; es: string; id: string | null; status: ExtraWordStatus };
export type ExtraWordRow = { word_key: string; term: string; sentence: string; meaning: string; meaning_es: string };

export declare const EXTRA_WORDS_A_WEEK: number;
export declare function extraWordsMissing(error: unknown): boolean;
export declare function extraWordKey(term: unknown): string;
export declare function textSentences(text: unknown): string[];
export declare function exampleSentence(text: unknown, term: unknown): string;
export declare function wordsToKnowRows(words: { word: string; term: string; meaning: string; es: string }[], text: string): ExtraWordRow[];
export declare function courseCardKeys(client: SupabaseClient, userId: string): Promise<Set<string>>;
export declare function addWordsToKnow(input: {
  client: SupabaseClient; admin: SupabaseClient; userId: string; week: number; skill: 'reading' | 'listening';
  words: { word: string; term: string; meaning: string; es: string }[]; text: string;
}): Promise<{ supported: boolean; ok: boolean; items: WordsBoxItem[] }>;
export declare function setWordKept(client: SupabaseClient, id: string, kept: boolean): Promise<{ supported: boolean; ok: boolean; status?: ExtraWordStatus; notFound?: boolean }>;
export declare function waitingWordsLine(count: number): string;
