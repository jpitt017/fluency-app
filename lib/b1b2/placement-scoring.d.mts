/** The chosen option's text, or -1 for "I'm not sure". */
export type PlacementAnswer = string | -1;
export function placementAnswerText(answer: unknown, options: readonly string[]): PlacementAnswer | null;
export function scorePlacement(answers: unknown, key: readonly { options: string[]; answer: string }[]): { score: number; total: number; placement: 'foundation' | 'stage1' | 'stage2' };
export const PLACEMENT_NOT_SURE: -1;
export const PLACEMENT_NOT_SURE_LABEL: string;
