import type { SupabaseClient } from '@supabase/supabase-js';

export type ExtraInputSkill = 'listening' | 'reading';
export type ExtraInputEntry = { id: string; skill: ExtraInputSkill; minutes: number; note: string };
export type ExtraInput = { supported: boolean; minutes: number; entries: (ExtraInputEntry & { logged_on: string })[] };

export declare const EXTRA_INPUT_TARGET: number;
export declare const EXTRA_INPUT_MINIMUM: number;
export declare const EXTRA_INPUT_MAX_MINUTES: number;
export declare const EXTRA_INPUT_MAX_NOTE: number;
export declare const EXTRA_INPUT_A_DAY: number;
export declare const EXTRA_INPUT_DAY_FULL: string;
export declare function madridWeekStart(now?: Date): string;
export declare function extraInputGoalReached(minutes: number): boolean;
export declare function extraInputText(minutes: number): string;
export declare function extraInputEntry(body: unknown): ExtraInputEntry | null;
export declare function loadExtraInput(client: SupabaseClient, userId: string, now?: Date): Promise<ExtraInput>;
export declare function saveExtraInput(client: SupabaseClient, entry: ExtraInputEntry): Promise<{ ok: boolean; supported: boolean; dayFull?: boolean }>;
