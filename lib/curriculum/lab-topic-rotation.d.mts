export const LAB_TOPIC_RECENT_KEY: string;
export const LAB_DISCUSSION_RECENT_KEY: string;
export const RECENT_LIMIT: number;
export function parseRecentIds(raw: string | null | undefined): string[];
export function pushRecentId(recentIds: string[], id: string, limit?: number): string[];
export function nextItemId<T extends { id: string }>(items: T[], currentId: string, recentIds: string[]): string | null;
export function labConversationFor<T extends { turns: unknown[]; turnsUsed: number; finished: boolean }>(input: {
  week: number;
  isOpeningTopic: boolean;
  saved: T | null | undefined;
  turnsUsedForWeek: number | undefined;
}): { conversation: { turns: T['turns']; turnsUsed: number; finished: boolean }; historyHidden: boolean };
