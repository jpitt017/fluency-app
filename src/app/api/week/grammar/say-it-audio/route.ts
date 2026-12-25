import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { courseAudioUrl } from '@/lib/curriculum/course-audio-address.mjs';
import { sayItAudioResponse } from '@/lib/curriculum/say-it-audio.mjs';

/** Plays one quick check's clip without saying which recording it is. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const week = details.weeks.find((entry) => String(entry.number) === searchParams.get('week'));
  const check = week?.grammar.sayItChecks.find((entry) => entry.id === searchParams.get('id'));
  const clipUrl = check && 'audioUrl' in check ? courseAudioUrl(check.audioUrl) : null;
  if (!clipUrl) return new Response(null, { status: 404 });
  return sayItAudioResponse(clipUrl, request.headers.get('range'));
}
