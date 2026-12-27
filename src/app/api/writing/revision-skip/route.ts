import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { skipReasonError, SKIP_COUNTED_AS, SKIP_REASON_MAX } from '@/lib/b1b2/writing-revision.mjs';

const NO_STORE = { 'cache-control': 'private, no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The learner skips the second draft after Draft 1 and gives a reason. The
 * task still counts as complete, marked "with help".
 *
 * No schema change: the reason is stored on the first draft's own row, in its
 * existing `feedback` JSON. The learner is first checked to own that row (RLS
 * read), then the update uses the server client scoped to the same user id.
 */
export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ ok: false, reason: 'signed-out' }, { status: 401, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => ({}))) as { submissionId?: unknown; reason?: unknown };
  const submissionId = typeof body.submissionId === 'string' ? body.submissionId : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, SKIP_REASON_MAX + 1) : '';
  if (!UUID.test(submissionId)) {
    return NextResponse.json({ ok: false, reason: 'bad-request' }, { status: 400, headers: NO_STORE });
  }
  const problem = skipReasonError(reason);
  if (problem) {
    return NextResponse.json({ ok: false, reason: 'bad-reason', message: problem }, { status: 400, headers: NO_STORE });
  }

  const { data: row, error: readError } = await supabase
    .from('writing_submissions')
    .select('id, feedback, week_number')
    .eq('id', submissionId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (readError || !row) {
    return NextResponse.json({ ok: false, reason: 'not-found' }, { status: 404, headers: NO_STORE });
  }
  // Skipping completes the week's task, so the week has to be open. Free writing
  // has no week. Draft 1 itself is not changed by a refusal.
  if (typeof row.week_number === 'number') {
    const access = await checkWeekOpen({ client: supabase, userId: user.id, week: row.week_number });
    if (!access.ok) {
      return NextResponse.json({ ok: false, reason: 'week-closed', message: access.error }, { status: access.status, headers: NO_STORE });
    }
  }

  const admin = createAdminSupabase();
  if (!admin) {
    return NextResponse.json({ ok: false, reason: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
  const existing = row.feedback && typeof row.feedback === 'object' ? (row.feedback as Record<string, unknown>) : {};
  const { error: writeError } = await admin
    .from('writing_submissions')
    .update({
      feedback: {
        ...existing,
        revisionSkip: { reason, countedAs: SKIP_COUNTED_AS, skippedAt: new Date().toISOString() },
      },
    })
    .eq('id', submissionId)
    .eq('user_id', user.id);
  if (writeError) {
    console.error('[writing] Could not record the skipped second draft:', writeError.message);
    return NextResponse.json({ ok: false, reason: 'failed' }, { status: 500, headers: NO_STORE });
  }
  return NextResponse.json({ ok: true, countedAs: SKIP_COUNTED_AS }, { headers: NO_STORE });
}
