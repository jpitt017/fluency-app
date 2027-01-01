export function wideVocabularyWords(transcript: string): string[];
export function hasWideVocabulary(transcript: string): boolean;
export function consistentGrammarVocabularyScore(
  score: number | null,
  evidence?: { transcript?: string; corrections?: unknown[]; everyCheckFinished?: boolean },
): number | null;
