import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReviewQueueCard } from '../b1b2/types';

export type ExtraReviewCard = Extract<ReviewQueueCard, { type: 'extra' }>;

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
export declare function loadExtraReviewCards(client: SupabaseClient, userId: string, options?: { now?: Date; ahead?: number }): Promise<{ cards: ExtraReviewCard[]; reviewedToday: number; newToday: number }>;
export declare function countExtraCardsDue(client: SupabaseClient, userId: string, end: string): Promise<number>;
export declare function recordReviewTime(client: SupabaseClient, seconds: number | undefined): Promise<void>;
export declare function waitingWordsLine(count: number): string;
