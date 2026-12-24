import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { loadPortfolio } from '@/lib/curriculum/work-storage';

export async function GET() {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      console.error('[portfolio] database client is not configured');
      return NextResponse.json({ error: 'We could not load your work. Please try again.' }, { status: 503 });
    }
    const cookieStore = await cookies();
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
    if (authError || !user) {
      if (authError) console.error('[portfolio] Could not authenticate:', authError);
      return NextResponse.json({ error: 'Sign in to see your work.' }, { status: 401 });
    }

    // Both sources of speaking, and every submitted writing, through the shared
    // loader: weekly takes and Labs attempts, from all weeks, own rows only.
    const { writing, recordings } = await loadPortfolio(supabase, user.id, 100);

    return NextResponse.json({
      speaking: recordings.map((item) => ({
        id: `${item.kind}:${item.recordingUrl}`,
        transcript: item.transcript,
        feedback: item.feedback,
        recordingUrl: item.recordingUrl || null,
        recordingDeleted: item.deleted === true,
        weekNumber: item.weekNumber,
        source: item.source,
        created_at: item.createdAt,
      })),
      writing: writing.map((item) => ({
        id: item.id,
        body: item.body,
        word_count: item.wordCount,
        week_number: item.weekNumber,
        source: item.source,
        feedback: item.feedback,
        created_at: item.createdAt,
      })),
    });
  } catch (error) {
    console.error('[portfolio] Could not load work:', error);
    return NextResponse.json({ error: 'We could not load your work. Please try again.' }, { status: 500 });
  }
}
