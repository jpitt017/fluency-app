export type WeekSavedSpeakingItem = { id: string; label: string; href: string | null; transcript: string; createdAt: string };
export function weekSavedSpeakingItems(
  recordings: Array<{ recordingUrl: string; source: string; kind: string; transcript: string | null; feedback: Record<string, unknown> | null; createdAt: string }>,
  limit?: number,
): WeekSavedSpeakingItem[];
