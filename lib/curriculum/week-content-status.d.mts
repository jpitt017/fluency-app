export type WeekContentStatus = 'ready' | 'draft';
export function getWeekContentStatus(week: number): WeekContentStatus;
export function isReadyWeek(week: number): boolean;
export function isStaffRole(role: string | null | undefined): boolean;
export function canViewWeek(role: string | null | undefined, week: number): boolean;
export function firstReadyWeek(): number;
export function lastReadyWeek(): number;
export function clampToReadyWeek(week: number): number;
