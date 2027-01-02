type Place = { original: string; at?: number; end?: number };
export function doubtedSpeakingCorrections(
  proposed: unknown,
  kept: { original: string }[],
  transcript: string,
  options?: { weekNumber?: number | null; misheardWords?: readonly string[] },
): Place[];
export function consistentGrammarVocabularyScore(
  score: number | null,
  evidence: {
    transcript: string;
    everyCheckFinished: boolean;
    shown?: (Place & { corrected_sentence?: string; error_category?: string })[];
    doubted?: (Place & { corrected_sentence?: string; error_category?: string })[];
  },
): number | null;
