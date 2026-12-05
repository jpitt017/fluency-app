import { NextResponse } from 'next/server';
import details from '@/supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '@/supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { createServerSupabase } from '@/utils/supabase/server';
import { readStoredCurrentWeek } from '@/lib/curriculum/stored-current-week';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { logAiRequest } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { sentenceFeedback, SENTENCE_MODEL_ID, type SentenceContext, type SentenceFeedback } from '@/lib/b1b2/week-sentence-feedback';
import { normaliseFeedback, praiseFor, reviewCardFor } from '@/lib/curriculum/free-text-marking.mjs';
import {
  capitalisationNote,
  missingOrExtraWord,
  neutralWrongFeedback,
  onlySurfaceDifference,
  specificWritingTip,
  writingCapitalisationNote,
} from '@/lib/curriculum/answer-feedback.mjs';
import { requiredFormFor } from '@/lib/curriculum/rewrite-requirements.mjs';
import { answersEquivalent } from '@/lib/b1b2/contractions.mjs';
import { participleErrorFeedback } from '@/lib/curriculum/fix-feedback.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import { correctionMatchesKey, correctSentenceFor, matchesRewriteAnswer } from '@/lib/curriculum/rewrite-feedback.mjs';
import { copiesExample, grammarSentenceCount, hasUnfilledStarter } from '@/lib/curriculum/week-sentence-copy.mjs';
import { sentenceExamples, sentenceSupport } from '@/lib/curriculum/week-sentence-support';
import { grammarUseItFeedback, type GrammarUseItFeedback } from '@/lib/b1b2/grammar-use-it-feedback';
import {
  checkVocabularyTarget,
  oneSentenceGuidance,
  repairVocabularyTarget,
  targetExample,
  targetFeedbackMessage,
} from '@/lib/curriculum/vocabulary-target-check.mjs';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * One route for the three free-text boxes on /week/[n]:
 *
 *   grammar "Fix it" rewrite items   step: 'Rewrite'
 *   grammar "Use it" sentences       step: 'Use it'
 *   vocabulary step 7 sentences      id "V<n>-S<n>" in the vocabulary bank
 *
 * The target comes from the private item bank and a miss can create a Review
 * card. Fix it keeps its existing deterministic check and attempt table.
 * Personal items reject copied examples and atomically save up to two checked
 * versions alongside their attempts. Delete my data clears every version.
 *
 * Marking criteria never reach the browser; teaching examples are separate.
 */

const MODEL_ID = SENTENCE_MODEL_ID;
const LOG_ENDPOINT = '/api/week/sentence';
const MAX_ANSWER = 600;

type Body = { week?: unknown; id?: unknown; answer?: unknown; version?: unknown };

type Resolved = {
  context: SentenceContext;
  /** Authoring category, used when a Review card is created. */
  category: string;
  /**
   * Concrete correct answers, straight from the item bank. Empty when the item
   * has no single answer ("Use it", vocabulary sentences), because there the
   * only way to judge the sentence is to read it.
   */
  accepted: string[];
  /** Full authored item data used only after the second check. */
  key?: string;
  reason?: string;
  whyNot?: Record<string, string>;
  hint?: string;
  formBox?: PerfectFormBox;
  /** Authored model sentence for a vocabulary item, used for target checks. */
  model?: string;
};

