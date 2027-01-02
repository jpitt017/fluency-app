import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { createGroqClient } from '@/lib/b1b2/groq-client';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import {
  hasExplicitUploadGeneration,
  readDeletionGeneration,
  requireUploadEpochForFencedRequest,
} from '@/lib/b1b2/deletion-generation.mjs';
import { uploadEpochFailure } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { freshRecordingKeyId } from '@/lib/b1b2/recording-key.mjs';
import { findSavedRecording, recordingSaveKey, SAVE_KEY_METADATA } from '@/lib/b1b2/saved-recording.mjs';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import {
  PART3_BUCKET,
  part3ContentTypeFromPath,
  part3TurnExtension,
  part3TurnHref,
  parsePart3TurnPath,
  PART3_MAX_TURNS_PER_WEEK,
  part3Source,
  part3TurnsUsed,
  readPart3Turns,
  reservePart3Turn,
  type Part3Source,
} from '@/lib/b1b2/speaking-part3.mjs';
import { buildPartnerSystemPrompt } from '@/lib/b1b2/partner-prompt.mjs';
import { PARTNER_MODEL, PARTNER_FALLBACK_MODEL, requestPartnerWithFallback } from '@/lib/b1b2/partner-completion.mjs';
import { sanitizeLearnerText, wrapLearnerSubmission } from '@/lib/b1b2/prompt-guard';
import { isUnusableTranscript } from '@/lib/b1b2/verbatim-transcription.mjs';
import { transcribeLearnerAudio } from '@/lib/b1b2/learner-transcription.mjs';
import { logAiRequest, logTranscriptionBackup } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { currentLearnerWeek } from '@/lib/curriculum/current-week';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { validDiscussAndDecide } from '@/lib/curriculum/discuss-decide.mjs';
import { isAgreementSummary, isLikelyNonEnglishTurn } from '@/lib/b1b2/part3-partner-behaviour.mjs';
import { composePart3PartnerReply, partnerReplyLogLabel } from '@/lib/b1b2/part3-partner-reply.mjs';
import { NOT_HEARD_MESSAGE, fluencyFromWhisper, isTooShortRecording } from '@/lib/b1b2/speaking-feedback.mjs';
import { PART3_CONVERSATION_UNITS } from '@/lib/b1b2/ai-usage-costs.mjs';

// One spoken Part 3 turn: the learner's recorded answer is saved to their
// account (reserved key + upload, like the weekly takes), transcribed and
// answered by the AI partner in the same request. Quota is billed through the
// existing allowlisted endpoints: 2 units for Whisper as /api/speaking/evaluate
// plus 1 unit for the partner reply as /api/speaking/chat, in one atomic call.
const ENDPOINT = '/api/speaking/part3/turn';
const TRANSCRIBE_ENDPOINT = '/api/speaking/evaluate';
const WHISPER_MODEL = 'whisper-large-v3-turbo';
const CHAT_MODEL = PARTNER_MODEL;
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 4000;
const NO_STORE = { 'cache-control': 'private, no-store' };

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * How many of the conversation's 12 turns are used, with this one. The database
 * counts them (0110). An older schema does not say, so count the turns here.
 */
