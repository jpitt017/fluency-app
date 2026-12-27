import { weekDetails as details } from '@/lib/curriculum/content/week-details.mjs';
import { courseAudioUrl } from '@/lib/curriculum/course-audio-address.mjs';
import { sayItAudioResponse } from '@/lib/curriculum/say-it-audio.mjs';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { createServerSupabase } from '@/utils/supabase/server';

/**
 * Plays one quick check's clip without saying which recording it is. It is the
 * sound of a grammar page, and every published week's page is open to everyone,
 * so the week only has to be published. Marking the answer needs an open week.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const number = Number(searchParams.get('week'));
  let access = await checkWeekOpen({ client: null, userId: null, week: number, practice: true });
  const isPublished = access.ok;
  if (!isPublished) {
    // Not published: only a teacher or an admin may still hear it.
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    access = await checkWeekOpen({ client, userId: user?.id, week: number, practice: true });
  }
  if (!access.ok) return Response.json({ error: access.error }, { status: access.status, headers: { 'Cache-Control': 'no-store' } });
  const week = details.weeks.find((entry) => String(entry.number) === searchParams.get('week'));
  const check = week?.grammar.sayItChecks.find((entry) => entry.id === searchParams.get('id'));
  const clipUrl = check && 'audioUrl' in check ? courseAudioUrl(check.audioUrl) : null;
  if (!clipUrl) return new Response(null, { status: 404 });
  const response = await sayItAudioResponse(clipUrl, request.headers.get('range'));
  if (!isPublished) response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
