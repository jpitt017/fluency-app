export function soundsLike(said: string, other: string): boolean;
export function withUnclearWordsKept(original: string, corrected: string, unclear?: readonly string[], options?: { preceding?: string; following?: string; wholeAnswer?: boolean }): { text: string; words: string[] };
export function completesFragment(before: string, after: string, context?: string): boolean;
export function losesWentTo(before: string, after: string, context?: string): boolean;
