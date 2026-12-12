export type GrammarBrief = {
  grammarPoints: string[];
  structures: string[];
  routePhrases: string[];
  keyPhrases: string[];
  instruction: string;
  text: string;
};
export function weekGrammarCheckPrompt(brief: GrammarBrief | null): string;
export function mergeGrammarCorrections<T>(first?: T[], extra?: T[]): T[];
