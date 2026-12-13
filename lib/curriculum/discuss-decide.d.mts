export const PART3_OPTION_COUNT: number;
export type DiscussAndDecideSet = {
  topic: string;
  options: string[];
  decisionTask: string;
  openingLine: string;
};
export type LabDiscussionSet = DiscussAndDecideSet & { id: string; week: number };
export function validDiscussAndDecide(value: unknown): DiscussAndDecideSet | null;
/** Historic theme-based fallback; kept stable for week-page consumers. */
export function discussAndDecideForWeek(week: { number?: number; theme?: string } | null | undefined): DiscussAndDecideSet | null;
/** Concrete Task 36 scenario for /labs. */
export function labDiscussAndDecideForWeek(week: number | { number?: number; week?: number } | null | undefined): DiscussAndDecideSet | null;
export function discussAndDecidePool(unlockedWeeks: number[], currentWeek?: number): LabDiscussionSet[];
