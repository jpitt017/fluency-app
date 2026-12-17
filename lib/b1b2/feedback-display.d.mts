export type DisplayFix = { before: string; after: string; reason?: string };
export declare function normaliseFixText(value: unknown): string;
export declare function dedupeFixes<T extends { before?: string; after?: string }>(fixes?: T[]): T[];
export declare function fixCountText(count: number): string;
export declare function minimalFixDisplay(before: unknown, after: unknown, transcript?: string): { before: string; after: string };
export declare function isGoodExplanation(text: unknown): boolean;
export declare function normaliseExplanation(text: unknown): string;
export declare function weekGrammarNextStep(weekGrammar?: string | null, fix?: { after?: string } | null): string;
export declare function distinctNextStep(options?: {
  modelNextStep?: string;
  fixes?: DisplayFix[];
  tips?: string[];
  weekGrammar?: string;
  alternativeAfter?: string;
}): string;
export declare function explanationMatchesFix(explanation: string, before: string, after: string): boolean;
export declare function plainFixExplanation(before: string, after: string): string;
export declare function explanationForFix(explanation: string, before: string, after: string): string;
export declare function scoreWord(score: number): 'excellent' | 'good' | 'okay' | 'needs work';
