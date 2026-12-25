export const TALK_SECONDS: Readonly<{ min: number; max: number }>;
export const TALK_TARGET: string;
export function recordedSeconds(milliseconds: number): { seconds: number; label: string };
export function talkLengthHint(seconds: number): string;
