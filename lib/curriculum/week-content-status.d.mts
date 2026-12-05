export type WeekContentStatus = 'ready' | 'pilot' | 'draft';
export function getWeekContentStatus(week: number): WeekContentStatus;
export function isReadyWeek(week: number): boolean;
export function isLearnerVisibleWeek(week: number): boolean;
export function isStaffRole(role: string | null | undefined): boolean;
export function canViewWeek(role: string | null | undefined, week: number): boolean;
export function firstLearnerVisibleWeek(): number;
export function lastLearnerVisibleWeek(): number;
export function clampToLearnerVisibleWeek(week: number): number;
/** @deprecated Use firstLearnerVisibleWeek. */
export function firstReadyWeek(): number;
/** @deprecated Use lastLearnerVisibleWeek. */
export function lastReadyWeek(): number;
/** @deprecated Use clampToLearnerVisibleWeek. */
export function clampToReadyWeek(week: number): number;
