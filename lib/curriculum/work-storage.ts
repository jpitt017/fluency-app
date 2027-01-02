import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingColumn } from '@/lib/b1b2/schema-compat.mjs';
import { PART3_SEPARATE_FROM_WEEK, part3TurnRecording, part3TurnSource, readPart3TurnsWithSource, type Part3Source } from '@/lib/b1b2/speaking-part3.mjs';
import { deletedRecordings } from '@/lib/b1b2/recording-retention.mjs';
import { weekSpeakingAttemptRecordings } from '@/lib/b1b2/week-speaking-recordings.mjs';

/**
 * Where a learner's week and Labs work is kept.
 *
 * Before 0090 the app kept the weekly writing task in React state only: the
 * feedback route inserted a `writing_submissions` row only when the request
 * carried an old-course `task_id`, which no week page ever sent. Labs speaking
 * had the same hole. So a learner could finish Week 4 on a phone, sign out, and
 * find nothing — not on the week page, not in `/portfolio` — because the server
 * had never been given the text or the recording.
 *
 * Everything here reads and writes the learner's own rows through their
 * authenticated client, so RLS is the boundary: own rows only, plus the
 * staff-read policies that already exist on these tables and on the private
 * `speaking-recordings` bucket. Recordings are never made public.
 *
 * The 0090 columns and the `writing_drafts` table may not exist yet while the
 * migration rolls out (and while CI runs the app against the old schema). Every
 * call therefore tolerates a missing column/table through `isMissingColumn`,
 * and reports `supported: false` so the UI can say "not saved on the server
 * yet" instead of pretending or throwing.
 */

export type WorkSource = 'week' | 'labs' | 'lesson';

export type DraftKey = { source: WorkSource | 'free'; weekNumber: number | null };

export type SavedDraft = {
  text: string;
  planNotes: string[];
  updatedAt: string;
};

export type WorkSupport = {
  /** The 0090 draft table and columns are present. */
  drafts: boolean;
  /** `writing_submissions`/`speaking_attempts` accept a week without a task. */
  weekColumns: boolean;
};

const DRAFT_COLUMN_ERROR = ['42703', 'PGRST204', '42P01', 'PGRST205'];

function isMissingRelation(error: unknown): boolean {
  if (!error) return false;
  const code = String((error as { code?: unknown }).code ?? '');
  if (DRAFT_COLUMN_ERROR.includes(code)) return true;
  if (isMissingColumn(error as never)) return true;
  const message = String((error as { message?: unknown }).message ?? '');
  return /relation .* does not exist|could not find the table|schema cache/i.test(message);
}

export type InputReflectionSkill = 'reading' | 'listening';
export type SavedInputReflection = {
  week: number;
  skill: InputReflectionSkill;
  response: string;
  updatedAt: string;
};
export type InputReflectionsResult = { items: SavedInputReflection[]; supported: boolean };

/** Load private, optional reading/listening reflections across weeks. */
export async function loadInputReflections(
  client: SupabaseClient | null,
  userId: string | null,
  options: { weekNumber?: number; limit?: number } = {},
): Promise<InputReflectionsResult> {
  if (!client || !userId) return { items: [], supported: false };
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500);
  try {
    let query = client.from('week_input_reflections')
      .select('week,skill,response,updated_at')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') query = query.eq('week', options.weekNumber);
    const { data, error } = await query;
    if (error) {
      if (isMissingRelation(error)) return { items: [], supported: false };
      console.error('[work-storage] Could not load input reflections:', error.message);
      return { items: [], supported: true };
    }
    const items = (data ?? []).flatMap((row): SavedInputReflection[] => {
      if (!Number.isInteger(row.week) || (row.skill !== 'reading' && row.skill !== 'listening') || typeof row.response !== 'string' || !row.response.trim()) return [];
      return [{
        week: row.week as number,
        skill: row.skill,
        response: row.response,
        updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date(0).toISOString(),
      }];
    });
    return { items, supported: true };
  } catch (error) {
    console.error('[work-storage] Could not load input reflections:', error);
    return { items: [], supported: true };
  }
}

