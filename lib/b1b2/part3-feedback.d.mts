export type Part3Message = { role: 'user' | 'assistant'; content: string };
export type Part3Correction = {
  original: string;
  corrected_sentence: string;
  explanation?: string;
  error_category?: string;
  severity?: string;
};
export type Part3Feedback = {
  questionsAsked: number;
  mentionedOptions: string[];
  decisionChecked: boolean;
  partnerDisagreed: boolean;
  keyPhrases: Array<{ phrase: string; count: number }>;
  phraseLine: string;
  strength: string;
  nextStep: string;
  discourseTip: string;
  corrections: Array<{ before: string; after: string; reason: string }>;
  phrasesSelfRating: number | null;
  phrasesFirst: boolean;
};
export function buildPart3Feedback(input: {
  conversation?: Part3Message[];
  options?: string[];
  keyPhraseRating?: number | null;
  corrections?: Part3Correction[];
}): Part3Feedback;
export function isGenericPart3Fallback(reply: unknown): boolean;
export function shouldRetryPart3Fallback(input: {
  reply?: string;
  learnerTurn?: string;
  history?: Part3Message[];
}): boolean;
export function part3RetryInstruction(input: {
  learnerTurn?: string;
  options?: string[];
  history?: Part3Message[];
}): string;
export function helpfulPart3Fallback(input: {
  learnerTurn?: string;
  options?: string[];
  history?: Part3Message[];
  decisionTask?: string;
  maxWords?: number;
}): string;
export function optionPhrase(option: unknown): string;
export function optionMentioned(text: unknown, option: unknown): boolean;
export function asksForNewIdeas(text: unknown): boolean;
export function learnerProposesDecision(text: unknown): boolean;
export function optionReferenced(text: unknown, option: string, options?: string[]): boolean;
export function proposedOptions(text: unknown, options?: string[]): string[];
export function learnerExcludedOptions(input?: { history?: Part3Message[]; learnerTurn?: string; options?: string[] }): string[];
export function repeatsEarlierReply(reply: unknown, history?: Part3Message[]): boolean;
export const DEFAULT_KEY_PHRASES: string[];
export function guardPart3Better<T extends { text: string; changes: Array<{ before: string; after: string; reason?: string }> } | null | undefined>(
  wordsToBetter: T,
  options?: { unclearWords?: string[] },
): { wordsToBetter: T | null; dropped: Array<{ before: string; after: string }> };
export function decisionChecked(turns: string[], options?: string[]): boolean;
