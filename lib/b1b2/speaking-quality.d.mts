import type { CorrectionLike } from './speaking-corrections.mjs';
export function cleanSpokenVersion(text: string): string;
export function hasObviousLeftoverError(text: string): boolean;
export function speakingCorrectionDropReason(item: CorrectionLike, transcript: string, weekNumber?: number | null): string | null;
export function minimalSpeakingCorrection(item: CorrectionLike, transcript: string, weekNumber?: number | null): boolean;
export function diagnoseSpeakingCorrections(transcript: string, candidates: CorrectionLike[], weekNumber?: number | null): { proposed: number; kept: number; dropped: number; droppedByReason: Record<string, number> };
export function obviousSpeakingCorrections(transcript: string, options?: { weekNumber?: number | null; question?: string | null }): CorrectionLike[];
export function checkedSpeakingCorrections<T extends CorrectionLike>(transcript: string, candidates: T[], options?: { weekNumber?: number | null; question?: string | null; misheardWords?: readonly string[] }): T[];
export function speakingChecklist(transcript: string, forms?: string[]): Array<{ form: string; used: boolean; quote?: string }>;
export function unusedSpeakingNextStep(candidate: string, transcript: string): string;
export function targetGrammarChecklist(transcript: string, grammar?: string | null, weekNumber?: number | null, corrections?: Array<{ original: string; corrected_sentence: string }>): Array<{ form: string; used: boolean; quote?: string; tried?: string }>;
export function specificSpeakingComment(comment: string, transcript: string, options?: { corrections?: Array<{ original?: string; before?: string }>; triedForms?: string[] }): boolean;
export function deterministicVerifiedPositive(
  text: string,
  options?: { keyPhrases?: Array<string | { phrase?: string; written?: string }>; corrections?: Array<{ original?: string; before?: string }> }
): string;
export function fixedSentenceFor(transcript: string, fix: { original: string; corrected_sentence: string }, corrections?: Array<{ original: string; corrected_sentence: string }>): string;
export function strayCapitalWords(text: string): Array<{ word: string; index: number }>;
export function lowerStrayCapitals(text: string): string;
export function caseOrPunctuationOnly(before: string, after: string): boolean;
