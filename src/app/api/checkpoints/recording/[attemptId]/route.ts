import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { RECORDING_DELETED_MESSAGE, isRecordingDeleted } from '@/lib/b1b2/recording-retention.mjs';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0' };

export async function GET(_request: Request, { params }: { params: Promise<{ attemptId: string }> }) {
  try {
    const { attemptId } = await params;
    const cookieStore = await cookies();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503, headers: NO_STORE });
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (items) => {
          try {
            items.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            /* Read-only request context */
          }
        },
      },
    });
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });

    const { data: attempt, error } = await supabase
      .from('speaking_attempts')
      .select('audio_path,created_at')
      .eq('id', attemptId)
      .eq('user_id', user.id)
      .single();

    if (error || !attempt?.audio_path || !attempt.audio_path.startsWith(`${user.id}/`)) {
      return NextResponse.json({ error: 'Recording not found.' }, { status: 404, headers: NO_STORE });
    }
    if (await isRecordingDeleted(supabase, { path: attempt.audio_path, createdAt: attempt.created_at })) {
      return NextResponse.json({ error: RECORDING_DELETED_MESSAGE }, { status: 410, headers: NO_STORE });
    }
    const { data: signed, error: signError } = await supabase.storage
      .from('speaking-recordings')
      .createSignedUrl(attempt.audio_path, 60);
    if (signError || !signed?.signedUrl) {
      return NextResponse.json({ error: 'Unable to access recording.' }, { status: 404, headers: NO_STORE });
    }
    return NextResponse.redirect(signed.signedUrl, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: 'Unable to load recording.' }, { status: 500, headers: NO_STORE });
  }
}
