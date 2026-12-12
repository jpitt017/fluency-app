export type GrammarBrief = {
  grammarPoints: string[];
  structures: string[];
  routePhrases: string[];
  keyPhrases: string[];
  instruction: string;
  text: string;
};
export type GrammarCandidate = { kind: string; phrase: string };
export function weekGrammarCheckPrompt(brief: GrammarBrief | null, candidates?: GrammarCandidate[]): string;
export function mergeGrammarCorrections<T>(first?: T[], extra?: T[]): T[];
