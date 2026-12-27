import { NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { saveDraft } from '@/lib/curriculum/work-storage';
import { isSyllabusWeek } from '@/lib/curriculum/week-done.mjs';
import { explicitEpochWasReplaced } from '@/lib/b1b2/deletion-generation.mjs';
import { DATA_DELETED_ELSEWHERE, DATA_DELETED_ELSEWHERE_MESSAGE } from '@/lib/b1b2/data-deleted-elsewhere.mjs';

const MAX_DRAFT_CHARS = 6000;
const NO_STORE = { 'cache-control': 'private, no-store' };

type Body = {
  weekNumber?: unknown;
  source?: unknown;
  text?: unknown;
  planNotes?: unknown;
};

const SOURCES = new Set(['week', 'labs', 'free', 'lesson']);

/**
 * Autosave one writing draft to the learner's account.
 *
 * The browser also keeps a copy in localStorage, but only as an offline backup:
 * this route is the source of truth, so the same draft comes back on another
 * device and after signing in. The response says what happened so the page can
 * show "Saved ✓ (time)" or "Not saved yet — check your connection".
 *
 * Signed-out callers get 401 rather than a silent success: the page keeps its
 * localStorage copy and retries once the learner signs in.
 *
 * There is no week check here, on purpose: a draft is not submitted, counted or
 * sent to the AI, and refusing it could lose the learner's text.
 */
export async function POST(request: Request) {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return NextResponse.json({ saved: false, reason: 'unavailable' }, { status: 503, headers: NO_STORE });
  }
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ saved: false, reason: 'signed-out' }, { status: 401, headers: NO_STORE });
  }

  // A page from before "Delete my learning data" on another device must not
  // re-create the deleted draft from its open editor or local backup.
  if (await explicitEpochWasReplaced(supabase, user.id, request.headers)) {
    return NextResponse.json(
      { saved: false, reason: 'data-deleted', code: DATA_DELETED_ELSEWHERE, error: DATA_DELETED_ELSEWHERE_MESSAGE },
      { status: 409, headers: NO_STORE },
    );
  }

  const body = (await request.json().catch(() => ({}))) as Body;
  const text = typeof body.text === 'string' ? body.text.slice(0, MAX_DRAFT_CHARS) : '';
  const source = typeof body.source === 'string' && SOURCES.has(body.source) ? body.source : 'free';
  const rawWeek = Number(body.weekNumber);
  const weekNumber = source === 'free' || !isSyllabusWeek(rawWeek) ? null : rawWeek;
  const planNotes = Array.isArray(body.planNotes)
    ? body.planNotes.filter((note): note is string => typeof note === 'string').slice(0, 4)
    : [];

  const result = await saveDraft(supabase, user.id, {
    source: source as 'week' | 'labs' | 'lesson' | 'free',
    weekNumber,
  }, text, planNotes);

  if (!result.ok) {
    return NextResponse.json(
      { saved: false, reason: result.reason },
      { status: result.reason === 'unsupported' ? 503 : 500, headers: NO_STORE },
    );
  }
  return NextResponse.json({ saved: true, updatedAt: result.updatedAt }, { headers: NO_STORE });
}