export type SaveInputReflectionResult =
  | { ok: true; supported: true; updatedAt: string | null }
  | { ok: false; supported: false }
  | { ok: false; supported: true };

/** Persist one reflection using the authenticated owner's RLS policies. */
export async function saveInputReflection(
  client: SupabaseClient | null,
  userId: string | null,
  input: { week: number; skill: InputReflectionSkill; response: string },
): Promise<SaveInputReflectionResult> {
  if (!client || !userId) return { ok: false, supported: true };
  try {
    if (!input.response.trim()) {
      const { error } = await client.from('week_input_reflections').delete()
        .eq('user_id', userId).eq('week', input.week).eq('skill', input.skill);
      if (error) {
        if (isMissingRelation(error)) return { ok: false, supported: false };
        console.error('[work-storage] Could not clear input reflection:', error.message);
        return { ok: false, supported: true };
      }
      return { ok: true, supported: true, updatedAt: null };
    }
    const { data, error } = await client.from('week_input_reflections').upsert({
      user_id: userId,
      week: input.week,
      skill: input.skill,
      response: input.response,
    }, { onConflict: 'user_id,week,skill' }).select('updated_at').maybeSingle();
    if (error) {
      if (isMissingRelation(error)) return { ok: false, supported: false };
      console.error('[work-storage] Could not save input reflection:', error.message);
      return { ok: false, supported: true };
    }
    return {
      ok: true,
      supported: true,
      updatedAt: typeof data?.updated_at === 'string' ? data.updated_at : null,
    };
  } catch (error) {
    console.error('[work-storage] Could not save input reflection:', error);
    return { ok: false, supported: true };
  }
}

/** Map a source to the draft table's stored value ('free' is an empty string). */
export function draftSourceValue(source: DraftKey['source']): string {
  return source === 'free' ? '' : source;
}

export function isDraftSource(value: unknown): value is DraftKey['source'] {
  return value === 'week' || value === 'labs' || value === 'lesson' || value === 'free';
}

/**
 * Best-effort support probe. A positive answer is cached per process for the
 * life of the deployment, because the migration never removes these objects; a
 * negative answer is not cached, so a database migrated mid-flight is picked up
 * on the next call rather than needing every instance rebuilt.
 */
let draftsConfirmed = false;

export function resetWorkSupportProbe() {
  draftsConfirmed = false;
}

export async function workSupport(client: SupabaseClient | null): Promise<WorkSupport> {
  if (!client) return { drafts: false, weekColumns: false };
  if (draftsConfirmed) return { drafts: true, weekColumns: true };
  const { error } = await client.from('writing_drafts').select('user_id').limit(1);
  if (isMissingRelation(error)) return { drafts: false, weekColumns: false };
  // Any other error (RLS, network) means the table exists; do not fall back.
  draftsConfirmed = true;
  return { drafts: true, weekColumns: true };
}

/* -------------------------------------------------------------------------- */
/* Drafts                                                                     */
/* -------------------------------------------------------------------------- */

export async function loadDraft(
  client: SupabaseClient | null,
  userId: string | null,
  key: DraftKey,
): Promise<SavedDraft | null> {
  if (!client || !userId) return null;
  try {
    let query = client
      .from('writing_drafts')
      .select('text,plan_notes,updated_at')
      .eq('user_id', userId)
      .eq('source', draftSourceValue(key.source));
    query = key.weekNumber === null
      ? query.is('week_number', null)
      : query.eq('week_number', key.weekNumber);
    const { data, error } = await query.maybeSingle();
    if (error) {
      if (!isMissingRelation(error)) {
        console.error('[work-storage] Could not load the draft:', error.message);
      }
      return null;
    }
    if (!data) return null;
    const planNotes = Array.isArray(data.plan_notes)
      ? (data.plan_notes as unknown[]).filter((note): note is string => typeof note === 'string')
      : [];
    return {
      text: typeof data.text === 'string' ? data.text : '',
      planNotes,
      updatedAt: typeof data.updated_at === 'string' ? data.updated_at : new Date(0).toISOString(),
    };
  } catch (error) {
    console.error('[work-storage] Could not load the draft:', error);
    return null;
  }
}

