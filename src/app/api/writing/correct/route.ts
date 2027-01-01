import { draftMostlyCopiesExamples } from '@/lib/curriculum/week-writing-support.mjs';
import { WRITING_OWN_WORDS } from '@/lib/curriculum/learner-messages.mjs';
import { NextRequest, NextResponse } from 'next/server';
import { createGroqClient, type GroqClient } from '@/lib/b1b2/groq-client';
import { weekDetails } from '@/lib/curriculum/content/week-details.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { buildEvalCacheKey, readEvalCache, writeEvalCache } from '@/lib/b1b2/eval-cache';
import {
  persistLearnerErrors,
  validateWritingFeedback,
  writingTargetLevelForWeek,
  type WritingFeedback,
  type WritingWeekGoals,
} from '@/lib/b1b2/feedback-schema';
import { proposeWritingFeedback } from '@/lib/b1b2/writing-evaluation';
import { MARKS_VERSION, NoFeedbackError } from '@/lib/b1b2/model-marks.mjs';
import { verifiedWritingFeedback } from '@/lib/b1b2/verify-writing-feedback';
import { logAiRequest } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { loadLearnerWeek, type LearnerWeek } from '@/lib/curriculum/learner-week';
import { getWeek } from '@/lib/curriculum/syllabus';
import { modelFor, recordWeekSubmission } from '@/lib/curriculum/week-models';
import { writingLabModel, writingLabWordRange } from '@/lib/curriculum/writing-lab-tasks.mjs';
import { getViewer } from '@/lib/b1b2/data';
import { canViewWeek } from '@/lib/curriculum/week-content-status.mjs';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { saveDraft } from '@/lib/curriculum/work-storage';
import { isSyllabusWeek } from '@/lib/curriculum/week-done.mjs';
import { sanitizeLearnerText } from '@/lib/b1b2/prompt-guard';
import { submissionSaveTarget } from '@/lib/b1b2/writing-save-target.mjs';
import { isPlacementWritingPrompt } from '@/lib/b1b2/placement-writing.mjs';
import { targetWordFeedback } from '@/lib/b1b2/writing-feedback-quality.mjs';
import { findWeekGrammarCandidates } from '@/lib/b1b2/week-grammar-candidates.mjs';
import { draftProgress } from '@/lib/b1b2/writing-edits.mjs';
import { weekGrammarBrief } from '@/lib/curriculum/week-grammar.mjs';

const ENDPOINT = '/api/writing/correct';
const MODEL_ID = 'openai/gpt-oss-120b';
const MAX_WRITING_CHARS = 3000;

function getGroqClient(): GroqClient {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  return createGroqClient({ apiKey });
}

function buildWeekWritingGoals(weekNumber: number | null, weekTask: LearnerWeek | null): WritingWeekGoals | undefined {
  if (!weekNumber || !weekTask) return undefined;
  const staticWeek = weekDetails.weeks.find((w) => w.number === weekNumber);
  const inputParts: string[] = [];
  if (weekTask.writingInputEmail) {
    inputParts.push(
      `Email from ${weekTask.writingInputEmail.from}:\n"${weekTask.writingInputEmail.body}"\nYour four notes to cover: ${weekTask.writingInputEmail.notes.join(' | ')}`,
    );
  }
  if (weekTask.writingCallForArticles) {
    inputParts.push(
      `${weekTask.writingCallForArticles.heading}:\n${weekTask.writingCallForArticles.body}`,
    );
  }
  return {
    weekNumber,
    readerAndPurpose: staticWeek?.writing.readerAndPurpose,
    requiredPoints: weekTask.writingInputEmail
      ? weekTask.writingInputEmail.notes
      : staticWeek?.writing.requiredPoints,
    linkers: staticWeek?.writing.linkers,
    grammar: staticWeek?.writing.grammar,
    featuredWords: staticWeek?.writing.featuredWords,
    paragraphPlan: staticWeek?.writing.planFrame,
    inputContext: inputParts.length > 0 ? inputParts.join('\n\n') : undefined,
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DraftEdit = { original: string; corrected_sentence: string; error_category?: string };

/** The learner's own Draft 1 and its fixes. Drafts saved before Task 44 only
 * have the three fixes shown. Without it, Draft 2 is still checked. */
async function loadFirstDraft(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  userId: string,
  id: string,
): Promise<{ text: string; edits: DraftEdit[] } | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase
      .from('writing_submissions')
      .select('body, feedback, corrections')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!data || typeof data.body !== 'string') return null;
    const all = (data.feedback as { allCorrections?: unknown } | null)?.allCorrections;
    const saved: unknown[] = Array.isArray(all) ? all : Array.isArray(data.corrections) ? data.corrections : [];
    const edits = saved.filter((edit): edit is DraftEdit => Boolean(edit) && typeof edit === 'object'
      && typeof (edit as DraftEdit).original === 'string' && typeof (edit as DraftEdit).corrected_sentence === 'string');
    return { text: data.body, edits };
  } catch {
    return null;
  }
}

