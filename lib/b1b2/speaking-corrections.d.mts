export type CorrectionLike = {
  original: string;
  corrected_sentence: string;
  explanation?: string;
  error_category?: string;
  other_label?: string;
  severity?: string;
};
export type CorrectionChange = {
  before: string;
  after: string;
  reason: string;
  category?: string;
};
export type ApplyResult = {
  text: string | null;
  changes: CorrectionChange[];
  missing: string[];
};
export type TryTwoFix = { before: string; after: string; reason: string };
export type UsedFix = { before: string; after: string; reason: string; used: boolean | null };
export declare function correctionSpanCount(text: string, span: string): number;
export declare function applyAllCorrections(
  transcript: string,
  corrections: CorrectionLike[],
): ApplyResult;
export declare function rankTryTwoFixes(
  corrections: CorrectionLike[],
  options?: { weekGrammar?: string | null; limit?: number },
): TryTwoFix[];
export declare function detectUsedFixes(
  retryTranscript: string,
  fixes: Array<{ before?: string; after?: string; reason?: string }>,
): UsedFix[];
export declare function transcriptSentences(text: string): string[];
export declare function pickRerecordSentence(
  transcript: string,
  fixes?: Array<{ before?: string }>,
): string | null;
