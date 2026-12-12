export type WeekGrammarCandidate = {
  kind: string;
  span: string;
  start: number;
  end: number;
};
export function findWeekGrammarCandidates(text: string, weekNumber?: number | null, structures?: string[]): WeekGrammarCandidate[];
export function candidateChecklist(candidates: WeekGrammarCandidate[]): { kind: string; phrase: string }[];