interface WritingCorrectBody {
  weekNumber?: number;
  text?: string;
  prompt?: string;
  targetKeywords?: string[];
  taskId?: string;
  labTaskId?: string;
  lessonId?: string;
  revisedFrom?: string;
  variety?: 'British' | 'American' | 'International';
  /** 'week' or 'labs'; defaults to 'week' when a week number is present. */
  source?: 'week' | 'labs' | 'lesson';
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  const supabase = await createServerSupabase();
  let statusCode = 200;
  let cacheHit = false;
  let modelUsed: string = MODEL_ID;
  let inputChars = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let errorMessage: string | null = null;
  let isSignedIn = false;

  try {
    const body = (await req.json().catch(() => ({}))) as WritingCorrectBody;
    const weekNumber = Number.isInteger(body.weekNumber) ? body.weekNumber! : null;

    // Writing for a week is checked, saved and counted only when that week is
    // open: the same rule as the weekly exercises. This comes first, so a refusal
    // costs no AI check. The learner's working draft is not touched. A text with
    // no week is free writing. The guard below answers a signed-out request.
    const user = supabase && weekNumber !== null ? (await supabase.auth.getUser()).data.user : null;
    if (supabase && user && weekNumber !== null) {
      isSignedIn = true;
      const access = await checkWeekOpen({ client: supabase, userId: user.id, week: weekNumber });
      if (!access.ok) {
        statusCode = access.status;
        return NextResponse.json({ error: access.error }, { status: statusCode });
      }
    }

    // One request, one unit (task 34c · E2).
    const guard = await enforceAiUsage(supabase, ENDPOINT, 1);
    isSignedIn = Boolean(guard.userId);
    if (!guard.allowed && guard.response) {
      statusCode = guard.response.status;
      return guard.response;
    }

    const rawLength = String(body.text ?? '').trim().length;
    if (rawLength > MAX_WRITING_CHARS) {
      statusCode = 400;
      return NextResponse.json(
        { error: `Text exceeds the ${MAX_WRITING_CHARS.toLocaleString()}-character limit.` },
        { status: 400, headers: guard.headers },
      );
    }

    // Paragraphs are part of the writing: they are scored, corrected and saved.
    const { text } = sanitizeLearnerText(body.text, MAX_WRITING_CHARS, { keepLineBreaks: true });
    inputChars = text.length;
    if (!text) {
      statusCode = 400;
      return NextResponse.json(
        { error: 'Please provide text to evaluate.' },
        { status: 400, headers: guard.headers },
      );
    }

    const prompt = sanitizeLearnerText(
      body.prompt || 'General B1 → B2 English writing task',
      500,
    ).text;
    const targetKeywords = Array.isArray(body.targetKeywords)
      ? body.targetKeywords.map((k) => sanitizeLearnerText(k, 60).text).filter(Boolean).slice(0, 12)
      : [];
    const taskId = typeof body.taskId === 'string' ? body.taskId.trim() : '';
    const lessonId = typeof body.lessonId === 'string' ? body.lessonId.trim() : '';
    const revisedFrom = typeof body.revisedFrom === 'string' ? body.revisedFrom.trim() : '';
    const variety = body.variety ?? 'British';

    const weekTask = weekNumber ? await loadLearnerWeek(weekNumber) : null;
    const weeklyTask = Boolean(
      weekTask && prompt.startsWith(sanitizeLearnerText(weekTask.writingPrompt, 500).text),
    );
    if (weeklyTask && draftMostlyCopiesExamples(text, weekTask?.writingUsefulLanguage)) {
      statusCode = 422;
      return NextResponse.json({ error: WRITING_OWN_WORDS }, { status: statusCode, headers: guard.headers });
    }
    let groq: GroqClient;
    try {
      groq = getGroqClient();
    } catch {
      statusCode = 503;
      const failure = await providerFailureResponse({
        admin: supabase,
        endpoint: ENDPOINT,
        model: MODEL_ID,
        error: Object.assign(new Error('GROQ_API_KEY is not configured'), { status: 401 }),
        workSaved: false,
        headers: guard.headers,
      });
      errorMessage = failure.errorMessage;
      return failure.response;
    }

    const weekGoals = weeklyTask ? buildWeekWritingGoals(weekNumber, weekTask) : undefined;
    const isPlacementSample = isPlacementWritingPrompt(prompt);
    // This week's target language ranks the main points and the B2 upgrades.
    const targetGrammar = weekNumber
      ? weekGoals?.grammar ?? getWeek(weekNumber)?.mainGrammar ?? ''
      : '';
    const targetLinkers = weekGoals?.linkers ?? [];
    const targetLevel = writingTargetLevelForWeek(weekNumber);
    const needsGeneratedModel = weekNumber === null;
    const grammarBrief = weekGrammarBrief(weekNumber);
    const grammarCandidates = findWeekGrammarCandidates(text, weekNumber, grammarBrief?.structures);
    // The range comes from the task's own curriculum data, whatever it says.
    const wordRange = weeklyTask && weekTask
      ? weekTask.writingWords
      : body.source === 'labs' && body.labTaskId ? writingLabWordRange(body.labTaskId) : null;
    const revisedFromUuid = UUID_PATTERN.test(revisedFrom) ? revisedFrom : null;
    const firstDraft = revisedFromUuid && guard.userId
      ? await loadFirstDraft(supabase, guard.userId, revisedFromUuid)
      : null;
    const validationOptions = {
      weekNumber,
      wordRange,
      settledPhrases: firstDraft?.edits.map((edit) => edit.corrected_sentence) ?? [],
      minWords: weeklyTask ? weekTask?.writingWords[0] : undefined,
      skipUnder100Cap: isPlacementSample,
      targetGrammar,
      weekGrammarCandidates: grammarCandidates.map((candidate) => candidate.span),
      targetLinkers,
      targetWords: targetKeywords,
      targetLevel,
      prompt,
      requiredPoints: weekGoals?.requiredPoints,
      paragraphPlan: weekGoals?.paragraphPlan,
    };

    // v15: new bands, and the corrections come before the marks.
    // v14: paragraphs are kept and every pass is in the cached proposals.
    // v12: cache raw model output so every verified fix can be reapplied on a
    // cache hit; teach three points without losing the rest of Corrected.
    const cacheKey = buildEvalCacheKey({
      endpoint: ENDPOINT,
      model: MODEL_ID,
      prompt: `writing-cambridge-v15|level:${targetLevel}|model:${needsGeneratedModel}|w:${weekNumber ?? ''}|r:${wordRange?.join('-') ?? ''}|${prompt}|${targetKeywords.join(',')}`,
      input: text,
      variety,
    });

    let validated: WritingFeedback | null = null;
    let feedbackRaw: unknown = null;
    // Only a complete answer is ever cached.
    let proposalsComplete = true;
    const cachedRaw = await readEvalCache<Record<string, unknown>>(supabase, cacheKey);
    if (cachedRaw) {
      try {
        validated = validateWritingFeedback(cachedRaw, text, validationOptions);
        feedbackRaw = cachedRaw;
        cacheHit = true;
      } catch {
        validated = null;
      }
    }

    if (!validated) {
      const proposed = await proposeWritingFeedback(groq, {
        text, prompt, targetKeywords, variety, weekGoals, targetLevel, needsGeneratedModel, wordRange, grammarBrief, grammarCandidates,
      });
      modelUsed = proposed.modelUsed;
      promptTokens = proposed.promptTokens;
      completionTokens = proposed.completionTokens;
      if (!proposed.marked) throw new NoFeedbackError();
      feedbackRaw = proposed.raw;
      proposalsComplete = !proposed.fallbackUsed && !proposed.incomplete;
      validated = validateWritingFeedback(proposed.raw, text, validationOptions);

      if (proposalsComplete) await writeEvalCache(supabase, {
        cacheKey,
        endpoint: ENDPOINT,
        model: MODEL_ID,
        response: proposed.raw,
      });
    }

    const verified = await verifiedWritingFeedback(groq, feedbackRaw, text, validationOptions, { proposalsComplete });
    validated = verified.validated;
    promptTokens += verified.verification.promptTokens;
    completionTokens += verified.verification.completionTokens;

    const uiCorrections = validated.corrections.map((c) => ({
      original: c.original,
      corrected_sentence: c.corrected_sentence,
      alternative: c.corrected_sentence,
      error_category: c.error_category,
      other_label: c.other_label,
      explanation: c.explanation,
      reason: c.explanation,
      severity: c.severity,
      rule: c.rule,
    }));
    const targetWordReport = targetWordFeedback(text, targetKeywords, validated.allCorrections ?? validated.corrections, {
      correctedText: validated.correctedAvailable ? validated.corrected : '',
    });
    // Draft 2 is compared with every fix of Draft 1, not only the three shown.
    const progress = firstDraft ? draftProgress(firstDraft.text, text, firstDraft.edits) : null;

    const wordCount = validated.wordCount;
    let submissionId: string | null = null;
    let newBadges: string[] = [];
    let savingFailed = false;

    if (supabase && guard.userId) {
      // Always keep the learner's work. Before 0090 this branch only ran when
      // the request carried an old-course `task_id`, which no week page ever
      // sent, so a finished weekly task left nothing behind. The row now also
      // carries `week_number`/`source` (0090), and the task_id fallback below
      // keeps the old course working.
      const syllabusWeek = isSyllabusWeek(weekNumber) ? weekNumber : null;
      // Free Labs drafts (no week, no task) are kept too: 0091 allows that row
      // with source = 'labs'. See lib/b1b2/writing-save-target.mjs.
      const saveTarget = submissionSaveTarget({ taskId, syllabusWeek: body.source === 'labs' ? null : syllabusWeek, source: body.source });
      if (saveTarget.save) {
        const { data: inserted, error: insertError } = await supabase
          .from('writing_submissions')
          .insert({
            user_id: guard.userId,
            ...(taskId ? { task_id: taskId } : {}),
            ...saveTarget.columns,
            lesson_id: lessonId || null,
            revised_from: revisedFromUuid,
            body: text,
            word_count: wordCount,
            task_response: validated.areas.content.score,
            organisation: validated.areas.organisation.score,
            grammar_accuracy: validated.areas.language.score,
            lexical_range: validated.areas.language.score,
            style: validated.areas.communicative_achievement.score,
            overall: null,
            feedback: {
              summary: validated.feedback,
              corrected: validated.corrected,
              correctedAvailable: validated.correctedAvailable,
              possibleMistake: validated.possibleMistake,
              taskTips: validated.taskTips,
              b2Upgrades: validated.b2Upgrades,
              b2Text: validated.b2Text,
              closingNote: validated.closingNote,
              notes: validated.notes,
              developmentPoint: validated.developmentPoint,
              errorPatterns: validated.errorPatterns,
              variety,
              areas: validated.areas,
              marksVersion: MARKS_VERSION,
              wordCount: validated.wordCount,
              contentCappedUnder100: validated.contentCappedUnder100,
              wordCountTip: validated.wordCountTip,
              targetWordFeedback: targetWordReport,
              // Every kept edit as its own pair (JSON only: no new column).
              allCorrections: validated.allCorrections,
              draftProgress: progress,
            },
            corrections: uiCorrections,
            status: 'evaluated',
            ai_model: modelUsed,
            evaluated_at: new Date().toISOString(),
          })
          .select('id')
          .single();

        if (!insertError && inserted) {
          submissionId = inserted.id;
          const { data: badgeCodes } = await supabase.rpc('evaluate_badges');
          if (Array.isArray(badgeCodes)) {
            newBadges = badgeCodes.filter((c): c is string => typeof c === 'string');
          }
          // The text is now a submitted version, so the working draft has done
          // its job. Failure here is harmless: the draft would simply be shown
          // again and re-checked.
          await saveDraft(supabase, guard.userId, {
            source: saveTarget.draftSource,
            weekNumber: saveTarget.draftWeekNumber,
          }, '', []);
        } else if (insertError) {
          // Saving failed (a missing 0090 column on the old schema, a network
          // blip). Say so plainly instead of silently dropping the work.
          console.error('[writing] Could not save the submission:', insertError.message);
          savingFailed = true;
        }
      }

      // The week's grammar gets the first new Review card (requirement 3b).
      const weekGrammar = Number.isInteger(body.weekNumber) && body.weekNumber
        ? getWeek(body.weekNumber)?.mainGrammar ?? null
        : null;
      await persistLearnerErrors(supabase, {
        userId: guard.userId,
        sourceType: 'writing',
        sourceId: submissionId,
        lessonId: lessonId || null,
        sourceText: text,
        sourceWordCount: wordCount,
        weekGrammar,
        corrections: validated.corrections,
      });
    }

    // A checked but unsaved text must not unlock the model or count as a
    // weekly submission. The learner can retry without losing the draft.
    const weeklyModelAnswer =
      weeklyTask && body.source !== 'labs' && guard.userId && submissionId && !savingFailed
        ? await recordWeekSubmission(guard.userId, body.weekNumber, 'writing')
        : null;
    // A guessed task ID must not expose a draft week's model to learners.
    const labViewer = body.source === 'labs' && guard.userId && submissionId && !savingFailed && weekNumber
      ? await getViewer() : null;
    const labModelAnswer = labViewer && weekNumber && canViewWeek(labViewer.role, weekNumber)
      ? (weeklyTask ? modelFor(weekNumber, 'writing') : writingLabModel(body.labTaskId ?? '', weekNumber))
      : null;
    const modelAnswer = weeklyModelAnswer ?? labModelAnswer
      ?? (needsGeneratedModel ? validated.modelAnswer ?? validated.b2Text : null);

    return NextResponse.json(
      {
        modelAnswer,
        weekRecorded: body.source === 'labs' ? null : weekTask ? Boolean(weeklyModelAnswer) : null,
        submissionId,
        saved: Boolean(submissionId) || !guard.userId,
        savingFailed,
        corrected: validated.corrected,
        correctedAvailable: validated.correctedAvailable,
        possibleMistake: validated.possibleMistake,
        taskTips: validated.taskTips,
        b2Upgrades: validated.b2Upgrades,
        b2Text: validated.b2Text,
        closingNote: validated.closingNote,
        feedback: validated.feedback,
        notes: validated.notes,
        developmentPoint: validated.developmentPoint,
        corrections: uiCorrections,
        allCorrections: validated.allCorrections,
        draftProgress: progress,
        errorPatterns: validated.errorPatterns,
        areas: validated.areas,
        marksVersion: MARKS_VERSION,
        wordCount: validated.wordCount,
        contentCappedUnder100: validated.contentCappedUnder100,
        wordCountTip: validated.wordCountTip,
        targetWordFeedback: targetWordReport,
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
      inputChars,
      promptTokens,
      completionTokens,
      errorMessage,
    }, isSignedIn);
  }
}
