import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { requireUploadEpochForFencedRequest } from '@/lib/b1b2/deletion-generation.mjs';
import { logAiRequest } from '@/lib/b1b2/observability';
import {
  DAILY_TTS_LIMIT,
  ELEVEN_TTS_MODEL_ID,
  IMPROVED_TTS_ENDPOINT,
  isImprovedAnswerTtsEnabled,
  madridDayStartIso,
  madridMonthStartIso,
  resolveApprovedBritishVoice,
  resolveMonthlyTtsCharLimit,
} from '@/lib/b1b2/improved-tts-config.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Streams British English TTS for a learner's saved
 * "Your answer, improved", gated behind `IMPROVED_ANSWER_TTS_ENABLED` (off by default).
 *
 * - When `IMPROVED_ANSWER_TTS_ENABLED` is unset or not `'true'`/`'1'`, returns 204
 *   immediately and the card shows "Audio coming soon." on the text alone. The
 *   browser voice is never used, so ElevenLabs is never called on the free plan.
 * - When enabled, caps new syntheses at 2 per learner per Europe/Madrid day and
 *   at `ELEVENLABS_MONTHLY_CHAR_LIMIT` (default 40,000) characters per month across
 *   all learners, logging `inputChars` to `ai_request_logs`.
 */
// Bounded, short-lived process cache: private audio never enters a public bucket.
const clips = new Map<string, { expires: number; bytes: ArrayBuffer }>();
export async function GET(req: NextRequest) { return serveAudio(req); }
export async function POST(req: NextRequest) {
  if (Number(req.headers.get('content-length')) > 8000) return new NextResponse(null, { status: 413 });
  let body;
  try { body = await req.json(); } catch { return new NextResponse(null, { status: 400 }); }
  if (typeof body?.text !== 'string' || !body.text.trim() || body.text.length > 1800)
    return new NextResponse(null, { status: 400 });
  return serveAudio(req, body.text.trim());
}
async function serveAudio(req: NextRequest, phrase?: string) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  const admin = createAdminSupabase();
  if (!supabase || !admin) {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Sign in to play audio.' }, { status: 401, headers: NO_STORE });
  }

  const searchParams = (req.nextUrl ?? new URL(req.url)).searchParams;
  const kind = searchParams.get('kind');
  const id = searchParams.get('id') ?? '';
  if (!phrase && ((kind !== 'attempt' && kind !== 'take') || !UUID.test(id))) {
    return NextResponse.json({ error: 'Invalid audio request.' }, { status: 400, headers: NO_STORE });
  }

  if (!isImprovedAnswerTtsEnabled(process.env.IMPROVED_ANSWER_TTS_ENABLED)) {
    return new NextResponse(null, {
      status: 204,
      headers: { ...NO_STORE, 'X-TTS-Disabled': '1' },
    });
  }

  try { await requireUploadEpochForFencedRequest(admin, req.headers); }
  catch (error) {
    // A stale page gets 409 (a refresh fixes it); a server problem gets 503
    // and a logged reason, so a learner is never told to refresh in vain.
    const epochFailure = (error as { code?: string })?.code === 'upload_epoch_unavailable'
      ? { status: 503, message: 'Recording is temporarily unavailable. Please try again in a few minutes.' }
      : { status: 409, message: 'Please refresh the page before playing audio.' };
    console.error('[upload-epoch]', JSON.stringify({ endpoint: '/api/speaking/improved-tts', status: epochFailure.status, reason: (error as { reason?: string })?.reason ?? 'unknown' }));
    return NextResponse.json({ error: epochFailure.message }, { status: epochFailure.status, headers: NO_STORE });
  }

  let improvedResponse = phrase ?? '';
  if (!phrase) {
    const table = kind === 'attempt' ? 'speaking_attempts' : 'week_speaking_takes';
    const { data: row, error: readErr } = await admin
      .from(table)
      .select('id,user_id,feedback')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (readErr || !row) {
      return NextResponse.json({ error: 'Attempt not found.' }, { status: 404, headers: NO_STORE });
    }

    const feedback =
      row.feedback && typeof row.feedback === 'object'
        ? (row.feedback as Record<string, unknown>)
        : {};
    // Task 30: play the fully corrected "Your words → Better" version when it
    // exists (every error fixed, the learner's own words kept); the older
    // "Your answer, improved" text is the fallback.
    const wordsToBetterText =
      feedback.wordsToBetter &&
      typeof feedback.wordsToBetter === 'object' &&
      typeof (feedback.wordsToBetter as Record<string, unknown>).text === 'string'
        ? ((feedback.wordsToBetter as Record<string, unknown>).text as string).trim()
        : '';
    improvedResponse =
      wordsToBetterText ||
      (typeof feedback.improvedResponse === 'string' ? feedback.improvedResponse.trim() : '');
    if (!improvedResponse) {
      return new NextResponse(null, { status: 204, headers: NO_STORE });
    }

  }
  const elevenKey = process.env.ELEVENLABS_API_KEY;
  if (!elevenKey) {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }

  const approvedVoice = resolveApprovedBritishVoice(process.env.ELEVENLABS_VOICE_ID);
  const clipKey = createHash('sha256').update(`${user.id}|${req.headers.get('x-fluency-data-generation')}|${approvedVoice.voiceId}|${improvedResponse}`).digest('hex');
  for (const [key, entry] of clips) if (entry.expires <= Date.now()) clips.delete(key);
  const cached = clips.get(clipKey);
  if (cached && cached.expires > Date.now()) return new NextResponse(cached.bytes, {
    headers: { ...NO_STORE, 'content-type': 'audio/mpeg' },
  });
  const { count: usedToday, error: countErr } = await admin
    .from('ai_request_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .eq('endpoint', IMPROVED_TTS_ENDPOINT)
    .eq('cache_hit', false)
    .eq('status_code', 200)
    .gte('created_at', madridDayStartIso());

  if (countErr || typeof usedToday !== 'number') {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }

  if (usedToday >= DAILY_TTS_LIMIT) {
    return NextResponse.json(
      {
        error: 'Daily voice limit reached. The improvement stays as text for now.',
        reason: 'daily_limit',
        dailyLimit: DAILY_TTS_LIMIT,
        remainingToday: 0,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          'X-TTS-Daily-Limit': String(DAILY_TTS_LIMIT),
          'X-TTS-Remaining-Day': '0',
        },
      },
    );
  }

  const textToSynthesize = improvedResponse.slice(0, 1800);
  const monthlyLimit = resolveMonthlyTtsCharLimit(process.env.ELEVENLABS_MONTHLY_CHAR_LIMIT);
  const { data: monthRows, error: monthErr } = await admin
    .from('ai_request_logs')
    .select('input_chars')
    .eq('endpoint', IMPROVED_TTS_ENDPOINT)
    .eq('cache_hit', false)
    .eq('status_code', 200)
    .gte('created_at', madridMonthStartIso());

  if (monthErr || !Array.isArray(monthRows)) {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }

  const monthlyCharsUsed = monthRows.reduce(
    (sum, item) => sum + (typeof item?.input_chars === 'number' && item.input_chars > 0 ? item.input_chars : 0),
    0,
  );
  if (monthlyCharsUsed >= monthlyLimit || monthlyCharsUsed + textToSynthesize.length > monthlyLimit) {
    return NextResponse.json(
      {
        error: 'Monthly voice character limit reached. The improvement stays as text for now.',
        reason: 'monthly_char_limit',
        monthlyCharLimit: monthlyLimit,
        monthlyCharsUsed,
      },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          'X-TTS-Monthly-Char-Limit': String(monthlyLimit),
          'X-TTS-Monthly-Chars-Used': String(monthlyCharsUsed),
        },
      },
    );
  }



  try {
    const ttsRes = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${approvedVoice.voiceId}?output_format=mp3_22050_32`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': elevenKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: textToSynthesize,
          model_id: ELEVEN_TTS_MODEL_ID,
          voice_settings: approvedVoice.voiceSettings,
        }),
      },
    );

    if (!ttsRes.ok) {
      return new NextResponse(null, { status: 204, headers: NO_STORE });
    }

    const mp3Bytes = await ttsRes.arrayBuffer();
    if (!mp3Bytes.byteLength) {
      return new NextResponse(null, { status: 204, headers: NO_STORE });
    }

    await logAiRequest(supabase, {
      endpoint: IMPROVED_TTS_ENDPOINT,
      model: ELEVEN_TTS_MODEL_ID,
      statusCode: 200,
      latencyMs: Date.now() - startedAt,
      cacheHit: false,
      inputChars: textToSynthesize.length,
    }, true);

    if (clips.size >= 100) clips.delete(clips.keys().next().value!);
    clips.set(clipKey, { bytes: mp3Bytes, expires: Date.now() + 60_000 });
    const remainingToday = Math.max(0, DAILY_TTS_LIMIT - usedToday - 1);
    const updatedMonthlyChars = monthlyCharsUsed + textToSynthesize.length;
    return new NextResponse(mp3Bytes, {
      status: 200,
      headers: {
        'content-type': 'audio/mpeg',
        ...NO_STORE,
        'X-TTS-Daily-Limit': String(DAILY_TTS_LIMIT),
        'X-TTS-Remaining-Day': String(remainingToday),
        'X-TTS-Monthly-Char-Limit': String(monthlyLimit),
        'X-TTS-Monthly-Chars-Used': String(updatedMonthlyChars),
      },
    });
  } catch {
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  }
}
