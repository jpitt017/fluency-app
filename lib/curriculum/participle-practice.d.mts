import type { PerfectFormBox } from './form-box';

export type ParticipleCardType = 'gap' | 'choose' | 'fix';

export type ParticipleEntry = {
  base: string;
  past: string;
  participle: string;
  ipa: string;
  group: 'AAA' | 'ABA' | 'iau' | 'ABB' | 'ABC';
  example: string;
};

/** A learner-safe participle item: prompt and options only, never the answer. */
export type ParticipleItem = {
  id: string;
  base: string;
  type: ParticipleCardType;
  prompt: string;
  options?: string[];
};

/** One stored attempt, oldest first when a session is built from a list. */
export type ParticipleAttempt = {
  base: string;
  correct: boolean;
  /** When the check was made, as an ISO timestamp. */
  at?: string | null;
};

/** What the stored attempts say about the learner, for the next session. */
export type ParticipleHistorySummary = {
  practised: Set<string>;
  lastWrong: Set<string>;
  lastSessionRight: Set<string>;
  lastAt: Map<string, number | null>;
};

/** Rows read from week_grammar_attempts, oldest first. */
export type ParticipleAttemptRow = {
  item_id?: string | null;
  correct?: boolean | null;
  created_at?: string | null;
};

export type ParticipleMark = {
  correct: boolean;
  final: boolean;
  retry: boolean;
  tries: number;
  maxTries: number;
  withHelp: boolean;
  reason: string | null;
  hint: string | null;
  correctAnswer: string | null;
  correctSentence: string | null;
  formBox: PerfectFormBox | null;
  sayItNote: string | null;
};

export const PARTICIPLE_CARD_TYPES: readonly ParticipleCardType[];
export const PARTICIPLE_CHECK_LENGTH: number;
export const LABS_PARTICIPLE_ROUND_LENGTH: number;
export const PARTICIPLE_SESSION_GAP_MS: number;

export function buildParticipleItem(entry: ParticipleEntry, type: ParticipleCardType, index?: number, position?: number): ParticipleItem | null;
export function assignParticipleTypes(entries: ParticipleEntry[]): ParticipleCardType[];
export function participleCheckPool(week: number, weekBases: string[]): ParticipleEntry[];
export function summariseParticipleAttempts(attempts?: ParticipleAttempt[], options?: { now?: number }): ParticipleHistorySummary;
export function rankParticipleEntries(entries: ParticipleEntry[], summary: ParticipleHistorySummary): ParticipleEntry[];
export function participleAttemptsFromRows(rows: readonly ParticipleAttemptRow[] | null | undefined): ParticipleAttempt[];
export function participleCheckItems(week: number, weekBases: string[], history?: ParticipleAttempt[], options?: { now?: number }): ParticipleItem[];
export function labsParticipleItems(group?: string, offset?: number, history?: ParticipleAttempt[], options?: { now?: number }): ParticipleItem[];
export function deriveWeekParticipleBases(items: unknown[]): string[];
export function markParticipleAnswer(entry: ParticipleEntry, type: ParticipleCardType, answer: unknown, attempt?: number): ParticipleMark;
export function participleMistakeEntry(answer: unknown, correctedSentence: string | null | undefined): ParticipleEntry | null;
export function participleCardKey(base: string): string;
export function participleCardBase(card: { normalized_key?: string | null } | null | undefined): string | null;
export function isSecureParticipleCard(card: { normalized_key?: string | null; finished_at?: string | null; mastered?: boolean | null } | null | undefined): boolean;
export function secureParticipleVerbs(cards: ({ normalized_key?: string | null; finished_at?: string | null; mastered?: boolean | null } | null | undefined)[]): Set<string>;
export function participleSecurityLabel(cards: ({ normalized_key?: string | null; finished_at?: string | null; mastered?: boolean | null } | null | undefined)[]): string;
export function participleExampleShapes(entry: ParticipleEntry): { corrected: string; gap: string; choose: string; fix: string };
export function wrongParticipleForm(entry: ParticipleEntry): string;
export function participleChoiceOptions(entry: ParticipleEntry): string[];
export function participleFeedbackReason(entry: ParticipleEntry, answer: unknown): string;
export function participleSayItNote(entry: ParticipleEntry): string | null;
export function participleTense(entry: ParticipleEntry): 'past' | 'present';
