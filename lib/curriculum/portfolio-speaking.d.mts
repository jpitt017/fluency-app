import type { SavedRecording } from './work-storage';

export type SpeakingWorkCard = {
  id: string;
  name: string;
  tryNumber: number | null;
  weekNumber: number | null;
  createdAt: string;
  transcript: string | null;
  feedback: Record<string, unknown> | null;
  recordingUrl: string;
  /** The audio was deleted after 12 months. */
  deleted: boolean;
  /** Teacher-comment keys, such as `take:<id>`. */
  targets: string[];
  turns: { turnIndex: number | null; recordingUrl: string; transcript: string; reply: string; deleted: boolean }[];
};
export function speakingTaskName(item: Pick<SavedRecording, 'kind' | 'weekNumber' | 'source' | 'feedback'>): string;
export function speakingWorkCards(recordings: SavedRecording[]): SpeakingWorkCard[];
export function firstTalkCard(cards: SpeakingWorkCard[]): SpeakingWorkCard | null;
export function savedSpeakingFeedback(feedback: Record<string, unknown> | null | undefined): {
  fixes: { before: string; after: string; reason: string }[];
  better: string;
  sounds: { word: string; sentence: string }[];
  grammar: { form: string; used: boolean; quote: string; tried: string }[];
  grammarTip: string;
};
export function savedSpeakingSummary(feedback: Record<string, unknown> | null | undefined, turns?: { transcript?: string | null }[]): string;
export function hasSavedSpeakingFeedback(feedback: Record<string, unknown> | null | undefined, turns?: { transcript?: string | null }[]): boolean;
export function oneLineSpeakingFeedback(feedback: Record<string, unknown> | null | undefined, turns?: { transcript?: string | null }[]): string;
