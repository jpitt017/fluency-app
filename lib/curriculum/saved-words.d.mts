import type { SupabaseClient } from '@supabase/supabase-js';
import type { WordMeaning } from '../b1b2/word-meaning-prompt.mjs';

export type SavedWord = {
  id: string; term: string; sentence: string; start: number | null; end: number | null; status: 'active' | 'waiting';
  meaning: string | null; es: string | null; ai: boolean; tried: boolean;
};
export type SavedWordsState = { supported: boolean; count: number; words: SavedWord[] };
export type SavedWordRow = {
  id: string; source: 'personal' | 'words_to_know'; week_number: number; skill: 'reading' | 'listening'; word_key: string; term: string; sentence: string;
  text_start: number | null; text_end: number | null; meaning: string | null; meaning_es: string | null; meaning_source: 'course' | 'ai' | null;
  meaning_requested_at: string | null; status: string; first_reviewed_on: string | null; created_at: string;
};
export type AuthoredPhrase = { inText: string; term: string; meaning: string; es: string; card: boolean };
export type WordProblem = 'failed' | 'busy' | 'name' | 'in_review' | 'allowance';
export type SaveRefusal = 'name' | 'in_review' | 'limit' | 'reported';

type Owner = { client: SupabaseClient; admin: SupabaseClient; userId: string };
type Text = { text: string; phrases: AuthoredPhrase[] };

export declare const SAVED_WORDS_A_WEEK: number;
export declare function savedWordView(row: SavedWordRow): SavedWord;
export declare function authoredPhrases(support: unknown, cardMeanings?: Record<string, string>): AuthoredPhrase[];
export declare function authoredPhraseAt(text: string, position: number, phrases: AuthoredPhrase[]): (AuthoredPhrase & { start: number; end: number }) | null;
export declare function countSavedThisWeek(client: SupabaseClient, userId: string, now?: Date): Promise<number>;
export declare function loadSavedWords(input: { client: SupabaseClient; admin: SupabaseClient | null; userId: string | null; week: number; skill: 'reading' | 'listening' }): Promise<SavedWordsState>;
export declare function loadAllSavedWords(client: SupabaseClient, userId: string): Promise<{ supported: boolean; words: (SavedWord & { week: number; skill: 'reading' | 'listening' })[] }>;
export declare function readSavedWord(client: SupabaseClient, userId: string, id: string): Promise<{ supported: boolean; ok: boolean; row: SavedWordRow | null }>;
export declare function saveWord(input: Owner & Text & { week: number; skill: 'reading' | 'listening'; position: number; finished: boolean }): Promise<{
  supported: boolean; ok: boolean; word?: SavedWord; existed?: boolean; refused?: SaveRefusal; invalid?: boolean; term?: string;
}>;
export declare function removeSavedWord(client: SupabaseClient, id: string): Promise<{ supported: boolean; ok: boolean; removed?: boolean }>;
export declare function meaningForSavedWord(input: Owner & Text & {
  row: SavedWordRow; ask: (sentence: string, word: number) => Promise<{ problem: WordProblem } | { problem?: undefined; name: true } | (WordMeaning & { problem?: undefined })>;
}): Promise<{ word?: SavedWord; problem?: WordProblem; term?: string }>;
