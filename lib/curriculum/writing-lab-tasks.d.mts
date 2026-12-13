export type WritingLabTask = {
  id: string;
  block: number;
  type: string;
  reader: string;
  purpose: string;
  prompt: string;
  wordRange: [number, number];
  plan: { whatToSay: string; starter: string; example?: string }[];
  targetWords: string[];
  grammarToTry: string[];
};
export const WRITING_TYPES: string[];
export function writingBlock(week: number): number | null;
export function writingLabTasksForWeek(week: number): WritingLabTask[];
export function defaultWritingLabTaskId(week: number, hasWeeklyTask: boolean): string | null;
export function defaultWritingLabTask(week: number, hasWeeklyTask: boolean): WritingLabTask | null;
export function writingLabModel(id: string, week: number): string | null;
