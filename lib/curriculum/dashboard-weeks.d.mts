export const MAX_OPENED_WEEKS: number;
export function openedLearnerWeeks(currentWeek: number, limit?: number): number[];
export function parseRequestedWeek(value: string | string[] | undefined): number | null;
export function dashboardWeekFor(input: {
  role: string | null | undefined;
  signedIn: boolean;
  requestedWeek: number | null;
  currentWeek: number;
}): number;
export function weekNotOpenText(param: unknown): string;
