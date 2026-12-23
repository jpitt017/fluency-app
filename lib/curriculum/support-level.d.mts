export type SupportLevel = 'full' | 'help' | 'points' | 'prompt';
export const SUPPORT_LEVELS: SupportLevel[];
export function defaultSupportLevel(weekNumber: number): SupportLevel;
export function supportLevelForWeek(weekNumber: number, authored?: unknown): SupportLevel;
export function writingStartersPerParagraph(level: SupportLevel): number;
export function speakingStarterMode(level: SupportLevel): 'shown' | 'behind-help' | 'hidden';
export function showsPlanPoints(level: SupportLevel): boolean;
export function supportLevelProblems(input: { week: number; level?: unknown; speakingStarters?: number[]; writingStarters?: number[] }): string[];