function resolveItem(week: number, id: string): Resolved | null {
  const grammarWeek = details.weeks.find((entry) => entry.number === week);
  const grammarItem = grammarWeek?.grammar.practice.items.find((entry) => entry.id === id) as
    | {
        id: string;
        step: string;
        prompt: string;
        target?: string;
        key?: unknown;
        accepted?: unknown;
        reason?: unknown;
        whyNot?: Record<string, string>;
        hint?: unknown;
        formBox?: PerfectFormBox;
      }
    | undefined;

  if (grammarItem && (grammarItem.step === 'Rewrite' || grammarItem.step === 'Use it')) {
    const key = typeof grammarItem.key === 'string' ? grammarItem.key : '';
    const acceptedList = Array.isArray(grammarItem.accepted)
      ? grammarItem.accepted.filter((value): value is string => typeof value === 'string')
      : [];

    // A prose key ("Any correct sentence with used to or would") is an
    // instruction to the teacher, not an answer, so it is not used for matching.
    const isProseKey = /^(any|correct|a correct|two |one )/i.test(key.trim());
    const concrete = grammarItem.step === 'Rewrite' && !isProseKey ? [key, ...acceptedList].filter(Boolean) : [];

    const requiredForm = grammarItem.step === 'Rewrite'
      ? requiredFormFor(grammarItem.id, grammarWeek?.grammar.main ?? 'the grammar from this week')
      : undefined;
    return {
      context: {
        prompt: grammarItem.prompt,
        // Use it has a distinct authored target for each item (including the
        // week's secondary form); a week-wide label is not specific enough.
        target: grammarItem.step === 'Use it' && key ? key : grammarWeek?.grammar.main ?? 'the grammar from this week',
        kind: grammarItem.step === 'Rewrite' ? 'grammar-rewrite' : 'grammar-use-it',
        key: grammarItem.step === 'Rewrite' ? key : undefined,
        accepted: grammarItem.step === 'Rewrite' ? acceptedList : undefined,
        requiredForm,
      },
      category: 'tense',
      accepted: concrete,
      key: grammarItem.step === 'Rewrite' ? key : undefined,
      reason: typeof grammarItem.reason === 'string' ? grammarItem.reason : undefined,
      whyNot: grammarItem.whyNot,
      hint: typeof grammarItem.hint === 'string' ? grammarItem.hint : undefined,
      formBox: grammarItem.formBox,
    };
  }

  const vocabularyWeek = vocabularyBank.weeks.find((entry) => entry.week === week);
  const sentence = vocabularyWeek?.yourSentence.find((entry) => entry.id === id);
  if (sentence) {
    const support = sentenceSupport(week, id);
    return {
      // Keep the authored onTargetWhen exactly as it was: it is the criterion
      // passed to the model, not the new prompt, starter, or teaching examples.
      context: {
        prompt: support?.kind === 'vocabulary-sentence' ? support.prompt : sentence.prompt,
        target: sentence.onTargetWhen,
        kind: 'vocabulary-sentence',
      },
      category: 'word_choice',
      accepted: [],
      model: sentence.model,
    };
  }

  return null;
}

type Claim = { status?: string; claimToken?: string; version?: number; previous?: { answer?: string } | null };

type TargetCheck = ReturnType<typeof checkVocabularyTarget>;
type CheckedResult = {
  onTarget: boolean;
  feedback: SentenceFeedback | GrammarUseItFeedback;
  promptTokens: number;
  completionTokens: number;
  /** Built by the authored target check, so its wording must not be re-filtered. */
  deterministic?: boolean;
};

/** A deterministic result for a vocabulary sentence whose target is observable. */
function deterministicVocabularyResult({
  id, model, answer, check, sentenceCount, note,
}: {
  id: string;
  model?: string;
  answer: string;
  check: TargetCheck;
  sentenceCount: number;
  note: string | null;
}): CheckedResult {
  const example = targetExample(id, model);
  if (check.modelAnswer || (check.met && sentenceCount === 1)) {
    return {
      onTarget: true,
      feedback: {
        good: '✓ Your sentence is correct.',
        corrected: answer,
        tip: '',
        verdict: 'correct',
        note,
      },
      promptTokens: 0,
      completionTokens: 0,
      deterministic: true,
    };
  }

  const repair = check.needsAiCorrection ? repairVocabularyTarget({ id, answer }) : null;
  const corrected = repair && !answersEquivalent(answer, repair) ? repair : answer;
  const good = check.met
    ? 'Your sentence needs one change.'
    : targetFeedbackMessage(check, example) || 'Your sentence needs one change.';
  const tip = sentenceCount > 1 ? oneSentenceGuidance(check) : '';
  return {
    onTarget: false,
    feedback: {
      good,
      corrected,
      tip,
      verdict: 'nearly',
      note,
    },
    promptTokens: 0,
    completionTokens: 0,
    deterministic: true,
  };
}

/**
 * The target check is decided before the model is trusted. The model can still
 * supply a natural correction, but it cannot turn a missing required word into
 * a green tick, and a correction that changes nothing is never shown as one.
 */
