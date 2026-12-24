import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import {
  PART3_BUCKET,
  PART3_SIGNED_URL_SECONDS,
  parsePart3TurnPath,
} from '@/lib/b1b2/speaking-part3.mjs';
import { RECORDING_DELETED_MESSAGE, isRecordingDeleted } from '@/lib/b1b2/recording-retention.mjs';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'cache-control': 'private, no-store, max-age=0' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function error(status: number, message: string) { return NextResponse.json({ error: message }, { status, headers: NO_STORE }); }

/** Authorise every Part 3 turn playback and mint a private 60-second URL, including for staff. */
export async function GET(_request: Request, { params }: { params: Promise<{ turnId: string }> }) {
  try {
    const { turnId } = await params;
    if (!UUID.test(turnId)) return error(404, 'Recording not found.');
    const supabase = await createServerSupabase();
    if (!supabase) return error(503, 'Playback is temporarily unavailable.');
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return error(401, 'Sign in required.');
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
    const isStaff = profile?.role === 'teacher' || profile?.role === 'admin';
    const readClient = isStaff ? (createAdminSupabase() ?? supabase) : supabase;
    let query = readClient.from('speaking_part3_turns')
      .select('id,user_id,week_number,turn_index,recording_path,status,created_at')
      .eq('id', turnId.toLowerCase());
    if (!isStaff) query = query.eq('user_id', user.id);
    const { data: turn, error: queryError } = await query.maybeSingle();
    if (queryError || !turn || turn.status !== 'ready') return error(404, 'Recording not found.');
    const parsed = parsePart3TurnPath(turn.recording_path);
    if (!parsed || parsed.userId !== turn.user_id || parsed.weekNumber !== Number(turn.week_number)
      || parsed.turnId !== turn.id) return error(404, 'Recording not found.');
    if (await isRecordingDeleted(readClient, { path: turn.recording_path, createdAt: turn.created_at })) return error(410, RECORDING_DELETED_MESSAGE);
    const { data: signed, error: signError } = await readClient.storage
      .from(PART3_BUCKET)
      .createSignedUrl(turn.recording_path, PART3_SIGNED_URL_SECONDS);
    if (signError || !signed?.signedUrl) return error(404, 'Recording not found.');
    return new Response(null, { status: 302, headers: { ...NO_STORE, location: signed.signedUrl } });
  } catch (cause) {
    console.error('[speaking-part3] playback failed:', cause);
    return error(500, 'Unable to load recording.');
  }
}