export type SaveDraftResult =
  | { ok: true; updatedAt: string }
  | { ok: false; reason: 'unsupported' | 'signed-out' | 'failed' };

/**
 * Upsert one draft. The caller decides when to call this (debounced autosave,
 * sign-out flush, reconnect sync); this function never throws, so a failed save
 * can be shown as "Not saved yet — check your connection" and retried.
 */
export async function saveDraft(
  client: SupabaseClient | null,
  userId: string | null,
  key: DraftKey,
  text: string,
  planNotes: string[] = [],
): Promise<SaveDraftResult> {
  if (!client || !userId) return { ok: false, reason: 'signed-out' };
  const row = {
    user_id: userId,
    source: draftSourceValue(key.source),
    week_number: key.weekNumber,
    text,
    plan_notes: planNotes.filter((note) => typeof note === 'string').slice(0, 4),
    updated_at: new Date().toISOString(),
  };
  try {
    // Upsert needs a conflict target; the two partial unique indexes cannot be
    // named by PostgREST, so write explicitly: update first, insert if absent.
    let update = client
      .from('writing_drafts')
      .update({ text: row.text, plan_notes: row.plan_notes, updated_at: row.updated_at })
      .eq('user_id', userId)
      .eq('source', row.source);
    update = key.weekNumber === null
      ? update.is('week_number', null)
      : update.eq('week_number', key.weekNumber);
    const { data: updated, error: updateError } = await update.select('updated_at');
    if (updateError && !isMissingRelation(updateError)) {
      console.error('[work-storage] Could not update the draft:', updateError.message);
      return { ok: false, reason: 'failed' };
    }
    if (updateError && isMissingRelation(updateError)) return { ok: false, reason: 'unsupported' };
    if (Array.isArray(updated) && updated.length > 0) {
      return { ok: true, updatedAt: row.updated_at };
    }
    const { error: insertError } = await client.from('writing_drafts').insert(row);
    if (insertError) {
      if (isMissingRelation(insertError)) return { ok: false, reason: 'unsupported' };
      // A concurrent tab inserted first: retry the update once.
      let retry = client
        .from('writing_drafts')
        .update({ text: row.text, plan_notes: row.plan_notes, updated_at: row.updated_at })
        .eq('user_id', userId)
        .eq('source', row.source);
      retry = key.weekNumber === null
        ? retry.is('week_number', null)
        : retry.eq('week_number', key.weekNumber);
      const { error: retryError } = await retry;
      if (retryError) {
        console.error('[work-storage] Could not save the draft:', retryError.message);
        return { ok: false, reason: 'failed' };
      }
    }
    return { ok: true, updatedAt: row.updated_at };
  } catch (error) {
    console.error('[work-storage] Could not save the draft:', error);
    return { ok: false, reason: 'failed' };
  }
}

/* -------------------------------------------------------------------------- */
/* Submitted writing                                                          */
/* -------------------------------------------------------------------------- */

export type SavedWriting = {
  id: string;
  body: string;
  wordCount: number;
  weekNumber: number | null;
  source: string | null;
  feedback: Record<string, unknown>;
  /** Original checked points, stored beside feedback on every writing row. */
  corrections: unknown[];
  createdAt: string;
  evaluatedAt: string | null;
  /** The first draft this one revises (Draft 2 points at Draft 1). */
  revisedFrom: string | null;
};

function toSavedWriting(row: Record<string, unknown>): SavedWriting {
  return {
    id: String(row.id),
    body: typeof row.body === 'string' ? row.body : '',
    wordCount: typeof row.word_count === 'number' ? row.word_count : 0,
    weekNumber: typeof row.week_number === 'number' ? row.week_number : null,
    source: typeof row.source === 'string' ? row.source : null,
    feedback: (row.feedback && typeof row.feedback === 'object'
      ? row.feedback
      : {}) as Record<string, unknown>,
    corrections: Array.isArray(row.corrections) ? row.corrections : [],
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
    evaluatedAt: typeof row.evaluated_at === 'string' ? row.evaluated_at : null,
    revisedFrom: typeof row.revised_from === 'string' ? row.revised_from : null,
  };
}

