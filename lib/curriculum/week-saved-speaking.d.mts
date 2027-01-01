import type { SavedRecording } from './work-storage';

export type WeekSavedSpeakingItem = {
  id: string;
  label: string;
  href: string | null;
  deleted: boolean;
  transcript: string;
  createdAt: string;
  /** Null when there is nothing to show, or when another row of the discussion shows it. */
  feedback: Record<string, unknown> | null;
  /** The saved turns of this discussion. Empty for the other parts. */
  turns: { transcript: string }[];
};
export function weekSavedSpeakingItems(recordings: SavedRecording[], limit?: number): WeekSavedSpeakingItem[];
