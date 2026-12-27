import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { hasExplicitUploadGeneration, requireCurrentDeletionGeneration } from '@/lib/b1b2/deletion-generation.mjs';
import { uploadEpochFailure } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { freshRecordingKeyId } from '@/lib/b1b2/recording-key.mjs';
import { validSupportNotes } from '@/lib/curriculum/speaking-support.mjs';
import { speakingSupportConfig } from '@/lib/curriculum/week-speaking-support';
import { parseWeekSpeakingTakePath } from '@/lib/b1b2/week-speaking-recordings.mjs';
import { giveBackLostChecks } from '@/lib/b1b2/week-speaking-checks.mjs';
import { findSavedRecording, recordingSaveKey, SAVE_KEY_METADATA } from '@/lib/b1b2/saved-recording.mjs';
import { checkWeekOpen } from '@/lib/curriculum/week-access';

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_STORE = { 'cache-control': 'private, no-store' };

/** Save a version without running AI. The database reserves its immutable key first. */
export async function POST(req: NextRequest) {
  let reservation: { takeId: string; path: string } | null = null;
  let userId = '';
  let uploadAttempted = false;
  let uploadConflicted = false;
  let finalisationStarted = false;
  const supabase = await createServerSupabase();
  const admin = createAdminSupabase();
  try {
    if (!supabase || !admin) return NextResponse.json({ error: 'Saving is temporarily unavailable.' }, { status: 503, headers: NO_STORE });
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'Sign in to save your recording.' }, { status: 401, headers: NO_STORE });
    userId = user.id;
    // Mark new recordings so the daily safety net can distinguish even an
    // unreferenced new file from an old upload that arrived after deletion.
    // On 0080 this is null and the existing Storage path/behavior is retained.
    let generation: string | null;
    try { generation = await requireCurrentDeletionGeneration(admin, user.id, req.headers); }
    catch (error) {
      // Only "deleted on another device" gets its own answer here, refused
      // before any reservation or upload. Every other epoch failure keeps the
      // existing 503 below, which the deletion-fence contract pins.
      if ((error as { reason?: string })?.reason !== 'epoch_changed') throw error;
      const epochFailure = uploadEpochFailure(error);
      console.error('[upload-epoch]', JSON.stringify({ endpoint: '/api/week/speaking/capture', status: epochFailure.status, reason: 'epoch_changed' }));
      return NextResponse.json(epochFailure.body, { status: epochFailure.status, headers: NO_STORE });
    }
    const form = await req.formData();
    const audio = form.get('audio') as File | null;
    const week = Number(form.get('weekNumber'));
    const kind = String(form.get('kind') || '');
    const sourceTakeId = String(form.get('sourceTakeId') || '');
    if (Number.isInteger(week)) {
      // Before anything is reserved or saved; the page keeps the recording.
      const access = await checkWeekOpen({ client: supabase, userId: user.id, week });
      if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
    }
    const config = Number.isInteger(week) ? speakingSupportConfig(week) : null;
    if (!config || !['first', 'retry', 'structure'].includes(kind) || (kind === 'structure' && !UUID.test(sourceTakeId))) {
      return NextResponse.json({ error: 'This recording is not available.' }, { status: 400, headers: NO_STORE });
    }
    if (!audio || typeof audio.size !== 'number' || audio.size < 1 || audio.size > MAX_AUDIO_BYTES) {
      return NextResponse.json({ error: 'Choose a recording under 10 MB.' }, { status: 400, headers: NO_STORE });
    }
    const mime = String(audio.type || '').toLowerCase().split(';')[0];
    const extension = mime === 'audio/mp4' || mime === 'audio/x-m4a' ? 'm4a' : mime === 'audio/ogg' ? 'ogg' : mime === 'audio/webm' ? 'webm' : null;
    if (!extension) return NextResponse.json({ error: 'This audio format is not supported.' }, { status: 400, headers: NO_STORE });
    // A second try of the same recording: the first one may already be saved.
    const saveKey = recordingSaveKey(form.get('saveKey'));
    if (saveKey && form.get('again') === '1') {
      const recent = await admin.from('week_speaking_takes').select('id,sequence,recording_path')
        .eq('user_id', user.id).eq('week_number', week).eq('kind', kind).in('status', ['ready', 'checking', 'checked'])
        .order('created_at', { ascending: false }).limit(3);
      const saved = await findSavedRecording(admin, recent.data, saveKey);
      if (saved) return NextResponse.json({ takeId: saved.id, sequence: Number(saved.sequence), href: `/api/week/speaking/take/${saved.id}` }, { headers: NO_STORE });
    }
    let parsedNotes: unknown = [];
    let parsedPhrases: unknown = [];
    try { parsedNotes = JSON.parse(String(form.get('notes') || '[]')); } catch { /* rejected below */ }
    try { parsedPhrases = JSON.parse(String(form.get('phrases') || '[]')); } catch { /* rejected below */ }
    const notes = kind === 'first' ? validSupportNotes(parsedNotes, config.planNotes) : [];
    if (!notes || !Array.isArray(parsedPhrases) || parsedPhrases.length > 2
      || parsedPhrases.some((phrase) => typeof phrase !== 'string' || !phrase.trim())
      || new Set(parsedPhrases).size !== parsedPhrases.length
      || (kind !== 'retry' && parsedPhrases.length > 0)) {
      return NextResponse.json({ error: 'Please check your notes and selected phrases.' }, { status: 400, headers: NO_STORE });
    }
    // Only server-stored highlights from this learner's first take for this week
    // can expand the predefined phrase list; client-provided text is never trusted.
    const allowedPhrases = new Set<string>(config.noticePhrases);
    if (kind === 'retry' && parsedPhrases.some((phrase) => !allowedPhrases.has(phrase))) {
      if (!UUID.test(sourceTakeId)) return NextResponse.json({ error: 'Please check your notes and selected phrases.' }, { status: 400, headers: NO_STORE });
      const source = await admin.from('week_speaking_takes').select('feedback')
        .eq('id', sourceTakeId).eq('user_id', user.id).eq('week_number', week).eq('kind', 'first').eq('status', 'checked').maybeSingle();
      if (source.error || !source.data) return NextResponse.json({ error: 'Please check your notes and selected phrases.' }, { status: 400, headers: NO_STORE });
      const highlights = Array.isArray(source.data.feedback?.highlights) ? source.data.feedback.highlights : [];
      for (const item of highlights) if (typeof item?.substring === 'string' && item.substring.trim()) allowedPhrases.add(item.substring.trim());
      if (parsedPhrases.some((phrase) => !allowedPhrases.has(phrase))) return NextResponse.json({ error: 'Please check your notes and selected phrases.' }, { status: 400, headers: NO_STORE });
    }
    const takeId = await freshRecordingKeyId(admin, generation);
    await giveBackLostChecks(admin, { userId: user.id, weekNumber: week });
    const { data, error: reserveError } = await admin.rpc('reserve_week_speaking_take', {
      p_user_id: user.id, p_week_number: week, p_take_id: takeId, p_kind: kind,
      p_extension: extension, p_notes: notes, p_phrases: parsedPhrases,
      p_source_take_id: kind === 'structure' ? sourceTakeId : null,
    });
    if (reserveError || !data || typeof data.path !== 'string') {
      return NextResponse.json({ error: 'This recording cannot be saved now. Refresh the page and check your remaining tries.' }, { status: 409, headers: NO_STORE });
    }
    reservation = { takeId, path: data.path };
    const parsed = parseWeekSpeakingTakePath(data.path);
    if (!parsed || parsed.userId !== user.id || parsed.weekNumber !== week || parsed.takeId !== takeId || parsed.attemptId !== data.attemptId) {
      throw new Error('Invalid reserved recording key');
    }
    const contentType = extension === 'm4a' ? 'audio/mp4' : `audio/${extension}`;
    uploadAttempted = true;
    const uploaded = await admin.storage.from('speaking-recordings').upload(data.path, audio, {
      contentType, upsert: false, ...(generation ? { metadata: {
        data_deletion_generation: generation,
        data_deletion_client: hasExplicitUploadGeneration(req.headers, user.id) ? 'v1' : 'legacy',
        ...(saveKey ? { [SAVE_KEY_METADATA]: saveKey } : {}),
      } } : {}),
    });
    if (uploaded.error) {
      // A duplicate means the key belonged to an existing object. Never let
      // failure cleanup remove somebody's saved bytes, even if a UUID or an
      // external legacy writer collided with this non-overwriting upload.
      uploadConflicted = uploaded.error.status === 409 || uploaded.error.statusCode === '409'
        || ('code' in uploaded.error && ['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(String(uploaded.error.code)));
      console.error('[week-speaking] upload failed:', uploaded.error);
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503, headers: NO_STORE });
    }
    // Once this call starts, an error or timeout can mean it committed. Do
    // not cancel or delete a potentially saved recording on a lost response.
    finalisationStarted = true;
    const result = await admin.rpc('finish_week_speaking_upload', { p_user_id: user.id, p_take_id: takeId, p_success: true });
    if (result.error || result.data !== true) {
      // A definitive false means the reservation was superseded or removed
      // (for example, after a stale upload and data deletion): discard the
      // late object. On an ambiguous network error the commit may have worked,
      // so leave the key in its deletion ledger instead of deleting it.
      if (!result.error && result.data === false) {
        const cleanup = await admin.storage.from('speaking-recordings').remove([data.path]);
        if (cleanup.error) console.error('[week-speaking] late upload cleanup failed:', cleanup.error);
      }
      console.error('[week-speaking] upload finalisation failed:', result.error);
      return NextResponse.json({ error: 'Your recording may have been saved. Refresh the page to check.' }, { status: 503, headers: NO_STORE });
    }
    return NextResponse.json({ takeId, sequence: Number(data.sequence), href: `/api/week/speaking/take/${takeId}` }, { headers: NO_STORE });
  } catch (cause) {
    console.error('[week-speaking] capture failed:', cause);
    return NextResponse.json({ error: finalisationStarted
      ? 'Your recording may have been saved. Refresh the page to check.'
      : LEARNER_MESSAGES.saveFailed }, { status: 503, headers: NO_STORE });
  } finally {
    if (reservation && !finalisationStarted && admin && userId) {
      // An upload error can be a lost acknowledgement after Storage accepted
      // bytes. Close the reservation first so no late metadata can commit,
      // then try to remove its key. On an uncertain close, retain the ledger
      // and lease for recovery/Delete my data rather than guessing.
      try {
        const closed = await admin.rpc('finish_week_speaking_upload', { p_user_id: userId, p_take_id: reservation.takeId, p_success: false });
        if (closed.error || closed.data !== true) console.error('[week-speaking] upload reservation could not be closed:', closed.error);
        const parsed = parseWeekSpeakingTakePath(reservation.path);
        if (closed.data === true && !closed.error && uploadAttempted && !uploadConflicted && parsed?.userId === userId && parsed.takeId === reservation.takeId) {
          const cleanup = await admin.storage.from('speaking-recordings').remove([reservation.path]);
          if (cleanup.error) console.error('[week-speaking] failed-upload cleanup failed:', cleanup.error);
        }
      } catch (error) { console.error('[week-speaking] upload recovery failed:', error); }
    }
  }
}