/** Every submitted writing for one learner, newest first, across all weeks and Labs. */
export async function loadWritings(
  client: SupabaseClient | null,
  userId: string | null,
  options: { weekNumber?: number; limit?: number } = {},
): Promise<SavedWriting[]> {
  if (!client || !userId) return [];
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  try {
    let query = client
      .from('writing_submissions')
      .select('id,body,word_count,week_number,source,feedback,corrections,created_at,evaluated_at,revised_from')
      .eq('user_id', userId)
      .eq('status', 'evaluated')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') query = query.eq('week_number', options.weekNumber);
    const { data, error } = await query;
    if (error) {
      if (isMissingColumn(error)) {
        // Old schema: no week_number/source. Show what the account has and let
        // the caller match the week by the submission's own task linkage.
        const legacy = await client
          .from('writing_submissions')
          .select('id,body,word_count,feedback,corrections,created_at,evaluated_at')
          .eq('user_id', userId)
          .eq('status', 'evaluated')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (legacy.error) return [];
        return (legacy.data ?? []).map((row) => toSavedWriting(row as Record<string, unknown>));
      }
      console.error('[work-storage] Could not load writing:', error.message);
      return [];
    }
    return (data ?? []).map((row) => toSavedWriting(row as Record<string, unknown>));
  } catch (error) {
    console.error('[work-storage] Could not load writing:', error);
    return [];
  }
}

/**
 * The week page's "done" state for writing.
 *
 * A `week_output_submissions` row is only a completion *marker*; before 0090 it
 * could be written without any saved work behind it (which is exactly how a
 * finished Week 4 read as done with nothing to show). It now counts only when a
 * submitted writing row exists for that week. Nothing is deleted or rewritten —
 * the stale marker simply stops being believed.
 */
export async function writingDoneForWeek(
  client: SupabaseClient | null,
  userId: string | null,
  weekNumber: number,
  saved?: SavedWriting[],
): Promise<boolean> {
  if (!client || !userId) return false;
  const writings = saved ?? (await loadWritings(client, userId, { weekNumber }));
  return writings.some((item) => item.weekNumber === weekNumber);
}

/* -------------------------------------------------------------------------- */
/* Speaking                                                                   */
/* -------------------------------------------------------------------------- */

export type SavedRecording = {
  /** App route that authorises playback and mints a short-lived signed URL. */
  recordingUrl: string;
  /** The row a teacher's comment is on. It does not need the audio. */
  targetKey: string | null;
  /** The audio was deleted after 12 months. The rest of the work is still here. */
  deleted?: boolean;
  weekNumber: number | null;
  source: string;
  kind: 'take' | 'attempt' | 'part3';
  takeKind: string | null;
  transcript: string | null;
  feedback: Record<string, unknown> | null;
  createdAt: string;
  /** Part 3 turns only: the order in the discussion and the partner's reply. */
  turnIndex?: number;
  reply?: string;
  /**
   * Part 3 from Week 5: the conversation this turn, or this checked discussion,
   * belongs to. Null: saved before the app knew. Absent: the week has one.
   */
  part3Source?: Part3Source | null;
};

type TakeRow = {
  id: string;
  week_number: number;
  kind: string;
  status: string;
  transcript: string | null;
  feedback: Record<string, unknown> | null;
  recording_path: string;
  created_at: string;
};

/**
 * Every recording (and its feedback) this learner owns: weekly takes from the
 * week pages and legacy weekly attempts, plus Labs attempts. The URLs are app
 * routes, never raw Storage keys, and each route re-checks ownership and staff
 * status before signing anything — `/api/week/speaking/take/[id]` for weekly
 * takes, `/api/checkpoints/recording/[id]` for Labs attempts.
 */
