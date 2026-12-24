export type WeekSavedSpeakingItem = { id: string; label: string; href: string | null; deleted: boolean; transcript: string; createdAt: string };
export function weekSavedSpeakingItems(
  recordings: Array<{ recordingUrl: string; deleted?: boolean; source: string; kind: string; transcript: string | null; feedback: Record<string, unknown> | null; createdAt: string }>,
  limit?: number,
): WeekSavedSpeakingItem[];
