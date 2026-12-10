import type { CorrectionLike } from './speaking-corrections.mjs';
export function cleanSpokenVersion(text: string): string;
export function minimalSpeakingCorrection(item: CorrectionLike, transcript: string): boolean;
export function obviousSpeakingCorrections(transcript: string): CorrectionLike[];
export function checkedSpeakingCorrections<T extends CorrectionLike>(transcript: string, candidates: T[]): T[];
export function speakingChecklist(transcript: string, forms?: string[]): Array<{ form: string; used: boolean; quote?: string }>;
export function unusedSpeakingNextStep(candidate: string, transcript: string): string;
export function targetGrammarChecklist(transcript: string, grammar?: string | null, weekNumber?: number | null): Array<{ form: string; used: boolean; quote?: string }>;
export function specificSpeakingComment(comment: string, transcript: string): boolean;
