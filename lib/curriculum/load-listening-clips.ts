import 'server-only';
import type { PlayableTrial } from './listening-audio';
import { listeningClipRanges } from './listening-clips.mjs';

export type ListeningClips = Record<string, { start: number; end: number }>;

/**
 * Clip times for the language questions, read from the captions of the released
 * track. `trial` is null until the owner releases a week, so an unreleased week
 * has no clip either. Any failure means no clip, never a broken page.
 */
export async function loadListeningClips(trial: PlayableTrial | null, questionIds: string[]): Promise<ListeningClips> {
  if (!trial?.captionsUrl || !questionIds.length) return {};
  try {
    const response = await fetch(trial.captionsUrl, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3000) });
    return response.ok ? listeningClipRanges(questionIds, await response.text()) : {};
  } catch {
    return {};
  }
}
