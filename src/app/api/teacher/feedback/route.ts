import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import {
  isFeedbackTarget,
  normalizeTeacherComment,
  normalizeTeacherMistakes,
} from '@/lib/b1b2/teacher-feedback.mjs';

const TARGET_PARAM: Record<string, string> = {
  writing: 'writing',
  take: 'take',
  attempt: 'attempt',
  part3: 'part3',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A teacher's comment on one piece of learner work (0101).
 *
 * The write goes through `teacher_add_feedback()`, which is staff-gated in the
 * database and derives the learner from the target row rather than from
 * anything this request says. So the only things checked here are the ones a
 * teacher would want explained before a round trip: a real target, a comment
 * inside the limit, and at most two ticked mistakes.
 */
export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase is not configured' }, { status: 500 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });

  const body = (await request.json().catch(() => null)) as {
    targetType?: string;
    targetId?: string;
    comment?: string;
    mistakes?: unknown;
  } | null;

  if (!body || !isFeedbackTarget(body.targetType)) {
    return NextResponse.json(
      { error: 'targetType must be writing, take, attempt, or part3' },
      { status: 400 },
    );
  }
  if (typeof body.targetId !== 'string' || !UUID.test(body.targetId)) {
    return NextResponse.json({ error: 'A valid targetId is required' }, { status: 400 });
  }

  const comment = normalizeTeacherComment(body.comment);
  if (!comment.ok) return NextResponse.json({ error: comment.error }, { status: 400 });

  const mistakes = normalizeTeacherMistakes(body.mistakes);
  if (!mistakes.ok) return NextResponse.json({ error: mistakes.error }, { status: 400 });

  const { data, error } = await supabase.rpc('teacher_add_feedback', {
    p_target_kind: TARGET_PARAM[body.targetType],
    p_target_id: body.targetId,
    p_comment: comment.comment,
    p_mistakes: mistakes.mistakes,
  });

  if (error) {
    // 42501 is the staff gate, P0002 a target that is not this learner's work,
    // 22023 a value the database refuses (it re-checks the comment cap).
    const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 400;
    if (status === 400) {
      console.error('teacher_add_feedback rejected the write:', error.message);
    }
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ ok: true, feedback: data });
}