async function reservedTurnsUsed(
  admin: NonNullable<ReturnType<typeof createAdminSupabase>>,
  userId: string,
  weekNumber: number,
  source: Part3Source,
  reserved: { turnIndex: number; turnsUsed?: unknown },
): Promise<number> {
  if (typeof reserved.turnsUsed === 'number') return reserved.turnsUsed;
  const { data, error } = await readPart3Turns(weekNumber, source, (ofSource) => ofSource(admin.from('speaking_part3_turns')
    .select('created_at').eq('user_id', userId).eq('week_number', weekNumber)));
  return error || !data ? reserved.turnIndex : part3TurnsUsed(data);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  const admin = createAdminSupabase();
  let statusCode = 200;
  let audioSeconds = 0;
  let inputChars = 0;
  let errorMessage: string | null = null;
  let isSignedIn = false;
  let reservation: { turnId: string; path: string } | null = null;
  let uploadAttempted = false;
  let uploadConflicted = false;
  let finalisationStarted = false;
  let userId = '';
  let partnerFallbackUsed = false;
  let replySource: string | null = null;

  try {
    if (!supabase || !admin) {
      return NextResponse.json({ error: 'Saving is temporarily unavailable.' }, { status: 503, headers: NO_STORE });
    }
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Sign in to save your recording.' }, { status: 401, headers: NO_STORE });
    }
    userId = user.id;
    // Transient audio is gated on the epoch pinned when the recording started.
    try { await requireUploadEpochForFencedRequest(admin, req.headers); }
    catch (error) {
      // A page from before a deletion on another device gets 409 with a code the
      // browser turns into one "reload" notice; other stale pages get 409; a
      // server problem gets 503 and a logged reason, never "refresh" in vain.
      const epochFailure = uploadEpochFailure(error, 'Please refresh the page before recording again.');
      console.error('[upload-epoch]', JSON.stringify({ endpoint: '/api/speaking/part3/turn', status: epochFailure.status, reason: (error as { reason?: string })?.reason ?? 'unknown' }));
      statusCode = epochFailure.status;
      return NextResponse.json(epochFailure.body, { status: epochFailure.status, headers: NO_STORE });
    }

    const form = await req.formData();
    const audio = form.get('audio') as File | null;
    const rawWeek = Number(form.get('weekNumber'));
    const weekNumber = Number.isInteger(rawWeek) && rawWeek >= 1 && rawWeek <= 32
      ? rawWeek
      : await currentLearnerWeek();
    // From Week 5 the source decides which conversation the turn is saved in.
    const source = part3Source(form.get('source'));
    if (!source) {
      statusCode = 400;
      return NextResponse.json({ error: 'This recording cannot be saved now. Refresh the page and try again.' }, { status: 400, headers: NO_STORE });
    }
    // Before any AI check or saved turn; the page keeps the recording. Topics in
    // Practice ("labs") are open for every published week.
    const access = await checkWeekOpen({ client: supabase, userId: user.id, week: weekNumber, practice: source === 'labs' });
    if (!access.ok) {
      statusCode = access.status;
      return NextResponse.json({ error: access.error }, { status: statusCode, headers: NO_STORE });
    }
    if (!audio || typeof audio.size !== 'number' || audio.size < 1 || audio.size > MAX_AUDIO_BYTES) {
      statusCode = 400;
      return NextResponse.json({ error: 'Choose a recording under 10 MB.' }, { status: 400, headers: NO_STORE });
    }
    const extension = part3TurnExtension(audio.type || form.get('mimeType'));
    if (!extension) {
      statusCode = 400;
      return NextResponse.json({ error: 'This audio format is not supported.' }, { status: 400, headers: NO_STORE });
    }
    // A second try of the same recording: the first one may already be saved
    // and answered. Give that answer back, with no new turn and no new AI call.
    const saveKey = recordingSaveKey(form.get('saveKey'));
    if (saveKey && form.get('again') === '1') {
      const recent = await readPart3Turns(weekNumber, source, (ofSource) => ofSource(admin.from('speaking_part3_turns')
        .select('id,turn_index,recording_path,transcript,reply')
        .eq('user_id', user.id).eq('week_number', weekNumber).eq('status', 'ready'))
        .order('created_at', { ascending: false }).limit(3));
      const saved = await findSavedRecording(admin, recent.data, saveKey);
      if (saved) {
        const turnsUsed = await reservedTurnsUsed(admin, user.id, weekNumber, source, { turnIndex: Number(saved.turn_index) });
        return NextResponse.json({
          turnId: saved.id, turnIndex: Number(saved.turn_index), weekNumber, href: part3TurnHref(saved.id),
          transcript: saved.transcript ?? '', reply: saved.reply ?? '',
          countsAsEnglish: !isLikelyNonEnglishTurn(saved.transcript ?? ''),
          turnsUsed, turnsRemaining: Math.max(0, PART3_MAX_TURNS_PER_WEEK - turnsUsed),
        }, { headers: NO_STORE });
      }
    }
    let rawMessages: unknown = [];
    try { rawMessages = JSON.parse(String(form.get('messages') || '[]')); } catch { /* rejected below */ }
    const messages: ChatMessage[] = Array.isArray(rawMessages)
      ? rawMessages.slice(-14).map((m) => ({
          role: (m as ChatMessage)?.role === 'assistant' ? 'assistant' as const : 'user' as const,
          content: sanitizeLearnerText((m as ChatMessage)?.content, 1000).text,
        })).filter((m) => m.content)
      : [];
    let rawDiscuss: unknown = null;
    try { rawDiscuss = JSON.parse(String(form.get('discuss') || 'null')); } catch { /* rejected below */ }
    const sanitizedDiscuss = rawDiscuss && typeof rawDiscuss === 'object'
      ? {
          topic: sanitizeLearnerText((rawDiscuss as { topic?: unknown }).topic, 200).text,
          options: Array.isArray((rawDiscuss as { options?: unknown }).options)
            ? (rawDiscuss as { options: unknown[] }).options
                .map((item) => sanitizeLearnerText(item, 80).text)
                .filter(Boolean)
                .slice(0, 6)
            : [],
          decisionTask: sanitizeLearnerText((rawDiscuss as { decisionTask?: unknown }).decisionTask, 180).text,
        }
      : null;
    const discuss = validDiscussAndDecide(sanitizedDiscuss);
    if (messages.some((message) => message.role === 'assistant' && isAgreementSummary(message.content))) {
      statusCode = 409;
      return NextResponse.json({ error: 'The discussion has already reached its decision. Tap Finish and get feedback.' }, { status: 409, headers: NO_STORE });
    }
    const targetPhrase = sanitizeLearnerText(form.get('targetPhrase'), 300).text;
    const scenario = discuss?.topic
      || sanitizeLearnerText(form.get('scenario'), 300).text
      || 'A natural workplace or everyday B1 → B2 conversation';
    audioSeconds = Math.max(1, Math.round(audio.size / 16000));

    // Part 3 is charged once per conversation (task 34c · E2): the first turn
    // pays for the whole conversation, and the later turns are authorised
    // without charge. The 12-turn weekly cap bounds the conversation either way.
    const conversationStarted = messages.some((message) => message.role === 'user');
    const guard = await enforceAiUsage(
      supabase,
      TRANSCRIBE_ENDPOINT,
      conversationStarted ? 0 : PART3_CONVERSATION_UNITS,
    );
    isSignedIn = Boolean(guard.userId);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }
    if (!process.env.GROQ_API_KEY) {
      throw Object.assign(new Error('Speech service is not configured'), { status: 401 });
    }
    const groq = createGroqClient({ apiKey: process.env.GROQ_API_KEY });

    // Allocate the durable key and reserve it before any AI call or upload, so
    // the Storage fence can authorise exactly this object.
    const generation = await readDeletionGeneration(admin, user.id, req.headers);
    const turnId = await freshRecordingKeyId(admin, generation);
    const { data: reserved, error: reserveError } = await reservePart3Turn(admin, {
      p_user_id: user.id,
      p_week_number: weekNumber,
      p_turn_id: turnId,
      p_extension: extension,
    }, source);
    if (reserveError || !reserved || typeof reserved.path !== 'string' || typeof reserved.turnIndex !== 'number') {
      statusCode = 409;
      return NextResponse.json(
        { error: 'This recording cannot be saved now. Refresh the page and try again.' },
        { status: 409, headers: { ...NO_STORE, ...guard.headers } },
      );
    }
    reservation = { turnId, path: reserved.path };
    const turnsUsed = await reservedTurnsUsed(admin, user.id, weekNumber, source, reserved);
    const parsed = parsePart3TurnPath(reserved.path);
    if (!parsed || parsed.userId !== user.id || parsed.weekNumber !== weekNumber || parsed.turnId !== turnId) {
      throw new Error('Invalid reserved Part 3 recording key');
    }

    // Verbatim settings (docs/SPEAKING_TRANSCRIPTION.md): errors stay in the
    // transcript; word/segment timing feeds pronunciation flags. One shared
    // provider path (TRANSCRIPTION_PROVIDER, task 47).
    const transcription = (await transcribeLearnerAudio({ groq, file: audio })) as {
      text?: string;
      words?: unknown;
      segments?: unknown;
    };
    await logTranscriptionBackup(supabase, transcription, true);
    const transcript = sanitizeLearnerText(transcription.text ?? '', MAX_TRANSCRIPT_CHARS).text;
    const countsAsEnglish = !isLikelyNonEnglishTurn(transcript);
    inputChars = transcript.length;
    // B2: empty/very-short/no-speech or a Whisper prompt echo is not a turn.
    // E1 (task 34c): nor is a recording under ~2 seconds of speech.
    if (isUnusableTranscript(transcript) || isTooShortRecording(fluencyFromWhisper(transcript, transcription))) {
      statusCode = 400;
      return NextResponse.json(
        { error: NOT_HEARD_MESSAGE },
        { status: 400, headers: { ...NO_STORE, ...guard.headers } },
      );
    }

    const partnerSystemPrompt = buildPartnerSystemPrompt({
      week: weekNumber,
      scenario,
      targetPhrase,
      discussOptions: discuss?.options ?? [],
      discussDecision: discuss?.decisionTask ?? '',
    });
    // One shared partner turn (task 41): the model is the normal path, its
    // reply is repaired and trimmed rather than replaced, one retry carries the
    // reason, and the deterministic fallback is the last resort. The source is
    // logged so the model-vs-fallback rate can be measured.
    const composed = await composePart3PartnerReply({
      complete: async (systemContent: string, history: ChatMessage[]) => {
        const result = await requestPartnerWithFallback((params) => groq.chat.completions.create(params), {
          model: CHAT_MODEL,
          messages: [
            { role: 'system', content: systemContent },
            ...history.map((m) => ({
              role: m.role,
              content: m.role === 'assistant' ? m.content : wrapLearnerSubmission(m.content),
            })),
            { role: 'user' as const, content: wrapLearnerSubmission(transcript) },
          ],
          temperature: 0.65,
          max_completion_tokens: 1024,
          reasoning_effort: 'low',
          include_reasoning: false,
        });
        return { text: result.completion.choices[0]?.message?.content ?? '', fallbackUsed: result.fallbackUsed };
      },
      systemPrompt: partnerSystemPrompt,
      learnerTurn: transcript,
      messages,
      options: discuss?.options ?? [],
      decisionTask: discuss?.decisionTask ?? '',
      scenario: discuss?.topic ?? scenario,
      week: weekNumber,
      countsAsEnglish,
    });
    partnerFallbackUsed = composed.partnerFallbackUsed;
    replySource = composed.source;
    const reply = composed.reply;

    const contentType = part3ContentTypeFromPath(reserved.path) ?? `audio/${extension}`;
    uploadAttempted = true;
    const uploaded = await admin.storage.from(PART3_BUCKET).upload(reserved.path, audio, {
      contentType,
      upsert: false,
      ...(generation ? { metadata: {
        data_deletion_generation: generation,
        data_deletion_client: hasExplicitUploadGeneration(req.headers, user.id) ? 'v1' : 'legacy',
        ...(saveKey ? { [SAVE_KEY_METADATA]: saveKey } : {}),
      } } : {}),
    });
    if (uploaded.error) {
      uploadConflicted = uploaded.error.status === 409 || uploaded.error.statusCode === '409'
        || ('code' in uploaded.error && ['Duplicate', 'ResourceAlreadyExists', 'KeyAlreadyExists'].includes(String(uploaded.error.code)));
      console.error('[speaking-part3] upload failed:', uploaded.error);
      statusCode = 503;
      return NextResponse.json(
        { error: LEARNER_MESSAGES.saveFailed },
        { status: 503, headers: { ...NO_STORE, ...guard.headers } },
      );
    }
    // Once this call starts, an error or timeout can mean it committed. Do not
    // cancel or delete a potentially saved recording on a lost response.
    finalisationStarted = true;
    const finished = await admin.rpc('finish_speaking_part3_upload', {
      p_user_id: user.id,
      p_turn_id: turnId,
      p_success: true,
      p_transcript: transcript,
      p_reply: reply,
    });
    if (finished.error || finished.data !== true) {
      if (!finished.error && finished.data === false) {
        const cleanup = await admin.storage.from(PART3_BUCKET).remove([reserved.path]);
        if (cleanup.error) console.error('[speaking-part3] late upload cleanup failed:', cleanup.error);
      }
      console.error('[speaking-part3] upload finalisation failed:', finished.error);
      statusCode = 503;
      return NextResponse.json(
        { error: 'Your recording may have been saved. Refresh the page to check.' },
        { status: 503, headers: { ...NO_STORE, ...guard.headers } },
      );
    }

    return NextResponse.json(
      {
        turnId,
        turnIndex: Number(reserved.turnIndex),
        weekNumber,
        href: part3TurnHref(turnId),
        transcript,
        reply,
        countsAsEnglish,
        turnsUsed,
        turnsRemaining: Math.max(0, PART3_MAX_TURNS_PER_WEEK - turnsUsed),
      },
      { headers: { ...NO_STORE, ...guard.headers } },
    );
  } catch (err: unknown) {
    const failure = await providerFailureResponse({
      admin: supabase,
      endpoint: ENDPOINT,
      model: `${WHISPER_MODEL},${partnerFallbackUsed ? PARTNER_FALLBACK_MODEL : CHAT_MODEL}`,
      error: err,
      workSaved: finalisationStarted,
      workKind: 'recording',
    });
    statusCode = failure.status;
    errorMessage = failure.errorMessage;
    return failure.response;
  } finally {
    await logAiRequest(supabase, {
      endpoint: ENDPOINT,
      model: replySource
        ? partnerReplyLogLabel(`${WHISPER_MODEL},${partnerFallbackUsed ? PARTNER_FALLBACK_MODEL : CHAT_MODEL}`, replySource)
        : `${WHISPER_MODEL},${partnerFallbackUsed ? PARTNER_FALLBACK_MODEL : CHAT_MODEL}`,
      statusCode,
      latencyMs: Date.now() - startedAt,
      cacheHit: false,
      audioSeconds,
      inputChars,
      errorMessage,
    }, isSignedIn);
    if (reservation && !finalisationStarted && admin && userId) {
      // Close the reservation first so no late metadata can commit, then try
      // to remove its key. On an uncertain close, retain the ledger row for
      // recovery/Delete my data rather than guessing.
      try {
        const closed = await admin.rpc('finish_speaking_part3_upload', {
          p_user_id: userId,
          p_turn_id: reservation.turnId,
          p_success: false,
        });
        if (closed.error || closed.data !== true) {
          console.error('[speaking-part3] upload reservation could not be closed:', closed.error);
        }
        const parsed = parsePart3TurnPath(reservation.path);
        if (closed.data === true && !closed.error && uploadAttempted && !uploadConflicted
          && parsed?.userId === userId && parsed.turnId === reservation.turnId) {
          const cleanup = await admin.storage.from(PART3_BUCKET).remove([reservation.path]);
          if (cleanup.error) console.error('[speaking-part3] failed-upload cleanup failed:', cleanup.error);
        }
      } catch (error) {
        console.error('[speaking-part3] upload recovery failed:', error);
      }
    }
  }
}
