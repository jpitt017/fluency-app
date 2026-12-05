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

export function buildParticipleItem(entry: ParticipleEntry, type: ParticipleCardType, index?: number): ParticipleItem | null;
export function participleCheckItems(week: number, weekBases: string[]): ParticipleItem[];
export function labsParticipleItems(group?: string, offset?: number): ParticipleItem[];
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
