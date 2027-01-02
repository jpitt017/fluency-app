import { NextRequest, NextResponse } from 'next/server';
import { createGroqClient } from '@/lib/b1b2/groq-client';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { requireUploadEpochForFencedRequest } from '@/lib/b1b2/deletion-generation.mjs';
import { uploadEpochFailure } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { persistLearnerErrors } from '@/lib/b1b2/feedback-schema';
import { NoFeedbackError } from '@/lib/b1b2/model-marks.mjs';
import { evaluateSpeakingTranscript } from '@/lib/b1b2/speaking-evaluation';
import { buildPart3Feedback, guardPart3Better } from '@/lib/b1b2/part3-feedback.mjs';
import { NOT_HEARD_MESSAGE, fluencyFromWhisper, soundTips } from '@/lib/b1b2/speaking-feedback.mjs';
import { logAiRequest, logTranscriptionBackup } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { getWeek } from '@/lib/curriculum/syllabus';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { speakingSupportConfig } from '@/lib/curriculum/week-speaking-support';
import { recordWeekSubmission } from '@/lib/curriculum/week-models';
import { sanitizeLearnerText } from '@/lib/b1b2/prompt-guard';
import { talkPartLabel } from '@/lib/b1b2/talk-length.mjs';
import { parsePart3TurnPath, part3ContentTypeFromPath, readPart3Turns } from '@/lib/b1b2/speaking-part3.mjs';
import { isUnusableTranscript, stripLeadingCountdown } from '@/lib/b1b2/verbatim-transcription.mjs';
import { transcribeLearnerAudio } from '@/lib/b1b2/learner-transcription.mjs';
import { flagHardWords, LOW_CONFIDENCE, unclearWords } from '@/lib/b1b2/pronunciation-flags.mjs';
import {
  ipaForWord,
  pronunciationWeek,
  resolveKeyPhraseNotes,
} from '@/lib/curriculum/pronunciation-support.mjs';
import { learnerGrammar } from '@/lib/curriculum/learner-grammar';

const ENDPOINT = '/api/speaking/evaluate';
const MODEL_ID = 'openai/gpt-oss-120b';
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
const MAX_TRANSCRIPT_CHARS = 4000;

type SpeakingPartType = 'questions_about_you' | 'long_turn' | 'discuss_and_decide' | 'follow_up' | '';

function normalizePartType(raw: unknown): SpeakingPartType {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (
    s === 'questions_about_you' ||
    s === 'long_turn' ||
    s === 'discuss_and_decide' ||
    s === 'follow_up'
  ) {
    return s;
  }
  return '';
}

