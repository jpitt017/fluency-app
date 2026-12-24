import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { createAdminSupabase } from '@/utils/supabase/admin';

/**
 * The one thing the app reads from the syllabus tables: the addresses of the
 * released Weeks 1–4 speaking clips.
 *
 * Course text comes from the content files in the repo, never from here. The
 * text in `syllabus_week_details` is an old copy (docs/CONTENT_PIPELINE.md
 * §4.0). The addresses are not in the repo: the release step writes them to
 * that table, and removes them again when a week is revoked.
 */
export type WeekAudio = {
  /** The recorded model answer. */
  modelAudioUrl: string | null;
  /** Pronunciation clips, by the exact sentence that was recorded. */
  sentenceAudio: Record<string, string>;
};

export const NO_WEEK_AUDIO: WeekAudio = { modelAudioUrl: null, sentenceAudio: {} };

/** A page never waits longer than this for the addresses. */
export const WEEK_AUDIO_TIMEOUT_MS = 2000;

const ONE_HOUR = 60 * 60;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function address(value: unknown): string | null {
  return typeof value === 'string' && /^https?:\/\//.test(value) ? value : null;
}

/** Keep the clip addresses and drop everything else in the payload. */
export function projectWeekAudio(payload: unknown): WeekAudio {
  const speaking = record(record(payload)?.speaking);
  const chunks = Array.isArray(speaking?.shadowingChunks) ? speaking.shadowingChunks : [];
  return {
    modelAudioUrl: address(speaking?.audioUrl),
    // The recorded sentence is only a label for its clip. It is matched with
    // the repo's sentence and never shown, so a clip cannot play beside a
    // sentence it does not say.
    sentenceAudio: Object.fromEntries(chunks.flatMap((item) => {
      const chunk = record(item);
      const url = address(chunk?.audioUrl);
      return url && typeof chunk?.chunk === 'string' ? [[chunk.chunk, url]] : [];
    })),
  };
}

const cachedWeekAudio = unstable_cache(
  async (weekNumber: number): Promise<WeekAudio> => {
    const admin = createAdminSupabase();
    if (!admin) throw new Error('No service-role key');
    const { data, error } = await admin.from('syllabus_week_details_safe')
      .select('payload').eq('week_number', weekNumber)
      .abortSignal(AbortSignal.timeout(WEEK_AUDIO_TIMEOUT_MS)).maybeSingle();
    // Thrown, not returned: a failed read must not be kept for an hour.
    if (error) throw new Error(error.message);
    return projectWeekAudio(data?.payload);
  },
  ['learner-week-audio-v1'],
  { revalidate: ONE_HOUR },
);

/**
 * The clip addresses for one week. Never throws: when the database is slow or
 * cannot be reached, the week has no clips and all of its text.
 *
 * Null means that this server has no service-role key (local development), so
 * the caller may ask with the learner's own client.
 *
 * One read per page, so a page that needs the clips twice waits only once.
 */
export const getCachedWeekAudio = cache(async (weekNumber: number): Promise<WeekAudio | null> => {
  if (!createAdminSupabase()) return null;
  try {
    return await cachedWeekAudio(weekNumber);
  } catch (error) {
    console.error(`[syllabus] Week ${weekNumber}: could not read the clip addresses:`, error instanceof Error ? error.message : error);
    return NO_WEEK_AUDIO;
  }
});