function applyVocabularyFeedbackRules({
  id, model, onTargetWhen, answer, check, note, result,
}: {
  id: string;
  model?: string;
  onTargetWhen: string;
  answer: string;
  check: TargetCheck;
  note: string | null;
  result: CheckedResult;
}): CheckedResult {
  // Authored-target feedback is already specific and final. Running it through
  // the AI filters would drop the one-sentence guidance and could turn a
  // deliberate Nearly back into a green tick.
  if (result.deterministic) return result;
  const ai = result.feedback as SentenceFeedback;
  const rawCorrected = typeof ai.corrected === 'string' ? ai.corrected.trim() : '';
  const equivalent = Boolean(rawCorrected) && answersEquivalent(answer, rawCorrected);

  if (check.checked && !check.met) {
    let corrected = '';
    if (rawCorrected && !equivalent) {
      const correctedCheck = checkVocabularyTarget({ id, onTargetWhen, answer: rawCorrected, model });
      if (correctedCheck.met || !check.needsAiCorrection) corrected = rawCorrected;
    }
    if (!corrected && check.needsAiCorrection) {
      const repair = repairVocabularyTarget({ id, answer });
      if (repair && !answersEquivalent(answer, repair)) corrected = repair;
    }
    if (!corrected) corrected = answer;
    const good = targetFeedbackMessage(check, targetExample(id, model)) || neutralWrongFeedback(ai.good);
    const tip = specificWritingTip(ai.tip, { answer, corrected, targetTerms: check.targetTerms });
    return {
      ...result,
      onTarget: false,
      feedback: { ...ai, good, corrected, tip, verdict: 'nearly', note },
    };
  }

  // A capital or final-full-stop difference must not decide the verdict. Do
  // not extend that to a same-words correction: the model may still have
  // rejected the personal meaning without managing to rewrite it.
  const surfaceOnly = check.checked && check.met && rawCorrected
    && onlySurfaceDifference(answer, rawCorrected);
  if (result.onTarget || surfaceOnly) {
    return {
      ...result,
      onTarget: true,
      feedback: {
        ...ai,
        good: '✓ Your sentence is correct.',
        corrected: answer,
        tip: '',
        verdict: 'correct',
        note,
      },
    };
  }

  let corrected = rawCorrected || answer;
  // A correction is only useful if it still does the task. If the model
  // removed the required language, fall back to the learner's own words (or a
  // deterministic form repair) rather than teaching the wrong target.
  if (check.checked && corrected && !answersEquivalent(answer, corrected)) {
    const correctedCheck = checkVocabularyTarget({ id, onTargetWhen, answer: corrected, model });
    if (!correctedCheck.met) {
      const repair = repairVocabularyTarget({ id, answer });
      corrected = repair && !answersEquivalent(answer, repair) ? repair : answer;
    }
  }
  return {
    ...result,
    onTarget: false,
    feedback: {
      ...ai,
      good: neutralWrongFeedback(ai.good),
      corrected,
      tip: specificWritingTip(ai.tip, { answer, corrected, targetTerms: check.targetTerms }),
      verdict: 'nearly',
      note,
    },
  };
}


