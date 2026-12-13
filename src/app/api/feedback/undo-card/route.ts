import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';

const schema = z.object({ cardId: z.string().uuid() }).strict();

/**
 * Put a Review card back after "This feedback looks wrong" hid it
 * (task 37 · F5). A card is restored only when this learner's own report row
 * carries the marker this flow wrote, so the Undo cannot unhide a card that
 * was hidden some other way (for example by "Report this card").
 */
export async function POST(req: NextRequest) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to undo this change.' }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'We could not find that card.' }, { status: 400 });
  const { cardId } = parsed.data;
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Reports are unavailable right now.' }, { status: 503 });

  const { data: markers, error: markerErr } = await admin
    .from('issue_reports')
    .select('id')
    .eq('user_id', user.id)
    .like('message', `%Hidden review card: ${cardId}%`)
    .limit(1);
  if (markerErr) return NextResponse.json({ error: 'We could not find that card.' }, { status: 503 });
  if (!markers || markers.length === 0) return NextResponse.json({ error: 'We could not find that card.' }, { status: 404 });

  const { data: restored, error: restoreErr } = await admin
    .from('error_review_cards')
    .update({ suspended: false })
    .eq('id', cardId)
    .eq('user_id', user.id)
    .eq('suspended', true)
    .select('id');
  if (restoreErr) return NextResponse.json({ error: 'We could not put the card back. Please try again.' }, { status: 503 });
  return NextResponse.json({ ok: true, restored: Array.isArray(restored) && restored.length === 1 }, { status: 200 });
}
