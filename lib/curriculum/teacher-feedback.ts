import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingColumn } from '@/lib/b1b2/schema-compat.mjs';
import {
  feedbackAge,
  teacherFeedbackHeading,
  unseenTeacherFeedbackCount,
} from '@/lib/b1b2/teacher-feedback.mjs';

/**
 * Reading a learner's own teacher feedback (0101).
 *
 * The row is visible to the learner through `teacher feedback own read`
 * (`owner_id = auth.uid() or is_staff()`), so every query here runs on their
 * authenticated client and RLS is the boundary. Nothing about a teacher or
 * another learner is readable through it: the teacher's name is stored on the
 * row at the moment of writing.
 *
 * While the migration rolls out, `teacher_feedback` may not exist yet. That is
 * not an error: every loader reports `supported: false` and the pages simply
 * show no teacher comment, instead of throwing on a schema the deployment has
 * not reached.
 */

export type LearnerTeacherFeedback = {
  id: string;
  targetType: 'writing' | 'take' | 'attempt' | 'part3';
  /** The work this comment is about, so a page can match it to one card. */
  targetKey: string;
  kind: 'writing' | 'speaking';
  weekNumber: number | null;
  comment: string;
  teacherName: string;
  heading: string;
  createdAt: string;
  age: string;
};

type FeedbackRow = {
  id: string;
  writing_id: string | null;
  take_id: string | null;
  attempt_id: string | null;
  part3_turn_id: string | null;
  kind: string;
  week_number: number | null;
  comment: string;
  teacher_name: string;
  created_at: string;
};

const COLUMNS = 'id,writing_id,take_id,attempt_id,part3_turn_id,kind,week_number,comment,teacher_name,created_at';

function missingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = String(error.code ?? '');
  if (code === '42P01' || code === 'PGRST205') return true;
  return /could not find the table|relation .* does not exist/i.test(String(error.message ?? ''));
}

function targetOf(row: FeedbackRow): { targetType: LearnerTeacherFeedback['targetType']; id: string } | null {
  if (row.writing_id) return { targetType: 'writing', id: row.writing_id };
  if (row.take_id) return { targetType: 'take', id: row.take_id };
  if (row.attempt_id) return { targetType: 'attempt', id: row.attempt_id };
  if (row.part3_turn_id) return { targetType: 'part3', id: row.part3_turn_id };
  return null;
}

function toFeedback(row: FeedbackRow, now: Date): LearnerTeacherFeedback | null {
  const target = targetOf(row);
  if (!target) return null;
  return {
    id: row.id,
    targetType: target.targetType,
    targetKey: `${target.targetType}:${target.id}`,
    kind: row.kind === 'writing' ? 'writing' : 'speaking',
    weekNumber: typeof row.week_number === 'number' ? row.week_number : null,
    comment: row.comment,
    teacherName: row.teacher_name,
    heading: teacherFeedbackHeading(row.teacher_name),
    createdAt: row.created_at,
    age: feedbackAge(row.created_at, now),
  };
}

/**
 * Every teacher comment for one learner, newest first.
 *
 * `supported` is false on a schema without the table, so a page can tell the
 * difference between "your teacher has not commented yet" and "this deployment
 * cannot show comments yet".
 */
export async function loadTeacherFeedback(
  client: SupabaseClient | null,
  userId: string | null,
  options: { weekNumber?: number; limit?: number } = {},
): Promise<{ supported: boolean; items: LearnerTeacherFeedback[] }> {
  if (!client || !userId) return { supported: false, items: [] };
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  try {
    let query = client
      .from('teacher_feedback')
      .select(COLUMNS)
      .eq('owner_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') query = query.eq('week_number', options.weekNumber);
    const { data, error } = await query;
    if (error) {
      if (missingTable(error)) return { supported: false, items: [] };
      console.error('[teacher-feedback] Could not load feedback:', error.message);
      return { supported: false, items: [] };
    }
    const now = new Date();
    return {
      supported: true,
      items: ((data ?? []) as FeedbackRow[])
        .map((row) => toFeedback(row, now))
        .filter((item): item is LearnerTeacherFeedback => Boolean(item)),
    };
  } catch (error) {
    console.error('[teacher-feedback] Could not load feedback:', error);
    return { supported: false, items: [] };
  }
}

/**
 * The dashboard badge: comments this learner has not looked at yet.
 *
 * One marker on the profile (`teacher_feedback_seen_at`) rather than a read flag
 * per row. A missing marker column is the old schema: no badge and no error.
 */
export async function loadUnseenTeacherFeedbackCount(
  client: SupabaseClient | null,
  userId: string | null,
): Promise<number> {
  if (!client || !userId) return 0;
  const [marker, feedback] = await Promise.all([
    client.from('profiles').select('teacher_feedback_seen_at').eq('id', userId).maybeSingle(),
    client
      .from('teacher_feedback')
      .select('created_at')
      .eq('owner_id', userId)
      .order('created_at', { ascending: false })
      .limit(200),
  ]);
  if (marker.error && !isMissingColumn(marker.error)) {
    console.error('[teacher-feedback] Could not read the seen marker:', marker.error.message);
  }
  if (feedback.error) {
    if (!missingTable(feedback.error)) {
      console.error('[teacher-feedback] Could not count feedback:', feedback.error.message);
    }
    return 0;
  }
  const seenAt = (marker.data as { teacher_feedback_seen_at?: string | null } | null)?.teacher_feedback_seen_at ?? null;
  return unseenTeacherFeedbackCount(
    ((feedback.data ?? []) as { created_at: string }[]).map((row) => ({ createdAt: row.created_at })),
    seenAt,
  );
}

/** Group feedback by the piece of work it describes, for a page that lists work. */
export function feedbackForTargets(
  items: LearnerTeacherFeedback[],
  targetKeys: string[],
): Map<string, LearnerTeacherFeedback[]> {
  const wanted = new Set(targetKeys);
  const map = new Map<string, LearnerTeacherFeedback[]>();
  for (const item of items) {
    if (!wanted.has(item.targetKey)) continue;
    const list = map.get(item.targetKey) ?? [];
    list.push(item);
    map.set(item.targetKey, list);
  }
  return map;
}