/** Personal items have a durable, server-enforced two-check limit per item. */
async function checkPersonalSentence({
  client, admin, userId, week, id, answer, item, version, startedAt,
}: {
  client: SupabaseClient;
  admin: SupabaseClient;
  userId: string;
  week: number;
  id: string;
  answer: string;
  item: Resolved;
  version: unknown;
  startedAt: number;
}) {
  const examples = sentenceExamples(week, id);
  if (!examples.length) return NextResponse.json({ error: 'This sentence is not available.' }, { status: 503 });
  // This is feedback, not a failed mark: do not charge, save a Review card, or
  // use up either of the learner's checks for a copied teaching example.
  // The authored model answer is itself a valid answer, so reproducing it is
  // allowed. Other copies (including a model answer with changed casing or an
  // added sentence) still get the copy reminder.
  const isAuthoredModel = item.context.kind === 'vocabulary-sentence'
    && typeof item.model === 'string'
    && answer.trim() === item.model.trim();
  if (!isAuthoredModel && copiesExample(answer, examples)) {
    return NextResponse.json({ copiedExample: true, message: 'Try to write about your own life.' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (hasUnfilledStarter(answer)) {
    return NextResponse.json({ error: 'Fill in the blanks with your own ideas first.' }, { status: 400 });
  }
  if (item.context.kind === 'grammar-use-it' && ![2, 3].includes(grammarSentenceCount(answer))) {
    return NextResponse.json({ error: 'Write 2–3 sentences about your own life.' }, { status: 400 });
  }
  if (item.context.kind === 'vocabulary-sentence' && answer.length > 500) {
    return NextResponse.json({ error: 'Please keep your sentence under 500 characters.' }, { status: 400 });
  }
  // A stale first-check request is never silently treated as a rewrite. Older
  // clients that omit the field can only request the first check.
  const requestedVersion = version === undefined ? 1 : version;
  if (requestedVersion !== 1 && requestedVersion !== 2) {
    return NextResponse.json({ error: 'Please reload this page and try again.' }, { status: 400 });
  }
  const { data, error: claimError } = await admin.rpc('claim_week_sentence_check', {
    p_user_id: userId, p_week_number: week, p_item_id: id, p_kind: item.context.kind,
    p_answer: answer, p_version: requestedVersion,
  });
  const claim = data as Claim | null;
  if (claimError || !claim) return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });
  if (claim.status === 'limit') return NextResponse.json({ error: 'You have checked this item twice.' }, { status: 409 });
  if (claim.status === 'busy') return NextResponse.json({ error: 'A check is already in progress. Please wait.' }, { status: 409 });
  if (claim.status === 'stale') return NextResponse.json({ error: 'Your saved work has changed. Please reload this page.' }, { status: 409 });
  if (claim.status !== 'claimed' || typeof claim.claimToken !== 'string' || claim.version !== requestedVersion) {
    return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });
  }
  const token = claim.claimToken;
  let completed = false;
  let headers: Record<string, string> = {};
  try {
    if (requestedVersion === 2 && typeof claim.previous?.answer !== 'string') {
      return NextResponse.json({ error: 'Could not load your first answer. Please try again.' }, { status: 503 });
    }
    const isVocabulary = item.context.kind === 'vocabulary-sentence';
    const sentenceCount = isVocabulary ? grammarSentenceCount(answer) : 0;
    const capitalNote = writingCapitalisationNote(answer);
    const targetCheck = isVocabulary
      ? checkVocabularyTarget({ id, onTargetWhen: item.context.target, answer, model: item.model })
      : null;
    // The authored target is checked before the model is called. A missing
    // required word or form, a copied model answer, or a one-sentence task with
    // several sentences is decided here and never depends on a friendly AI
    // verdict. The model is only asked about the personal meaning when the
    // observable target is present.
    const targetDecides = Boolean(
      isVocabulary && targetCheck?.checked && (
        targetCheck.modelAnswer || !targetCheck.met || sentenceCount !== 1
      ),
    );

    let result: CheckedResult | null;
    let usedAi = false;
    if (targetDecides && targetCheck) {
      result = deterministicVocabularyResult({ id, model: item.model, answer, check: targetCheck, sentenceCount, note: capitalNote });
    } else {
      if (!process.env.GROQ_API_KEY) {
        await logAiRequest(client, {
          endpoint: LOG_ENDPOINT, model: MODEL_ID, statusCode: 503, latencyMs: Date.now() - startedAt,
          inputChars: answer.length, errorMessage: 'AI checker is not configured',
        }, true);
        return NextResponse.json({ error: 'We could not check your sentence. Please try again.' }, { status: 503 });
      }
      const guard = await enforceAiUsage(client, '/api/review/check-rewrite', 1);
      headers = guard.headers;
      if (!guard.allowed && guard.response) return guard.response;

      try {
        result = item.context.kind === 'grammar-use-it'
          ? await grammarUseItFeedback(item.context, answer, claim.previous?.answer)
          : await sentenceFeedback(item.context, answer);
        usedAi = true;
      } catch (err) {
        const failure = await providerFailureResponse({
          admin: client, endpoint: LOG_ENDPOINT, model: MODEL_ID, error: err, workSaved: true,
        });
        await logAiRequest(client, {
          endpoint: LOG_ENDPOINT, model: MODEL_ID, statusCode: failure.status, latencyMs: Date.now() - startedAt,
          inputChars: answer.length, errorMessage: failure.errorMessage,
        }, true);
        return failure.response;
      }
      if (!result) {
        await logAiRequest(client, {
          endpoint: LOG_ENDPOINT, model: MODEL_ID, statusCode: 503, latencyMs: Date.now() - startedAt,
          inputChars: answer.length, errorMessage: 'AI checker returned no verdict',
        }, true);
        return NextResponse.json({ error: 'We could not check your sentence. Please try again.' }, { status: 503, headers });
      }
    }
    if (isVocabulary && targetCheck) {
      result = applyVocabularyFeedbackRules({
        id, model: item.model, onTargetWhen: item.context.target, answer, check: targetCheck,
        note: capitalNote, result,
      });
    } else if (item.context.kind === 'grammar-use-it') {
      const grammar = result.feedback as GrammarUseItFeedback;
      // Case and final punctuation never decide a writing verdict. Use the
      // strict surface comparison so a same-words rejection of the learner's
      // meaning is not accidentally turned into a green tick.
      const surfaceOnly = onlySurfaceDifference(answer, grammar.corrected);
      const onTarget = result.onTarget || surfaceOnly;
      result = {
        ...result,
        onTarget,
        feedback: {
          ...grammar,
          corrected: onTarget ? answer : grammar.corrected,
          verdict: onTarget ? 'correct' : 'nearly',
          note: capitalNote,
        },
      };
    }

    if (usedAi) {
      await logAiRequest(client, {
        endpoint: LOG_ENDPOINT, model: MODEL_ID, statusCode: 200, latencyMs: Date.now() - startedAt,
        inputChars: answer.length, promptTokens: result.promptTokens, completionTokens: result.completionTokens,
      }, true);
    }

    const { data: saved, error: saveError } = await admin.rpc('finish_week_sentence_check', {
      p_user_id: userId, p_week_number: week, p_item_id: id, p_claim_token: token,
      p_on_target: result.onTarget, p_feedback: result.feedback,
    });
    if (saveError || !saved || saved.status !== 'completed') {
      return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503, headers });
    }
    completed = true;

    let addedToReview = false;
    if (!result.onTarget) {
      const ruleExplanation = 'otherPoints' in result.feedback
        ? (result.feedback.otherPoints[0] ?? result.feedback.stillToFix ?? '')
        : (result.feedback.tip || result.feedback.good);
      const card = reviewCardFor({
        kind: item.context.kind === 'grammar-use-it' ? 'use-it' : 'vocabulary-sentence',
        prompt: answer,
        answer,
        corrected: result.feedback.corrected,
        target: item.context.target,
        category: item.category,
        explanation: ruleExplanation,
      });
      if (card) {
        const { error: cardError } = await admin.from('error_review_cards').insert({ user_id: userId, ...card });
        addedToReview = !cardError;
        if (cardError && cardError.code !== '23505') console.error('[week-sentence] Failed to add review card:', cardError.message);
      }
    }
    return NextResponse.json({
      onTarget: result.onTarget,
      corrected: result.feedback.corrected,
      addedToReview,
      checkedWith: usedAi ? 'model' : 'target-form',
      version: saved.version,
      first: saved.first,
      second: saved.second,
    }, { headers: { ...headers, 'Cache-Control': 'no-store', 'X-Check-Latency-Ms': String(Date.now() - startedAt) } });
  } finally {
    if (!completed) {
      try {
        const { error } = await admin.rpc('release_week_sentence_check', {
          p_user_id: userId, p_week_number: week, p_item_id: id, p_claim_token: token,
        });
        if (error) console.error('[week-sentence] Could not release check:', error.message);
      } catch (error) {
        console.error('[week-sentence] Could not release check:', error);
      }
    }
  }
}

