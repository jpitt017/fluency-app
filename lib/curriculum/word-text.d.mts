export type TextToken = { index: number; text: string; start: number; end: number };
export declare function textTokens(text: unknown): TextToken[];
export declare function sentenceRanges(text: unknown): { start: number; end: number; sentence: string }[];
export declare function sentenceOf(text: string, token: TextToken): string;
export declare function nameTokens(text: unknown): Set<number>;
export declare function isWord(token: TextToken | undefined): boolean;
export declare function plainWord(text: string, token: TextToken): string;
