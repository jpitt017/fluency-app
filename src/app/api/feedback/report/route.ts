import { NextRequest, NextResponse } from 'next/server';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { readDeletionGeneration } from '@/lib/b1b2/deletion-generation.mjs';
import { freshRecordingKeyId } from '@/lib/b1b2/recording-key.mjs';
import { sendIssueAlert } from '@/lib/issues/email';
import { hideRelatedReviewCards, selectedFeedbackEdit } from '@/lib/b1b2/feedback-report.mjs';

const schema = z.object({ kind: z.enum(['writing', 'attempt', 'take']), feedbackId: z.string().uuid(), editIndex: z.number().int().min(0).max(99) }).strict();
const table = { writing: 'writing_submissions', attempt: 'speaking_attempts', take: 'week_speaking_takes' } as const;

/** Store only the owned feedback identifier and one saved edit. */
export async function POST(req: NextRequest) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return NextResponse.json({ error: 'Sign in to report feedback.' }, { status: 401 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choose a saved change.' }, { status: 400 });
  const { kind, feedbackId, editIndex } = parsed.data;
  const { data: row, error } = await client.from(table[kind]).select(kind === 'writing' ? 'corrections' : 'feedback').eq('id', feedbackId).eq('user_id', user.id).maybeSingle();
  if (error || !row) return NextResponse.json({ error: 'We could not find this feedback.' }, { status: 404 });
  const edit = selectedFeedbackEdit(kind, row, editIndex);
  if (!edit) return NextResponse.json({ error: 'We could not find this change.' }, { status: 404 });
  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Reports are unavailable right now.' }, { status: 503 });

  // Task 37 · F5: the related Review card goes with the report. Hidden first,
  // so the report row below can carry the Undo marker; if the report then
  // fails to save, the cards are put straight back.
  let hiddenCardIds: string[] = [];
  try {
    hiddenCardIds = await hideRelatedReviewCards(admin, { userId: user.id, feedbackId, edit });
  } catch {
    // A report must still be possible when the card lookup fails.
    hiddenCardIds = [];
  }

  try {
    const generation = await readDeletionGeneration(admin, user.id, req.headers);
    const id = await freshRecordingKeyId(admin, generation);
    const message = [
      `[Reported feedback]`,
      `Feedback type: ${kind}`,
      `Feedback ID: ${feedbackId}`,
      `Edit: ${JSON.stringify(edit)}`,
      ...hiddenCardIds.map((cardId) => `Hidden review card: ${cardId}`),
    ].join('\n');
    const result = await admin.from('issue_reports').insert({ id, user_id: user.id, type: 'feedback', status: 'New',
      message, page_url: '/feedback', ...(generation ? { data_deletion_generation: generation } : {}) });
    if (result.error) throw new Error('Report not saved');
    await sendIssueAlert(admin, id);
    return NextResponse.json({ ok: true, hiddenCardIds }, { status: 201 });
  } catch {
    if (hiddenCardIds.length) {
      // No report row means no Undo marker: put the cards back immediately.
      await admin.from('error_review_cards').update({ suspended: false }).in('id', hiddenCardIds).eq('user_id', user.id);
    }
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }
}