const MAX_TRIES = 2;

type AttemptRow = { answer: unknown; correct: boolean; created_at?: string };

function answerText(answer: unknown): string {
  return Array.isArray(answer) ? answer.join(' ... ') : typeof answer === 'string' ? answer : '';
}

/**
 * The attempt history is the server's try counter. A fake or a failed read must
 * not turn into a free third try, so callers treat an unavailable history as
 * the first try and the UI still asks the server again after a retry.
 */
/** Which week attempt table stores this answer; the optional checks also use it for progress. */
function attemptTable(kind: SentenceContext['kind']): 'week_grammar_attempts' | 'week_vocabulary_attempts' {
  return kind === 'vocabulary-sentence' ? 'week_vocabulary_attempts' : 'week_grammar_attempts';
}

async function readRewriteAttempts(
  admin: SupabaseClient,
  userId: string,
  week: number,
  id: string,
  table: 'week_grammar_attempts' | 'week_vocabulary_attempts',
): Promise<AttemptRow[]> {
  try {
    const attempts = admin.from(table);
    if (!attempts || typeof attempts.select !== 'function') return [];
    const { data, error } = await attempts
      .select('answer, correct, created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .eq('item_id', id)
      .order('created_at', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data as AttemptRow[];
  } catch {
    return [];
  }
}

function baseRewritePayload({
  item,
  answer,
  tries,
  withHelp,
  verdict,
  corrected,
  reason,
  whyNot,
  note,
  good,
  tip,
  addedToReview,
  checkedWith,
  missingWord,
  extraWord,
  formBox,
}: {
  item: Resolved;
  answer: string;
  tries: number;
  withHelp: boolean;
  verdict: 'correct' | 'nearly' | 'wrong';
  corrected: string;
  reason: string | null;
  whyNot: string | null;
  note: string | null;
  good: string;
  tip: string;
  addedToReview: boolean;
  checkedWith: string;
  missingWord?: string;
  extraWord?: string;
  formBox?: PerfectFormBox | null;
}) {
  return {
    onTarget: verdict === 'correct',
    correct: verdict === 'correct',
    verdict,
    retry: false,
    tries,
    maxTries: MAX_TRIES,
    withHelp,
    answer,
    corrected,
    reason,
    whyNot,
    note,
    good,
    tip,
    missingWord: missingWord ?? null,
    extraWord: extraWord ?? null,
    addedToReview,
    checkedWith,
    hint: item.hint ?? null,
    formBox: formBox ?? null,
  };
}

function firstTryPayload(item: Resolved, answer: string, addedToReview: boolean) {
  return {
    onTarget: false,
    correct: false,
    verdict: 'retry',
    retry: true,
    tries: 1,
    maxTries: MAX_TRIES,
    withHelp: false,
    answer,
    corrected: '',
    reason: null,
    whyNot: null,
    note: null,
    good: '',
    tip: '',
    addedToReview,
    checkedWith: 'target-form',
    hint: item.hint ?? null,
    formBox: null,
  };
}

async function addRewriteReviewCard({
  admin,
  userId,
  item,
  answer,
  corrected,
}: {
  admin: SupabaseClient;
  userId: string;
  item: Resolved;
  answer: string;
  corrected: string;
}): Promise<boolean> {
  const card = reviewCardFor({
    kind: 'rewrite',
    prompt: item.context.prompt,
    answer,
    corrected,
    target: item.context.target,
    category: item.category,
    explanation: item.reason ?? '',
  });
  if (!card) return false;
  const { error } = await admin.from('error_review_cards').insert({ user_id: userId, ...card });
  if (error && error.code !== '23505') {
    console.error('[week-sentence] Failed to add review card:', error.message);
    return false;
  }
  return !error;
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) {
    return NextResponse.json({ error: 'Sign in to check your sentence.' }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as Body | null;
  const answer = typeof body?.answer === 'string' ? body.answer.trim() : '';
  if (
    !body ||
    !Number.isInteger(body.week) ||
    typeof body.id !== 'string' ||
    !answer ||
    answer.length > MAX_ANSWER
  ) {
    return NextResponse.json({ error: 'Write a sentence first, then press Check.' }, { status: 400 });
  }
  const week = Number(body.week);
  const item = resolveItem(week, body.id);
  if (!item) return NextResponse.json({ error: 'This sentence is not available.' }, { status: 404 });

  // A week that is not open yet cannot be practised, same rule as the fixed items.
  const currentWeek = await readStoredCurrentWeek(client, user.id);
  if (currentWeek === null) return NextResponse.json({ error: 'Could not check your progress.' }, { status: 503 });
  if (week > currentWeek) {
    return NextResponse.json({ error: 'This week is not open yet.' }, { status: 403 });
  }

  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: 'Could not save your answer.' }, { status: 503 });

  if (item.context.kind !== 'grammar-rewrite') {
    return checkPersonalSentence({ client, admin, userId: user.id, week, id: body.id, answer, item, version: body.version, startedAt });
  }

  const table = attemptTable(item.context.kind);
  const attempts = await readRewriteAttempts(admin, user.id, week, body.id, table);
  const priorTries = attempts.length;
  const tries = Math.min(priorTries + 1, MAX_TRIES);
  const firstWasWrong = attempts[0]?.correct === false;
  const withHelp = tries === 2 && firstWasWrong;
  const candidates = [item.key, ...item.accepted].filter((value): value is string => Boolean(value));
  const authoredCorrect = correctSentenceFor(item);

  // After two tries the answer is already on screen. Do not create a third
  // attempt or call the model again: repeat the final feedback.
  if (priorTries >= MAX_TRIES) {
    const last = attempts[attempts.length - 1];
    const lastAnswer = answerText(last?.answer) || answer;
    const lastCorrect = last?.correct === true;
    if (lastCorrect) {
      return NextResponse.json(baseRewritePayload({
        item,
        answer: lastAnswer,
        tries: MAX_TRIES,
        withHelp: firstWasWrong,
        verdict: 'correct',
        corrected: authoredCorrect || lastAnswer,
        reason: null,
        whyNot: null,
        note: null,
        good: praiseFor(item.context.target, true) ?? 'You wrote a clear sentence.',
        tip: '',
        addedToReview: false,
        checkedWith: 'target-form',
        formBox: item.formBox ?? null,
      }), { headers: { 'Cache-Control': 'no-store' } });
    }
    const near = missingOrExtraWord(lastAnswer, candidates);
    return NextResponse.json(baseRewritePayload({
      item,
      answer: lastAnswer,
      tries: MAX_TRIES,
      withHelp: false,
      verdict: near ? 'nearly' : 'wrong',
      corrected: authoredCorrect || lastAnswer,
      reason: item.reason ?? null,
      whyNot: item.whyNot?.[lastAnswer] ?? null,
      note: null,
      good: '',
      tip: '',
      addedToReview: false,
      checkedWith: 'target-form',
      missingWord: near?.kind === 'missing' ? near.word : undefined,
      extraWord: near?.kind === 'extra' ? near.word : undefined,
      formBox: item.formBox ?? null,
    }), { headers: { 'Cache-Control': 'no-store' } });
  }

  // Deterministic first: an answer that matches one of the authored correct
  // answers is accepted without a model call, so it costs no AI units. Phrase
  // order (on Thursday at 3pm / at 3pm on Thursday) is also equivalent.
  const matchedCandidate = candidates.find((candidate) => matchesRewriteAnswer([candidate], answer));
  let onTarget = Boolean(matchedCandidate);
  let corrected = matchedCandidate ?? authoredCorrect;
  let note = matchedCandidate ? capitalisationNote(answer, matchedCandidate) : null;
  const near = onTarget ? null : missingOrExtraWord(answer, candidates);

  let usedLlm = false;
  let promptTokens = 0;
  let completionTokens = 0;
  let headers: Record<string, string> = {};
  let modelFeedback = normaliseFeedback(null, {
    good: praiseFor(item.context.target, true) ?? 'You wrote a clear sentence.',
    corrected: authoredCorrect || answer,
    tip: 'Check the word order once more before you send it.',
  });

  // A one-word omission is "Nearly", not a wrong-form guess for the model. The
  // full answer stays hidden until the second check.
  if (!onTarget && !near) {
    // Do not charge a learner or invent a wrong mark if there is no checker.
    if (!process.env.GROQ_API_KEY) {
      await logAiRequest(client, {
        endpoint: LOG_ENDPOINT,
        model: MODEL_ID,
        statusCode: 503,
        latencyMs: Date.now() - startedAt,
        inputChars: answer.length,
        errorMessage: 'AI checker is not configured',
      }, true);
      return NextResponse.json({ error: 'We could not check your sentence. Please try again.' }, { status: 503 });
    }
    const guard = await enforceAiUsage(client, '/api/review/check-rewrite', 1);
    headers = guard.headers;
    if (!guard.allowed && guard.response) return guard.response;

    try {
      const result = await sentenceFeedback(item.context, answer);
      if (!result) {
        // No verdict is not a mistake. Leave the text in the learner's box and
        // do not save a false mark or make a Review card for an unknown result.
        await logAiRequest(client, {
          endpoint: LOG_ENDPOINT,
          model: MODEL_ID,
          statusCode: 503,
          latencyMs: Date.now() - startedAt,
          inputChars: answer.length,
          errorMessage: 'AI checker returned no verdict',
        }, true);
        return NextResponse.json({ error: 'We could not check your sentence. Please try again.' }, { status: 503, headers });
      }
      usedLlm = true;
      promptTokens = result.promptTokens;
      completionTokens = result.completionTokens;
      onTarget = result.onTarget;
      modelFeedback = result.feedback;
      if (!onTarget) {
        // The model may reject a sentence, but it may not invent a new answer
        // form. Keep its correction only when it matches the key or an
        // authored equivalent; otherwise fall back to the teacher's answer.
        if (!correctionMatchesKey(item, modelFeedback.corrected)) {
          console.error('[week-sentence] Rejected off-key AI correction:', JSON.stringify({
            itemId: body.id,
            answer,
            corrected: modelFeedback.corrected,
          }));
          corrected = authoredCorrect || answer;
        } else {
          corrected = modelFeedback.corrected;
        }
      } else {
        corrected = modelFeedback.corrected || authoredCorrect;
        note = capitalisationNote(answer, corrected);
      }
      await logAiRequest(client, {
        endpoint: LOG_ENDPOINT,
        model: MODEL_ID,
        statusCode: 200,
        latencyMs: Date.now() - startedAt,
        inputChars: answer.length,
        promptTokens,
        completionTokens,
      }, true);
    } catch (err) {
      // The attempt is stored below either way, so the work is saved; the B1
      // wording for that lives in provider-errors, never the provider's words.
      const failure = await providerFailureResponse({
        admin: client,
        endpoint: LOG_ENDPOINT,
        model: MODEL_ID,
        error: err,
        workSaved: false,
      });
      await logAiRequest(client, {
        endpoint: LOG_ENDPOINT,
        model: MODEL_ID,
        statusCode: failure.status,
        latencyMs: Date.now() - startedAt,
        inputChars: answer.length,
        errorMessage: failure.errorMessage,
      }, true);
      return failure.response;
    }
  }

  const { error: attemptError } = await admin.from(table).insert({
    user_id: user.id,
    week_number: week,
    item_id: body.id,
    answer,
    correct: onTarget,
  });
  if (attemptError) {
    console.error('[week-sentence] Failed to save attempt:', attemptError.message);
    return NextResponse.json({ error: 'Could not save your answer. Please try again.' }, { status: 503 });
  }

  let addedToReview = false;
  // The first wrong check is only a retry: no Review card yet, so the answer
  // cannot be read from another page before the learner's second try.
  if (!onTarget && tries >= MAX_TRIES) {
    addedToReview = await addRewriteReviewCard({
      admin,
      userId: user.id,
      item,
      answer,
      corrected: corrected || authoredCorrect || answer,
    });
  } else if (onTarget && withHelp && firstWasWrong) {
    // A second-try success still leaves the first wrong answer worth reviewing.
    const firstAnswer = answerText(attempts[0]?.answer);
    if (firstAnswer && !answersEquivalentSafe(firstAnswer, authoredCorrect)) {
      addedToReview = await addRewriteReviewCard({
        admin,
        userId: user.id,
        item,
        answer: firstAnswer,
        corrected: authoredCorrect || corrected,
      });
    }
  }

  const responseHeaders = {
    ...headers,
    'Cache-Control': 'no-store',
    'X-Check-Latency-Ms': String(Date.now() - startedAt),
  };

  if (!onTarget && tries === 1) {
    return NextResponse.json(firstTryPayload(item, answer, addedToReview), { headers: responseHeaders });
  }

  if (onTarget) {
    return NextResponse.json(baseRewritePayload({
      item,
      answer,
      tries,
      withHelp,
      verdict: 'correct',
      corrected: corrected || authoredCorrect || answer,
      reason: null,
      whyNot: null,
      note,
      good: praiseFor(item.context.target, true) ?? 'You wrote a clear sentence.',
      tip: '',
      addedToReview,
      checkedWith: usedLlm ? 'model' : 'target-form',
      formBox: item.formBox ?? null,
    }), { headers: responseHeaders });
  }

  const participle = item.formBox
    ? participleErrorFeedback({ verb: item.formBox.verb, tense: item.formBox.tense, attempt: answer })
    : null;
  const reason = participle ?? item.reason ?? modelFeedback.tip;
  const whyNot = item.whyNot?.[answer] ?? null;
  return NextResponse.json(baseRewritePayload({
    item,
    answer,
    tries,
    withHelp: false,
    verdict: participle || near ? 'nearly' : 'wrong',
    corrected: corrected || authoredCorrect || answer,
    reason,
    whyNot,
    note: null,
    good: near || participle ? '' : neutralWrongFeedback(modelFeedback.good),
    // A tip is teaching, not praise: strip any congratulatory wording before
    // it appears beside a correction.
    tip: near || participle ? '' : neutralWrongFeedback(modelFeedback.tip),
    addedToReview,
    checkedWith: usedLlm ? 'model' : 'target-form',
    missingWord: near?.kind === 'missing' ? near.word : undefined,
    extraWord: near?.kind === 'extra' ? near.word : undefined,
    formBox: item.formBox ?? null,
  }), { headers: responseHeaders });
}

/** Small local guard so a missing helper cannot crash a saved correct answer. */
function answersEquivalentSafe(a: string, b: string): boolean {
  try {
    return answersEquivalent(a, b);
  } catch {
    return false;
  }
}
