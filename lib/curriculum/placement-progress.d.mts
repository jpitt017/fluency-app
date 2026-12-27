export const PLACEMENT_PROGRESS_PREFIX: string;
export function placementProgressKey(learnerId: string | null | undefined): string;
export function placementQuestionSet(questions: readonly { id: string | number }[]): string;
export function serialisePlacementProgress(questionSet: string, answers: readonly (string | number)[], writing?: string): string;
export function readPlacementProgress(raw: string | null, questionSet: string, total: number): { answers: (string | number)[]; writing: string } | null;
export const PLACEMENT_LEVELS: Record<'foundation' | 'stage1' | 'stage2', { level: string; canDo: string }>;
export function savedLevelTestResult(placementResult: { band?: unknown } | null | undefined): string | null;
