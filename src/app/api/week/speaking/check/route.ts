import { NextRequest, NextResponse } from 'next/server';
import { createGroqClient } from '@/lib/b1b2/groq-client';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { MARKS_VERSION, NoFeedbackError } from '@/lib/b1b2/model-marks.mjs';
import { evaluateSpeakingTranscript } from '@/lib/b1b2/speaking-evaluation';
import {
  cueChecklistFromEvidence,
  detectUsedHighlights,
  NOT_HEARD_MESSAGE,
  fluencyFromWhisper,
  isTooShortRecording,
  soundTips,
  structureUsed,
} from '@/lib/b1b2/speaking-feedback.mjs';
import { detectUsedFixes } from '@/lib/b1b2/speaking-corrections.mjs';
import { stripLeadingCountdown } from '@/lib/b1b2/verbatim-transcription.mjs';
import { transcribeLearnerAudio } from '@/lib/b1b2/learner-transcription.mjs';
import { flagHardWords, unclearWords } from '@/lib/b1b2/pronunciation-flags.mjs';
import {
  ipaForWord,
  pronunciationWeek,
  resolveKeyPhraseNotes,
} from '@/lib/curriculum/pronunciation-support.mjs';
import { learnerGrammar } from '@/lib/curriculum/learner-grammar';
import { getWeek } from '@/lib/curriculum/syllabus';
import { RECORDING_DELETED_MESSAGE, isRecordingDeleted } from '@/lib/b1b2/recording-retention.mjs';
import { parseWeekSpeakingTakePath } from '@/lib/b1b2/week-speaking-recordings.mjs';
import { finishAfterAiFailure, finishUnheard, giveBackLostChecks, isUnreadableRecording } from '@/lib/b1b2/week-speaking-checks.mjs';
import { sanitizeLearnerText } from '@/lib/b1b2/prompt-guard';
import { talkPartLabel } from '@/lib/b1b2/talk-length.mjs';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { logAiRequest, logTranscriptionBackup } from '@/lib/b1b2/observability';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { speakingSupportConfig } from '@/lib/curriculum/week-speaking-support';
import { checkWeekOpen } from '@/lib/curriculum/week-access';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENDPOINT = '/api/speaking/evaluate';
const NO_STORE = { 'cache-control': 'private, no-store' };
type Outcome = 'cancelled' | 'failed' | 'unheard' | null;

