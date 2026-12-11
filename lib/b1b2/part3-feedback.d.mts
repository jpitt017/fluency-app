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
  optionsIntroduced: number;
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
}): string;
export const DEFAULT_KEY_PHRASES: string[];
