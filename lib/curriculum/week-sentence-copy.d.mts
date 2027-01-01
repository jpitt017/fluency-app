export function sentenceWords(value: unknown): string;
export function sameSentenceWords(first: unknown, second: unknown): boolean;
export function copiesExample(answer: string, examples: string[]): boolean;
export function grammarSentenceCount(answer: string): number;
export type SentenceCountRange = { min: number; max: number };
export function isSentenceCountValid(count: number, range: SentenceCountRange | null | undefined): boolean;
export function sentenceCountLabel(range: SentenceCountRange | null | undefined): string;
export function sentenceCountMessage(range: SentenceCountRange | null | undefined, count?: number): string;
export function hasUnfilledStarter(answer: string): boolean;