/** Atomically reserve one of the five checks, then charge the normal AI quota. */
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  const admin = createAdminSupabase();
  let userId = '';
  let checkId = '';
  let takeId = '';
  let reservedTake: { kind: string; week: number } | null = null;
  // Each of these gives the weekly check back (week-speaking-checks.mjs).
  let outcome: Outcome = null;
  let statusCode = 200;
  let cacheHit = false;
  let modelUsed = 'openai/gpt-oss-120b';
  let seconds = 0;
  let inputChars = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let errorMessage: string | null = null;
  try {
    if (!supabase || !admin) {
      statusCode = 503;
      return NextResponse.json(
        { error: 'Checking is temporarily unavailable.' },
        { status: statusCode, headers: NO_STORE },
      );
    }
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      statusCode = 401;
      return NextResponse.json(
        { error: 'Sign in to check your recording.' },
        { status: statusCode, headers: NO_STORE },
      );
    }
    userId = user.id;
    const body = (await req.json().catch(() => ({}))) as { takeId?: unknown };
    takeId = typeof body.takeId === 'string' ? body.takeId : '';
    if (!UUID.test(takeId)) {
      statusCode = 400;
      return NextResponse.json(
        { error: 'Recording not found.' },
        { status: statusCode, headers: NO_STORE },
      );
    }
    const owned = await admin.from('week_speaking_takes').select('week_number').eq('id', takeId).eq('user_id', user.id).maybeSingle();
    if (owned.data) {
      // Before a check is reserved. The saved recording stays as it is.
      const access = await checkWeekOpen({ client: supabase, userId: user.id, week: Number(owned.data.week_number) });
      if (!access.ok) {
        statusCode = access.status;
        return NextResponse.json({ error: access.error }, { status: statusCode, headers: NO_STORE });
      }
    }
    if (owned.data) await giveBackLostChecks(admin, { userId: user.id, weekNumber: owned.data.week_number });
    checkId = crypto.randomUUID();
    const reserved = await admin.rpc('reserve_week_speaking_check', {
      p_user_id: user.id,
      p_take_id: takeId,
      p_check_id: checkId,
    });
    if (reserved.error || !reserved.data) {
      checkId = '';
      statusCode = 409;
      return NextResponse.json(
        { error: 'This recording cannot be checked now. Refresh the page and check your remaining checks.' },
        { status: statusCode, headers: NO_STORE },
      );
    }
    // Until the normal quota is charged, any failure cancels the reservation.
    outcome = 'cancelled';
    const info = reserved.data as {
      path: string;
      kind: 'first' | 'retry' | 'structure';
      week: number;
      attemptId: string;
      sourceTakeId: string | null;
    };
    reservedTake = info;
    const parsed = parseWeekSpeakingTakePath(info.path);
    const config = speakingSupportConfig(info.week);
    const week = await loadLearnerWeek(info.week);
    if (
      !parsed ||
      parsed.userId !== user.id ||
      parsed.takeId !== takeId ||
      parsed.attemptId !== info.attemptId ||
      parsed.weekNumber !== info.week ||
      !config ||
      !week
    ) {
      throw new Error('Invalid weekly speaking reservation');
    }
    const { data: take, error: takeError } = await admin
      .from('week_speaking_takes')
      .select('selected_phrases,created_at')
      .eq('id', takeId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (takeError || !take) throw new Error('Weekly recording not found');
    if (await isRecordingDeleted(admin, { path: info.path, createdAt: take.created_at, weekly: true })) {
      // An unchecked retry blocks the next try until a check of it has failed.
      if (info.kind === 'retry') outcome = 'failed';
      statusCode = 410;
      return NextResponse.json({ error: RECORDING_DELETED_MESSAGE }, { status: statusCode, headers: NO_STORE });
    }

    let targetStructure = '';
    let sourceHighlights: Array<{ substring: string; label?: string }> = [];
    // Words try 1 may have misheard: a word is flagged only if try 2 mishears it too.
    let firstTryUnclear: string[] = [];
    let sourceFixes: Array<{ before: string; after: string; reason: string }> = [];
    if (info.kind === 'structure') {
      const source = await admin
        .from('week_speaking_takes')
        .select('feedback')
        .eq('id', info.sourceTakeId)
        .eq('user_id', user.id)
        .maybeSingle();
      targetStructure =
        typeof source.data?.feedback?.structure?.structure === 'string'
          ? source.data.feedback.structure.structure
          : '';
      if (source.error || !targetStructure) throw new Error('The sentence structure is unavailable');
    } else if (info.kind === 'retry' && info.sourceTakeId && UUID.test(info.sourceTakeId)) {
      const source = await admin
        .from('week_speaking_takes')
        .select('feedback')
        .eq('id', info.sourceTakeId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (Array.isArray(source.data?.feedback?.pronunciation?.unclearWords)) {
        firstTryUnclear = (source.data.feedback.pronunciation.unclearWords as unknown[])
          .filter((word): word is string => typeof word === 'string');
      }
      if (Array.isArray(source.data?.feedback?.highlights)) {
        sourceHighlights = (source.data.feedback.highlights as Array<{
          substring?: unknown;
          label?: unknown;
        }>)
          .filter((h) => typeof h?.substring === 'string' && h.substring.trim().length > 0)
          .map((h) => ({
            substring: String(h.substring).trim(),
            label: typeof h.label === 'string' ? h.label : String(h.substring).trim(),
          }));
      }
      // The first take's ranked try-2 fixes, so this retry can say exactly
      // which of them the learner really used (task 30). Legacy first takes
      // have none, and then no claim is made at all.
      if (Array.isArray(source.data?.feedback?.tryTwoFixes)) {
        sourceFixes = (source.data.feedback.tryTwoFixes as Array<{
          before?: unknown;
          after?: unknown;
          reason?: unknown;
        }>)
          .filter((fix) => typeof fix?.before === 'string' && typeof fix?.after === 'string')
          .map((fix) => ({
            before: String(fix.before),
            after: String(fix.after),
            reason: typeof fix.reason === 'string' ? fix.reason : '',
          }));
      }
    }

    const downloaded = await admin.storage.from('speaking-recordings').download(info.path);
    if (downloaded.error || !downloaded.data) throw new Error('The saved recording is unavailable');
    if (!process.env.GROQ_API_KEY) {
      throw Object.assign(new Error('Speech service is not configured'), { status: 401 });
    }

    // One request, one unit (task 34c · E2).
    const guard = await enforceAiUsage(supabase, ENDPOINT, 1);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }
    outcome = 'failed';
    const groq = createGroqClient({ apiKey: process.env.GROQ_API_KEY });
    const mime = parsed.extension === 'm4a' ? 'audio/mp4' : `audio/${parsed.extension}`;
    const audio = new File([downloaded.data], `recording.${parsed.extension}`, { type: mime });
    // Verbatim settings (docs/SPEAKING_TRANSCRIPTION.md): the learner's errors
    // stay in the transcript, and word/segment timing feeds the pronunciation
    // flags below. One shared provider path (TRANSCRIPTION_PROVIDER, task 47).
    const notHeard = (reason: string) => {
      statusCode = 400;
      outcome = 'unheard';
      errorMessage = reason;
      return NextResponse.json(
        { error: NOT_HEARD_MESSAGE },
        { status: statusCode, headers: { ...NO_STORE, ...guard.headers } },
      );
    };
    let transcription: { text?: string; words?: unknown; segments?: unknown };
    try {
      transcription = await transcribeLearnerAudio({ groq, file: audio });
    } catch (error) {
      if (isUnreadableRecording(error)) return notHeard('Recording could not be opened');
      throw error;
    }
    await logTranscriptionBackup(supabase, transcription, Boolean(userId));
    const transcribedText = sanitizeLearnerText(transcription.text, 4000).text;
    const transcript = info.kind === 'structure' ? transcribedText : stripLeadingCountdown(transcribedText);
    inputChars = transcript.length;
    const fluency = fluencyFromWhisper(transcript, transcription);
    seconds = fluency.seconds ?? 0;
    // E1 (task 34c): no usable transcript, or under ~2 seconds of speech, is not
    // a take. The check is given back and the recording is set aside, so the
    // learner can record again at once and it is not one of their tries.
    if (!transcript || isTooShortRecording(fluency)) {
      return notHeard(transcript ? 'Recording too short' : 'No speech detected');
    }

    let feedback: Record<string, unknown>;
    if (info.kind === 'structure') {
      feedback = {
        transcript,
        structure: targetStructure,
        used: structureUsed(transcript, targetStructure),
      };
    } else {
      const phrases = Array.isArray(take.selected_phrases)
        ? take.selected_phrases.filter((item: unknown): item is string => typeof item === 'string')
        : [];
      const evaluation = await evaluateSpeakingTranscript({
        groq,
        supabase,
        transcript,
        prompt: week.speakingPrompt,
        targetPhrase: phrases.join(', '),
        weekNumber: info.week,
        weekGrammar: getWeek(info.week)?.mainGrammar ?? null,
        cueLabels: config.planNotes,
        partLabel: talkPartLabel(info.week),
      });
      cacheHit = evaluation.cacheHit;
      if (evaluation.marked === false) throw new NoFeedbackError();
      modelUsed = evaluation.fallbackUsed ? 'openai/gpt-oss-20b' : 'openai/gpt-oss-120b';
      promptTokens = evaluation.promptTokens;
      completionTokens = evaluation.completionTokens;
      const cleanedTranscript =
        typeof evaluation.validated?.cleanedTranscript === 'string' &&
        evaluation.validated.cleanedTranscript.trim()
          ? evaluation.validated.cleanedTranscript
          : transcript;
      const repairedWords = Array.isArray(evaluation.validated?.repairedWords)
        ? evaluation.validated.repairedWords
        : [];
      const cueChecklist =
        evaluation.cueChecklist ??
        cueChecklistFromEvidence(evaluation.cuePoints, cleanedTranscript, config.planNotes);
      const highlightsToReport =
        sourceHighlights.length > 0
          ? sourceHighlights
          : phrases.map((p) => ({ substring: p, label: p }));
      const usedHighlights =
        info.kind === 'retry' && highlightsToReport.length > 0
          ? detectUsedHighlights(cleanedTranscript, highlightsToReport)
          : [];
      // Task 30 · pronunciation: word-level confidence plus key phrases that
      // did not come through, capped at three words, each with authored
      // British IPA. No score, no percentage, no accent judgement.
      const weekPronunciation = pronunciationWeek(info.week);
      const keyPhrasePool = [
        ...new Set([
          ...phrases,
          ...(weekPronunciation?.keyPhrases.map((item) => item.phrase) ?? []),
          ...config.noticePhrases,
        ]),
      ];
      const hardWords = flagHardWords({
        result: transcription,
        transcript: cleanedTranscript,
        keyPhrases: keyPhrasePool,
        excludeWords: repairedWords,
        ipaLookup: ipaForWord,
        firstTryUnclear,
      });
      const unclear = unclearWords({ result: transcription, transcript: cleanedTranscript, excludeWords: repairedWords });
      const unclearPhrases = [
        ...new Set(
          hardWords
            .filter((item) => item.reason === 'keyPhrase' && item.phrase)
            .map((item) => item.phrase as string),
        ),
      ];
      const keyPhraseNotes = resolveKeyPhraseNotes(
        info.week,
        unclearPhrases,
        learnerGrammar(info.week)?.sayIt ?? [],
      );
      const pronunciation = { hardWords, keyPhrases: keyPhraseNotes, unclearWords: unclear };
      // Honest try-2 credit: which of the first take's three fixes are really
      // in this transcript. `used: null` means "cannot tell" and is never
      // shown as a ✓.
      const fixesUsed =
        info.kind === 'retry' && sourceFixes.length
          ? detectUsedFixes(cleanedTranscript, sourceFixes)
          : [];
      feedback = {
        transcript: cleanedTranscript,
        summary: evaluation.validated.feedback,
        feedback: evaluation.validated.feedback,
        nextStep:
          evaluation.validated.nextStep ??
          evaluation.validated.improvements?.[0] ??
          evaluation.validated.areas?.grammar_and_vocabulary?.improvement ??
          null,
        targetChecklist: evaluation.validated.targetChecklist,
        grammarTip: evaluation.validated.grammarTip,
        areas: evaluation.validated.areas ?? null,
        marksVersion: MARKS_VERSION,
        improvedResponse: evaluation.validated.improvedResponse ?? null,
        highlights: evaluation.validated.highlights ?? [],
        ...(info.kind === 'retry' ? { usedHighlights } : {}),
        ...(info.kind === 'retry' && fixesUsed.length ? { fixesUsed } : {}),
        taskTips: evaluation.validated.taskTips,
        wordsToBetter: evaluation.validated.wordsToBetter ?? null,
        // A retry teaches from the FIRST take's fixes (fixesUsed above); its
        // own fixes would be shown in the wrong step ("try 2" while in it).
        tryTwoFixes: (() => {
          if (info.kind === 'retry') return [];
          const ranked = evaluation.validated.tryTwoFixes ?? [];
          if (ranked.length > 0) return ranked;
          // A1: ensure the first screen has a concrete fix when the evaluation
          // found a real correction but did not rank it as a try-2 fix.
          const c = (evaluation.validated.corrections ?? []).find((x) => x?.original && x?.corrected_sentence && x.original !== x.corrected_sentence);
          if (c) return [{ before: c.original, after: c.corrected_sentence, reason: c.explanation || 'Try this in your next recording.' }];
          const ch = (evaluation.validated.wordsToBetter?.changes ?? []).find((x) => x?.before && x?.after && x.before !== x.after);
          if (ch) return [{ before: ch.before, after: ch.after, reason: ch.reason || 'Try this in your next recording.' }];
          return [];
        })(),
        pronunciation,
        showExampleFirst: Boolean(evaluation.validated.showExampleFirst),
        examplePromptMessage: evaluation.validated.examplePromptMessage ?? null,
        corrections: evaluation.validated.corrections ?? [],
        structure: evaluation.structure,
        cuePoints: evaluation.cuePoints,
        cueChecklist,
        fluency,
        soundTips: soundTips(cleanedTranscript, {
          excludeWords: [...repairedWords, ...unclear],
          weekNumber: info.week,
        }),
      };
    }
    const finalTranscript =
      typeof feedback.transcript === 'string' && feedback.transcript.trim()
        ? feedback.transcript
        : transcript;
    const saved = await admin.rpc('finish_week_speaking_check', {
      p_user_id: user.id,
      p_check_id: checkId,
      p_status: 'succeeded',
      p_transcript: finalTranscript,
      p_feedback: feedback,
    });
    if (saved.error || saved.data !== true) {
      statusCode = 503;
      return NextResponse.json(
        { error: 'Your feedback may have been saved. Refresh the page to check.' },
        { status: statusCode, headers: { ...NO_STORE, ...guard.headers } },
      );
    }
    outcome = null;
    return NextResponse.json(
      { ...feedback, takeId, weekRecorded: info.kind === 'first' ? true : null },
      { headers: { ...NO_STORE, ...guard.headers } },
    );
  } catch (cause) {
    const failure = await providerFailureResponse({
      admin: supabase,
      endpoint: '/api/week/speaking/check',
      model: modelUsed,
      error: cause,
      workSaved: true,
      workKind: 'recording',
    });
    statusCode = failure.status;
    errorMessage = failure.errorMessage;
    return failure.response;
  } finally {
    const ended = outcome as Outcome;
    if (ended && checkId && userId && admin) {
      const check = { userId, checkId, takeId };
      if (ended === 'failed') {
        await finishAfterAiFailure(admin, check);
      } else if (ended === 'unheard' && reservedTake) {
        await finishUnheard(admin, { ...check, weekNumber: reservedTake.week, kind: reservedTake.kind });
      } else {
        const result = await admin.rpc('finish_week_speaking_check', {
          p_user_id: userId,
          p_check_id: checkId,
          p_status: ended,
          p_transcript: null,
          p_feedback: null,
        });
        if (result.error || result.data !== true) {
          console.error('[week-speaking] check finalisation failed:', result.error);
        }
      }
    }
    await logAiRequest(
      supabase,
      {
        endpoint: '/api/week/speaking/check',
        model: modelUsed,
        statusCode,
        latencyMs: Date.now() - startedAt,
        cacheHit,
        audioSeconds: seconds,
        inputChars,
        promptTokens,
        completionTokens,
        errorMessage,
      },
      Boolean(userId),
    );
  }
}