export async function loadRecordings(
  client: SupabaseClient | null,
  userId: string | null,
  options: { weekNumber?: number; limit?: number } = {},
): Promise<SavedRecording[]> {
  if (!client || !userId) return [];
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const out: SavedRecording[] = [];
  // Storage keys stay in this function; they are never part of the result.
  const files: { item: SavedRecording; path: string; weekly?: boolean; checkFileDate?: boolean }[] = [];
  try {
    let takes = client
      .from('week_speaking_takes')
      .select('id,week_number,kind,status,transcript,feedback,recording_path,created_at')
      .eq('user_id', userId)
      .in('status', ['ready', 'checking', 'checked'])
      .order('created_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') takes = takes.eq('week_number', options.weekNumber);
    const { data: takeRows, error: takeError } = await takes;
    if (takeError) {
      if (!isMissingRelation(takeError)) {
        console.error('[work-storage] Could not load weekly recordings:', takeError.message);
      }
    } else {
      for (const row of (takeRows ?? []) as unknown as TakeRow[]) {
        out.push({
          recordingUrl: `/api/week/speaking/take/${row.id}`,
          targetKey: `take:${row.id}`,
          weekNumber: Number(row.week_number),
          source: 'week',
          kind: 'take',
          takeKind: row.kind,
          transcript: row.transcript,
          feedback: row.feedback,
          createdAt: row.created_at,
        });
        files.push({ item: out[out.length - 1], path: row.recording_path, weekly: true });
      }
    }

    // Legacy weekly attempts (0060) keep only two paths; include them so an
    // older take is not lost from the portfolio after 0080. Only a genuine
    // legacy key becomes a link: `weekSpeakingAttemptRecordings` validates the
    // owner, attempt, week and take number against the row and builds the
    // `/1`/`/2` URL the playback route accepts, exactly as the route checks
    // them. That also drops the 0080 mirror — `finish_week_speaking_check`
    // copies the new take's `recording-<uuid>` key into `first_recording_path`,
    // which is not a legacy `take-<n>` key, so the mirrored copy is never
    // listed beside the take. The take is the one entry, and it is the one
    // carrying the teacher feedback (0101 keys comments by take id).
    let legacy = client
      .from('week_speaking_attempts')
      .select('id,user_id,week_number,first_recording_path,first_transcript,first_feedback,second_recording_path,created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') legacy = legacy.eq('week_number', options.weekNumber);
    const { data: legacyRows, error: legacyError } = await legacy;
    if (!legacyError) {
      for (const row of legacyRows ?? []) {
        const attempt = row as Record<string, unknown>;
        const createdAt = typeof attempt.created_at === 'string' ? attempt.created_at : new Date(0).toISOString();
        for (const link of weekSpeakingAttemptRecordings(attempt)) {
          const isFirst = link.takeNumber === 1;
          out.push({
            recordingUrl: link.href,
            targetKey: null,
            weekNumber: link.weekNumber,
            source: 'week',
            kind: 'attempt',
            takeKind: isFirst ? 'first' : 'second',
            transcript: isFirst && typeof attempt.first_transcript === 'string' ? attempt.first_transcript : null,
            feedback: isFirst && attempt.first_feedback && typeof attempt.first_feedback === 'object'
              ? (attempt.first_feedback as Record<string, unknown>)
              : null,
            createdAt,
          });
          files.push({
            item: out[out.length - 1],
            path: String(isFirst ? attempt.first_recording_path : attempt.second_recording_path),
            weekly: true,
            checkFileDate: true,
          });
        }
      }
    }

    // Labs attempts. Their audio path is request-local, so only a row whose
    // path is under this learner's own Storage prefix can be played back.
    let labs = client
      .from('speaking_attempts')
      .select('id,transcript,feedback,audio_path,created_at,week_number,source')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (typeof options.weekNumber === 'number') labs = labs.eq('week_number', options.weekNumber);
    const { data: labRows, error: labError } = await labs;
    if (!labError) {
      for (const row of labRows ?? []) {
        const attempt = row as Record<string, unknown>;
        const audioPath = typeof attempt.audio_path === 'string' ? attempt.audio_path : '';
        out.push({
          recordingUrl: audioPath.startsWith(`${userId}/`)
            ? `/api/checkpoints/recording/${String(attempt.id)}`
            : '',
          targetKey: `attempt:${String(attempt.id)}`,
          weekNumber: typeof attempt.week_number === 'number' ? attempt.week_number : null,
          source: typeof attempt.source === 'string' && attempt.source ? attempt.source : 'labs',
          kind: 'attempt',
          takeKind: null,
          transcript: typeof attempt.transcript === 'string' ? attempt.transcript : null,
          feedback: (attempt.feedback && typeof attempt.feedback === 'object'
            ? attempt.feedback
            : null) as Record<string, unknown> | null,
          createdAt: typeof attempt.created_at === 'string' ? attempt.created_at : new Date(0).toISOString(),
        });
        if (audioPath.startsWith(`${userId}/`)) files.push({ item: out[out.length - 1], path: audioPath });
      }
    }

    // Spoken "Discuss and decide" (Part 3) turns. Only a saved turn whose key
    // is the canonical owner-prefixed reservation becomes a playback route;
    // a pre-0100 schema simply has no rows here.
    const { data: part3Rows, error: part3Error } = await readPart3TurnsWithSource((sourceColumn) => {
      const part3 = client
        .from('speaking_part3_turns')
        .select(`id,user_id,week_number,turn_index,recording_path,transcript,reply,status,created_at${sourceColumn}`)
        .eq('user_id', userId)
        .eq('status', 'ready')
        .order('created_at', { ascending: false })
        .limit(limit);
      return typeof options.weekNumber === 'number' ? part3.eq('week_number', options.weekNumber) : part3;
    });
    if (!part3Error) {
      for (const row of (part3Rows ?? []) as unknown as Record<string, unknown>[]) {
        const turn = part3TurnRecording(row);
        if (!turn) continue;
        const part3Source = part3TurnSource(row);
        // A checked discussion keeps the file of its last turn: same conversation.
        const checked = part3Source === undefined ? []
          : files.filter((file) => file.item.kind === 'attempt' && file.path === row.recording_path);
        for (const file of checked) file.item.part3Source = part3Source;
        out.push({
          recordingUrl: turn.href,
          targetKey: `part3:${turn.id}`,
          weekNumber: turn.weekNumber,
          source: 'labs',
          kind: 'part3',
          turnIndex: turn.turnIndex,
          ...(part3Source === undefined ? {} : { part3Source }),
          reply: typeof row.reply === 'string' ? String(row.reply) : '',
          takeKind: null,
          transcript: typeof row.transcript === 'string'
            ? String(row.transcript)
            : null,
          feedback: null,
          createdAt: typeof row.created_at === 'string'
            ? String(row.created_at)
            : new Date(0).toISOString(),
        });
        files.push({ item: out[out.length - 1], path: String(row.recording_path) });
      }
    }
  } catch (error) {
    console.error('[work-storage] Could not load recordings:', error);
  }
  const kept = out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, limit);
  const keptItems = new Set(kept);
  const wanted = files.filter((file) => keptItems.has(file.item));
  const deleted = await deletedRecordings(client, wanted.map((file, index) => ({
    key: String(index), path: file.path, createdAt: file.item.createdAt, weekly: file.weekly, checkFileDate: file.checkFileDate,
  })));
  wanted.forEach((file, index) => { if (deleted.has(String(index))) file.item.deleted = true; });
  return kept;
}

/**
 * The week page's "done" state for speaking: a kept recording for that week, as
 * before, plus a 0090-era Labs attempt for the week. A completion marker with no
 * recording behind it does not count, and from Week 5 neither does a Part 3
 * conversation from the Labs, or a checked discussion with no known place.
 */
export function speakingDoneForWeek(recordings: SavedRecording[], weekNumber: number): boolean {
  return recordings.some((item) => {
    if (item.weekNumber !== weekNumber) return false;
    if (weekNumber < PART3_SEPARATE_FROM_WEEK) return true;
    if (item.kind === 'attempt' && item.feedback?.partType === 'discuss_and_decide') return item.part3Source === 'week';
    return item.part3Source !== 'labs' && item.part3Source !== null;
  });
}

/** Everything the portfolio needs, in one round trip per table. */
export async function loadPortfolio(
  client: SupabaseClient | null,
  userId: string | null,
  limit = 100,
): Promise<{ writing: SavedWriting[]; recordings: SavedRecording[] }> {
  const [writing, recordings] = await Promise.all([
    loadWritings(client, userId, { limit }),
    loadRecordings(client, userId, { limit }),
  ]);
  return { writing, recordings };
}