const PART_LABELS: Record<Exclude<SpeakingPartType, '' | 'long_turn'>, string> = {
  questions_about_you: 'Part 1: Questions about you (~1 min)',
  discuss_and_decide: 'Part 3: Discuss and decide (~3 min)',
  follow_up: 'Part 4: Follow-up questions (~2 min)',
};

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  let statusCode = 200;
  let cacheHit = false;
  let modelUsed: string = MODEL_ID;
  let audioSeconds = 0;
  let inputChars = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let errorMessage: string | null = null;
  let isSignedIn = false;
  const isAudio = (req.headers.get('content-type') || '').includes('multipart/form-data');

  try {
    if (isAudio) {
      try { await requireUploadEpochForFencedRequest(createAdminSupabase(), req.headers); }
      catch (error) {
        // A page from before a deletion on another device gets 409 with a code the
        // browser turns into one "reload" notice; other stale pages get 409; a
        // server problem gets 503 and a logged reason, never "refresh" in vain.
        const epochFailure = uploadEpochFailure(error, 'Please refresh the page before recording again.');
        console.error('[upload-epoch]', JSON.stringify({ endpoint: '/api/speaking/evaluate', status: epochFailure.status, reason: (error as { reason?: string })?.reason ?? 'unknown' }));
        statusCode = epochFailure.status;
        return NextResponse.json(epochFailure.body, { status: epochFailure.status });
      }
    }
    let weekNumber: number | null = null;
    let grammarWeek: number | null = null;
    // A topic from Practice, which is open for every published week.
    let practice = false;
    let transcript = '';
    let targetPhrase = '';
    let promptContext = '';
    // Task 20 · Part 3: the full conversation lets the feedback say whether
    // the learner asked a follow-up question and answered a disagreement.
    let conversation: { role: 'user' | 'assistant'; content: string }[] = [];
    let taskId = '';
    let lessonId = '';
    let audioPath = '';
    let mimeType = '';
    let partType: SpeakingPartType = '';
    let part3TurnId = '';
    let optionsList: string[] = [];
    let decisionTask = '';
    let selfCheckRatings: Record<string, unknown> = {};
    let cueLabels: string[] = [];
    let audioFile: File | null = null;
    let fluency = null;

    if (isAudio) {
      const form = await req.formData();
      audioFile = form.get('audio') as File | null;
      const rawWeek = form.get('weekNumber');
      if (rawWeek && /^\d+$/.test(String(rawWeek))) weekNumber = Number(rawWeek);
      const rawGrammarWeek = Number(form.get('grammarWeek'));
      if (Number.isInteger(rawGrammarWeek) && rawGrammarWeek >= 1 && rawGrammarWeek <= 32) {
        grammarWeek = rawGrammarWeek;
      }
      practice = form.get('source') === 'labs';
      targetPhrase = sanitizeLearnerText(form.get('targetPhrase'), 400).text;
      promptContext = sanitizeLearnerText(form.get('prompt'), 500).text;
      taskId = String(form.get('taskId') || '').trim();
      lessonId = String(form.get('lessonId') || '').trim();
      audioPath = String(form.get('audioPath') || '').trim();
      mimeType = String(form.get('mimeType') || audioFile?.type || '').trim();
      partType = normalizePartType(form.get('partType'));
      try {
        const parsedCues = JSON.parse(String(form.get('cueLabels') || '[]'));
        if (Array.isArray(parsedCues)) {
          cueLabels = parsedCues
            .map((c) => sanitizeLearnerText(c, 80).text)
            .filter(Boolean)
            .slice(0, 8);
        }
      } catch {
        /* ignore invalid cueLabels */
      }
      if (!audioFile || typeof audioFile.size !== 'number') {
        statusCode = 400;
        return NextResponse.json({ error: 'No audio file provided.' }, { status: 400 });
      }
      if (audioFile.size > MAX_AUDIO_BYTES) {
        statusCode = 413;
        return NextResponse.json(
          { error: 'Audio file exceeds the 10 MB limit.' },
          { status: 413 },
        );
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.weekNumber === 'number' && Number.isInteger(body.weekNumber)) {
        weekNumber = body.weekNumber;
      }
      if (
        typeof body.grammarWeek === 'number' &&
        Number.isInteger(body.grammarWeek) &&
        body.grammarWeek >= 1 &&
        body.grammarWeek <= 32
      ) {
        grammarWeek = body.grammarWeek;
      }
      transcript = sanitizeLearnerText(body.transcript, MAX_TRANSCRIPT_CHARS).text;
      if (Array.isArray(body.conversation)) {
        conversation = body.conversation
          .slice(0, 40)
          .map((entry: { role?: unknown; content?: unknown }) => ({
            role: entry?.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: sanitizeLearnerText(entry?.content, 2_000).text,
          }))
          .filter((entry) => entry.content);
      }
      practice = body.source === 'labs';
      targetPhrase = sanitizeLearnerText(body.targetPhrase, 400).text;
      promptContext = sanitizeLearnerText(body.prompt, 500).text;
      taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
      lessonId = typeof body.lessonId === 'string' ? body.lessonId.trim() : '';
      audioPath = typeof body.audioPath === 'string' ? body.audioPath.trim() : '';
      mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
      partType = normalizePartType(body.partType);
      part3TurnId = typeof body.part3TurnId === 'string' ? body.part3TurnId.toLowerCase() : '';
      if (Array.isArray(body.optionsList)) {
        optionsList = body.optionsList
          .map((item) => sanitizeLearnerText(item, 80).text)
          .filter(Boolean)
          .slice(0, 8);
      }
      if (typeof body.decisionTask === 'string') {
        decisionTask = sanitizeLearnerText(body.decisionTask, 180).text;
      }
      if (body.selfCheckRatings && typeof body.selfCheckRatings === 'object' && !Array.isArray(body.selfCheckRatings)) {
        selfCheckRatings = body.selfCheckRatings as Record<string, unknown>;
      }
      if (Array.isArray(body.cueLabels)) {
        cueLabels = body.cueLabels
          .map((c) => sanitizeLearnerText(c, 80).text)
          .filter(Boolean)
          .slice(0, 8);
      }
    }

    // Before the guard, so a closed week costs no AI check and saves nothing;
    // the page keeps the recording. The guard answers a signed-out request.
    const weeks = [...new Set([weekNumber, grammarWeek])].filter((week) => week !== null);
    const user = supabase && weeks.length ? (await supabase.auth.getUser()).data.user : null;
    for (const week of user ? weeks : []) {
      isSignedIn = true;
      const access = await checkWeekOpen({ client: supabase, userId: user?.id, week, practice });
      if (!access.ok) {
        statusCode = access.status;
        return NextResponse.json({ error: access.error }, { status: statusCode });
      }
    }

    const isOptionalPart =
      partType === 'questions_about_you' ||
      partType === 'discuss_and_decide' ||
      partType === 'follow_up';

    const weekTask = isAudio && weekNumber ? await loadLearnerWeek(weekNumber) : null;
    const weeklyTask = Boolean(
      isAudio &&
        !isOptionalPart &&
        weekTask &&
        weekNumber &&
        promptContext === sanitizeLearnerText(weekTask.speakingPrompt, 500).text,
    );
    // Dedicated weeks must use the saved-take route for the required long turn:
    // a direct lab POST cannot unlock the model or bypass their five-check ledger.
    // Optional Parts 1, 3, and 4 never complete the week on their own.
    if (weeklyTask && weekNumber && speakingSupportConfig(weekNumber)) {
      statusCode = 409;
      return NextResponse.json(
        { error: `Record this weekly task on the Week ${weekNumber} page.` },
        { status: 409 },
      );
    }

    // One request, one unit (task 34c · E2): the daily cap counts requests, so
    // audio and typed checks cost the same and a whole week fits one sitting.
    const guard = await enforceAiUsage(supabase, ENDPOINT, 1);
    isSignedIn = Boolean(guard.userId);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }
    if (!process.env.GROQ_API_KEY) {
      throw Object.assign(new Error('Speech service is not configured'), { status: 401 });
    }
    const groq = createGroqClient({ apiKey: process.env.GROQ_API_KEY });

    let transcriptionVar: { text?: string; words?: unknown; segments?: unknown } | null = null;
    if (audioFile) {
      // Verbatim transcription (docs/SPEAKING_TRANSCRIPTION.md): keep the learner's
      // errors in the transcript; word/segment timing feeds pronunciation flags.
      // One shared provider path (TRANSCRIPTION_PROVIDER, task 47).
      const transcription = (await transcribeLearnerAudio({ groq, file: audioFile })) as {
        text?: string;
        words?: unknown;
        segments?: unknown;
      };
      await logTranscriptionBackup(supabase, transcription, isSignedIn);
      transcriptionVar = transcription;
      transcript = sanitizeLearnerText(transcription.text ?? '', MAX_TRANSCRIPT_CHARS).text;
      if (partType === 'long_turn' || weeklyTask) transcript = stripLeadingCountdown(transcript);
      fluency = fluencyFromWhisper(transcript, transcription);
      audioSeconds = fluency.seconds ?? 0;
    }
    inputChars = transcript.length;
    // B2: empty/very-short/no-speech or a Whisper prompt echo is not a real transcript.
    if (isUnusableTranscript(transcript)) {
      statusCode = 400;
      return NextResponse.json(
        { error: NOT_HEARD_MESSAGE },
        { status: 400, headers: guard.headers },
      );
    }

    const effectiveWeek = grammarWeek ?? weekNumber;
    const includeInteractive = partType === 'discuss_and_decide';
    const evaluation = await evaluateSpeakingTranscript({
      groq,
      supabase,
      transcript,
      prompt: promptContext,
      targetPhrase,
      weekNumber: effectiveWeek,
      weekGrammar: getWeek(effectiveWeek ?? 0)?.mainGrammar ?? null,
      cueLabels,
      includeInteractive,
      partLabel: partType === 'long_turn' ? talkPartLabel(effectiveWeek) : partType ? PART_LABELS[partType] : undefined,
      optionsList: optionsList.length > 0 ? optionsList : undefined,
      decisionTask: decisionTask || undefined,
      conversation: includeInteractive && conversation.length ? conversation : null,
    });
    if (evaluation.marked === false) throw new NoFeedbackError();
    const { validated, structure, cuePoints, cueChecklist } = evaluation;
    // Task 41 · item 5: Part 3 Better never turns a mishearing into a new
    // error ("beet going" → "being going") and leaves a word Whisper heard
    // with low confidence unchanged. Other changes are kept.
    if (includeInteractive && validated.wordsToBetter) {
      const rawWords = Array.isArray(transcriptionVar?.words) ? transcriptionVar.words as { word?: unknown; probability?: unknown }[] : [];
      const unclearWords = rawWords
        .filter((entry) => typeof entry?.word === 'string' && typeof entry.probability === 'number' && entry.probability < LOW_CONFIDENCE)
        .map((entry) => String(entry.word).trim().toLowerCase().replace(/[^a-z']/g, ''))
        .filter(Boolean);
      const guarded = guardPart3Better(validated.wordsToBetter, { unclearWords });
      if (guarded.dropped.length) {
        const droppedAfter = new Set(guarded.dropped.map((change) => change.after.toLowerCase()));
        validated.wordsToBetter = guarded.wordsToBetter ?? null;
        validated.corrections = validated.corrections.filter((item) => ![...droppedAfter].some((after) => after.includes(item.corrected_sentence.toLowerCase())));
        if (Array.isArray(validated.tryTwoFixes)) {
          validated.tryTwoFixes = validated.tryTwoFixes.filter((fix: { after: string }) => !droppedAfter.has(fix.after.toLowerCase()));
        }
      }
    }
    const part3Feedback = includeInteractive ? buildPart3Feedback({
      conversation,
      options: optionsList,
      keyPhraseRating: Number.isInteger(selfCheckRatings.phrases)
        && Number(selfCheckRatings.phrases) >= 1 && Number(selfCheckRatings.phrases) <= 3
        ? Number(selfCheckRatings.phrases) : null,
      corrections: validated.corrections,
    }) : null;
    const partnerDisagreed = Boolean(part3Feedback?.partnerDisagreed);
    const feedbackInteraction = part3Feedback ? {
      followUp: part3Feedback.questionsAsked > 0,
      disagreement: partnerDisagreed && conversation.some((entry, index) => entry.role === 'assistant'
        && /\b(?:I disagree|I don't agree|I'm not sure about that|I see your point, but|That's a good point, but|I understand, but|however, I think|but I think)\b/i.test(entry.content)
        && conversation.slice(index + 1).some((later) => later.role === 'user')),
    } : validated.interaction ?? null;
    const feedbackSummary = part3Feedback?.strength ?? validated.feedback;
    const feedbackNextStep = part3Feedback?.nextStep ?? validated.nextStep;
    const feedbackAreas = part3Feedback ? {
      ...validated.areas,
      discourse_management: {
        ...validated.areas.discourse_management,
        strength: part3Feedback.strength,
        improvement: part3Feedback.discourseTip,
      },
      interactive_communication: validated.areas.interactive_communication
        ? { ...validated.areas.interactive_communication, strength: part3Feedback.strength, improvement: part3Feedback.nextStep }
        : null,
    } : validated.areas;
    cacheHit = evaluation.cacheHit;
    modelUsed = evaluation.fallbackUsed ? 'openai/gpt-oss-20b' : MODEL_ID;
    promptTokens = evaluation.promptTokens;
    completionTokens = evaluation.completionTokens;
    const cleanedTranscript = validated.cleanedTranscript || transcript;
    const uiCorrections = validated.corrections.map((c) => ({
      ...c,
      alternative: c.corrected_sentence,
    }));
    // Task 49 (4.1): the transcript may have misheard these words, so they get
    // no sound tip.
    const unclear = unclearWords({ result: transcriptionVar, transcript: cleanedTranscript, excludeWords: validated.repairedWords });
    const sounds = soundTips(cleanedTranscript, {
      excludeWords: [...validated.repairedWords, ...unclear],
      weekNumber: effectiveWeek,
    });
    // Task 30 · pronunciation: word confidence from the verbatim transcription
    // plus this task's key phrases — at most three words with authored British
    // IPA. Never a score, never a percentage, never an accent judgement.
    const weekPronunciation = pronunciationWeek(effectiveWeek ?? 0);
    const keyPhrasePool = [
      ...new Set([
        ...targetPhrase
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        ...(weekPronunciation?.keyPhrases.map((item) => item.phrase) ?? []),
      ]),
    ];
    // This route has no try 1 to compare with, so no word is flagged from here.
    const hardWords = flagHardWords({
      result: transcriptionVar,
      transcript: cleanedTranscript,
      keyPhrases: keyPhrasePool,
      excludeWords: validated.repairedWords,
      ipaLookup: ipaForWord,
    });
    const unclearPhrases = [
      ...new Set(
        hardWords
          .filter((item) => item.reason === 'keyPhrase' && item.phrase)
          .map((item) => item.phrase as string),
      ),
    ];
    const pronunciation = {
      hardWords,
      keyPhrases: resolveKeyPhraseNotes(
        effectiveWeek ?? 0,
        unclearPhrases,
        learnerGrammar(effectiveWeek ?? 0)?.sayIt ?? [],
      ),
    };
    const wordCount = cleanedTranscript.split(/\s+/).filter(Boolean).length;
    let savedAttemptId: string | null = null;
    let discussionSaved = false;
    let newBadges: string[] = [];

    if (supabase && guard.userId) {
      // Labs speaking used to be stored only when the request carried an
      // old-course `task_id`, which the UI never sent — so a completed Labs
      // take left no trace in the learner's account. 0090 lets the row carry a
      // syllabus week and a source instead, and this keeps every signed-in take.
      const savedWeek = typeof effectiveWeek === 'number' && Number.isInteger(effectiveWeek)
        && effectiveWeek >= 1 && effectiveWeek <= 32
        ? effectiveWeek
        : null;
      const savedSource = 'labs';
      // A spoken Part 3 saves its recordings through the reserved turn keys,
      // so the server attaches the learner's latest saved turn for the week
      // instead of trusting a client-supplied Storage path.
      let part3AudioPath: string | null = null;
      if (partType === 'discuss_and_decide' && savedWeek) {
        // From Week 5: the latest turn of this place's own conversation.
        const { data: turn, error: turnError } = await readPart3Turns(savedWeek, practice ? 'labs' : 'week', (ofSource) => ofSource(supabase
          .from('speaking_part3_turns')
          .select('id,recording_path')
          .eq('user_id', guard.userId)
          .eq('week_number', savedWeek)
          .eq('status', 'ready'))
          .order('turn_index', { ascending: false })
          .limit(1)
          .maybeSingle());
        // A pre-0100 schema has no such table; the feedback can still be
        // saved, but it is not a finished discussion. A newer turn from
        // another tab also must not be completed using this tab's transcript.
        if (!turnError && turn) {
          const parsed = parsePart3TurnPath(turn.recording_path);
          if (parsed && parsed.userId === guard.userId.toLowerCase() && parsed.weekNumber === savedWeek
            && parsed.turnId === String(turn.id).toLowerCase()
            && (!part3TurnId || part3TurnId === parsed.turnId)) {
            part3AudioPath = turn.recording_path;
          }
        }
      }
      if (taskId || savedWeek) {
        const { data: inserted, error: insertError } = await supabase
          .from('speaking_attempts')
          .insert({
            user_id: guard.userId,
            ...(taskId ? { task_id: taskId } : {}),
            ...(savedWeek ? { week_number: savedWeek, source: savedSource } : {}),
            lesson_id: lessonId || null,
            audio_path: (part3AudioPath ?? (partType === 'discuss_and_decide' ? null : audioPath)) || null,
            mime_type: ((part3AudioPath ? part3ContentTypeFromPath(part3AudioPath) : null) ?? mimeType) || null,
            duration_seconds:
              fluency?.seconds != null ? Math.max(1, Math.round(fluency.seconds)) : null,
            transcript: cleanedTranscript,
            word_count: wordCount,
            fluency: validated.areas.discourse_management.score,
            lexical_range: validated.areas.grammar_and_vocabulary.score,
            grammar_accuracy: validated.areas.grammar_and_vocabulary.score,
            coherence: validated.areas.discourse_management.score,
            pronunciation: null,
            overall: null,
            feedback: {
              summary: feedbackSummary,
              taskTips: validated.taskTips,
              targetChecklist: validated.targetChecklist,
              grammarTip: validated.grammarTip,
              nextStep: feedbackNextStep,
              improvedResponse: validated.improvedResponse,
              wordsToBetter: validated.wordsToBetter ?? null,
              tryTwoFixes: validated.tryTwoFixes ?? [],
              pronunciation,
              highlights: validated.highlights,
              showExampleFirst: validated.showExampleFirst,
              examplePromptMessage: validated.examplePromptMessage,
              tips: validated.tips,
              corrections: uiCorrections,
              errorPatterns: validated.errorPatterns,
              areas: feedbackAreas,
              // Part 3 facts and coaching are checked against learner turns;
              // unsupported partner-disagreement claims are never persisted.
              interaction: feedbackInteraction,
              part3Feedback,
              // Persist which weekly audio was the required long turn; other
              // Labs/optional-part recordings cannot complete Part 2 by accident.
              partType: weeklyTask ? 'long_turn' : partType || null,
              structure,
              cuePoints,
              cueChecklist,
              fluency,
              soundTips: sounds,
            },
            strengths: validated.strengths,
            improvements: validated.improvements,
            status: 'evaluated',
            ai_model: modelUsed,
            evaluated_at: new Date().toISOString(),
          })
          .select('id')
          .single();
        if (!insertError && inserted) {
          savedAttemptId = inserted.id;
          discussionSaved = partType === 'discuss_and_decide' && Boolean(part3AudioPath);
          const { data: badgeCodes } = await supabase.rpc('evaluate_badges');
          if (Array.isArray(badgeCodes)) {
            newBadges = badgeCodes.filter((c): c is string => typeof c === 'string');
          }
        }
      }
      // The week's grammar gets the first new Review card (requirement 3b).
      await persistLearnerErrors(supabase, {
        userId: guard.userId,
        sourceType: 'speaking',
        sourceId: savedAttemptId,
        lessonId: lessonId || null,
        sourceText: cleanedTranscript,
        sourceWordCount: wordCount,
        weekGrammar: weekNumber ? getWeek(weekNumber)?.mainGrammar ?? null : null,
        corrections: validated.corrections,
      });
    }

    const modelAnswer =
      weeklyTask && guard.userId
        ? await recordWeekSubmission(guard.userId, weekNumber, 'speaking')
        : null;
    return NextResponse.json(
      {
        modelAnswer,
        weekRecorded: weeklyTask ? Boolean(modelAnswer) : weekTask && !isOptionalPart ? false : null,
        supportSaved: null,
        attemptId: savedAttemptId,
        discussionSaved: partType === 'discuss_and_decide' ? discussionSaved : null,
        transcript: cleanedTranscript,
        taskTips: validated.taskTips,
        targetChecklist: validated.targetChecklist,
        grammarTip: validated.grammarTip,
        nextStep: feedbackNextStep,
        improvedResponse: validated.improvedResponse,
        wordsToBetter: validated.wordsToBetter ?? null,
        tryTwoFixes: validated.tryTwoFixes ?? [],
        pronunciation,
        highlights: validated.highlights,
        showExampleFirst: validated.showExampleFirst,
        examplePromptMessage: validated.examplePromptMessage,
        feedback: feedbackSummary,
        strengths: validated.strengths,
        improvements: validated.improvements,
        corrections: uiCorrections,
        errorPatterns: validated.errorPatterns,
        tips: validated.tips,
        areas: feedbackAreas,
        interaction: feedbackInteraction,
        part3Feedback,
        structure,
        cuePoints,
        cueChecklist,
        fluency,
        soundTips: sounds,
        transcriptionNote:
          'The AI reads what you said and checks your ideas, grammar and words. Pronunciation is marked by your teacher only.',
        newBadges,
        cached: cacheHit,
      },
      { headers: guard.headers },
    );
  } catch (err: unknown) {
    const failure = await providerFailureResponse({
      admin: supabase,
      endpoint: ENDPOINT,
      model: MODEL_ID,
      error: err,
      workSaved: false,
      workKind: isAudio ? 'recording' : 'text',
    });
    statusCode = failure.status;
    errorMessage = failure.errorMessage;
    return failure.response;
  } finally {
    await logAiRequest(supabase, {
      endpoint: ENDPOINT,
      model: modelUsed,
      statusCode,
      latencyMs: Date.now() - startedAt,
      cacheHit,
      audioSeconds,
      inputChars,
      promptTokens,
      completionTokens,
      errorMessage,
    }, isSignedIn);
  }
}
