type Place = { original: string; at?: number; end?: number };
export function sentenceRanges(text: string): { start: number; end: number }[];
export function sentencesWithMistakes(text: string, mistakes: Place[]): { wrong: number; total: number };
export function consistentWritingLanguageScore(score: number | null, evidence: {
  text: string;
  wordCount: number;
  everyCheckFinished: boolean;
  shown: Place[];
  doubted: Place[];
  refused: (Place & { reason: string; corrected?: string })[];
  possibleMistake: boolean;
  knownErrorLeft: boolean;
  highest: number;
}): number | null;
