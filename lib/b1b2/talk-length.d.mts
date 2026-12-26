export type TalkLength = Readonly<{ from: number; min: number; max: number; text: string; before: string; timer: string }>;
export function talkLength(week?: number | null): TalkLength;
export function talkTarget(week?: number | null): string;
export function recordedSeconds(milliseconds: number): { seconds: number; label: string };
export function talkLengthHint(seconds: number, week?: number | null): string;
export function talkPartLabel(week?: number | null): string;
