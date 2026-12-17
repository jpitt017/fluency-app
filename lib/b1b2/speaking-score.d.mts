export function wideVocabularyWords(transcript: string): string[];
export function hasWideVocabulary(transcript: string): boolean;
export function consistentGrammarVocabularyScore(score: number, evidence?: { transcript?: string; corrections?: unknown[] }): number;
