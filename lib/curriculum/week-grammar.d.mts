export type WeekGrammarBrief = {
  week: number;
  grammarPoints: string[];
  structures: string[];
  routePhrases: string[];
  keyPhrases: string[];
  instruction: string;
  text: string;
};
export function weekGrammarStructures(weekNumber: number): string[];
export function routePhrases(weekNumber: number): string[];
export function keyPhrases(weekNumber: number): string[];
export function weekGrammarBrief(weekNumber: number | null | undefined): WeekGrammarBrief | null;
export function weekPhraseList(weekNumber: number | null | undefined): string[];
