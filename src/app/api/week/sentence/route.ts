import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { NextResponse } from 'next/server';
import { weekDetails as details } from '@/lib/curriculum/content/week-details.mjs';
import { vocabularyExercises as vocabularyBank } from '@/lib/curriculum/content/vocabulary-exercises.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { logAiRequest } from '@/lib/b1b2/observability';
import { providerFailureResponse } from '@/lib/b1b2/provider-failure-response';
import { sentenceFeedback, SENTENCE_MODEL_ID, type SentenceContext, type SentenceFeedback } from '@/lib/b1b2/week-sentence-feedback';
import { praiseFor, reviewCardFor } from '@/lib/curriculum/free-text-marking.mjs';
import {
  capitalisationNote,
  missingOrExtraWord,
  neutralWrongFeedback,
  onlySurfaceDifference,
  preservePersonalProperNames,
  specificWritingTip,
  writingCapitalisationNote,
} from '@/lib/curriculum/answer-feedback.mjs';
import { requiredFormFor } from '@/lib/curriculum/rewrite-requirements.mjs';
import { answersEquivalent } from '@/lib/b1b2/contractions.mjs';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import { isOpenAnswerItem, provenWrongAnswer, savedOpenAnswerNotice, type OpenItem } from '@/lib/curriculum/open-answer.mjs';
import { decideOpenAnswer, readOpenAnswers } from '@/lib/curriculum/open-answer-check';
import {
  clearlyActiveForPassive,
  correctSentenceFor,
  finalRewriteAttempts,
  matchesRewriteAnswer,
  rewriteContentOmission,
} from '@/lib/curriculum/rewrite-feedback.mjs';
import { copiesExample, grammarSentenceCount, sameSentenceWords, hasUnfilledStarter, isSentenceCountValid, sentenceCountMessage } from '@/lib/curriculum/week-sentence-copy.mjs';
import { missingTargetMessage } from '@/lib/curriculum/grammar-use-it-guidance.mjs';
import { checkGrammarUseItTarget } from '@/lib/curriculum/grammar-use-it-target-check.mjs';
import { sentenceExamples, sentenceSupport } from '@/lib/curriculum/week-sentence-support';
import { grammarUseItFeedback, type GrammarUseItFeedback } from '@/lib/b1b2/grammar-use-it-feedback';
import { certainSentenceRepairs, prioritiseGrammarUseItFeedback, summariseUseItRevision } from '@/lib/curriculum/grammar-use-it-priority.mjs';
import {
  checkVocabularyTarget,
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
 * card. Fix it rewrites use the shared open-answer rules (open-answer.mjs):
 * an answer that is not proven wrong goes to the same AI check as Review.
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
  /** The whole authored Rewrite item, for the shared open-answer rules. */
  openItem?: OpenItem;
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
    const useItSupport = grammarItem.step === 'Use it' ? sentenceSupport(week, id) : null;
    const sentenceCount = useItSupport?.kind === 'grammar-use-it' ? useItSupport.sentenceCount : undefined;
    const targetCheck = useItSupport?.kind === 'grammar-use-it' ? useItSupport.targetCheck : undefined;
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
        sentenceCount,
        targetCheck,
      },
      category: 'tense',
      openItem: grammarItem.step === 'Rewrite' ? grammarItem as OpenItem : undefined,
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
        sentenceCount: support?.kind === 'vocabulary-sentence' ? support.sentenceCount : undefined,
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
  /** Built by an authored check, so its specific wording must not be re-filtered. */
  deterministic?: boolean;
};

/** A deterministic result for a vocabulary sentence whose target is observable. */
function deterministicVocabularyResult({
  id, model, onTargetWhen, answer, check, sentenceCountValid, note,
}: {
  id: string;
  model?: string;
  onTargetWhen: string;
  answer: string;
  check: TargetCheck;
  sentenceCountValid: boolean;
  note: string | null;
}): CheckedResult {
  const example = targetExample(id, model);
  if (check.modelAnswer || (check.met && sentenceCountValid)) {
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

  const repair = check.needsAiCorrection ? repairVocabularyTarget({ id, answer, onTargetWhen }) : null;
  const corrected = repair && !answersEquivalent(answer, repair) ? repair : answer;
  const good = check.met
    ? 'Your sentence needs one change.'
    : targetFeedbackMessage(check, example) || 'Your sentence needs one change.';
  const tip = '';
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
  const modelCorrection = typeof ai.corrected === 'string' ? ai.corrected.trim() : '';
  const rawCorrected = preservePersonalProperNames(answer, modelCorrection);
  const nameOnly = modelCorrection !== rawCorrected && Boolean(rawCorrected)
    && (answersEquivalent(answer, rawCorrected) || onlySurfaceDifference(answer, rawCorrected));
  const equivalent = Boolean(rawCorrected) && answersEquivalent(answer, rawCorrected);
  // Proper-name spelling belongs in the separate note, not the main feedback
  // or its Review-card explanation.
  const namesOnlyTip = /\b(?:sagrada|fam[ií]li?a|proper\s+(?:name|noun))\b/iu;
  const usefulTip = namesOnlyTip.test(ai.tip ?? '') ? '' : ai.tip;
  const usefulGood = namesOnlyTip.test(ai.good ?? '') ? '' : ai.good;

  if (check.checked && !check.met) {
    let corrected = '';
    if (rawCorrected && !equivalent) {
      const correctedCheck = checkVocabularyTarget({ id, onTargetWhen, answer: rawCorrected, model });
      if (correctedCheck.met || !check.needsAiCorrection) corrected = rawCorrected;
    }
    if (!corrected && check.needsAiCorrection) {
      const repair = repairVocabularyTarget({ id, answer, onTargetWhen });
      if (repair && !answersEquivalent(answer, repair)) corrected = repair;
    }
    if (!corrected) corrected = answer;
    const good = targetFeedbackMessage(check, targetExample(id, model)) || neutralWrongFeedback(usefulGood);
    const tip = specificWritingTip(usefulTip, { answer, corrected, targetTerms: check.targetTerms });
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
  if (result.onTarget || surfaceOnly || (check.checked && check.met && nameOnly)) {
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
      const repair = repairVocabularyTarget({ id, answer, onTargetWhen });
      corrected = repair && !answersEquivalent(answer, repair) ? repair : answer;
    }
  }
  return {
    ...result,
    onTarget: false,
    feedback: {
      ...ai,
      good: neutralWrongFeedback(usefulGood),
      corrected,
      tip: specificWritingTip(usefulTip, { answer, corrected, targetTerms: check.targetTerms }),
      verdict: 'nearly',
      note,
    },
  };
}


function uniqueFeedbackLines(points: string[]): string[] {
  const seen = new Set<string>();
  return points.map((point) => point.trim()).filter((point) => {
    const key = point.toLocaleLowerCase('en-GB').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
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
    const message = item.context.kind === 'grammar-use-it'
      ? 'Try to use your own ideas for this task.' : 'Try to write about your own life.';
    return NextResponse.json({ copiedExample: true, message }, { headers: { 'Cache-Control': 'no-store' } });
  }
  if (hasUnfilledStarter(answer)) {
    return NextResponse.json({ error: 'Fill in the blanks with your own ideas first.' }, { status: 400 });
  }
  if (item.context.kind === 'vocabulary-sentence' && answer.length > 500) {
    return NextResponse.json({ error: 'Please keep your sentence under 500 characters.' }, { status: 400 });
  }
  const sentenceCount = grammarSentenceCount(answer);
  const sentenceCountRange = item.context.sentenceCount
    ?? (item.context.kind === 'grammar-use-it' ? { min: 2, max: 3 } : { min: 1, max: 1 });
  const sentenceCountValid = isSentenceCountValid(sentenceCount, sentenceCountRange);
  if (!sentenceCountValid) {
    return NextResponse.json({ error: sentenceCountMessage(sentenceCountRange, sentenceCount) }, { status: 400 });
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
  if (claimError || !claim) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  if (claim.status === 'limit') return NextResponse.json({ error: 'You have checked this item twice.' }, { status: 409 });
  if (claim.status === 'busy') return NextResponse.json({ error: 'A check is already in progress. Please wait.' }, { status: 409 });
  if (claim.status === 'stale') return NextResponse.json({ error: 'Your saved work has changed. Please reload this page.' }, { status: 409 });
  if (claim.status !== 'claimed' || typeof claim.claimToken !== 'string' || claim.version !== requestedVersion) {
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
  }
  const token = claim.claimToken;
  let completed = false;
  let headers: Record<string, string> = {};
  try {
    if (requestedVersion === 2 && typeof claim.previous?.answer !== 'string') {
      return NextResponse.json({ error: 'Could not load your first answer. Please try again.' }, { status: 503 });
    }
    // The same words again: the claim is released below, so no check is used and
    // no AI is called. A 400 shows its message in an older open page too.
    if (requestedVersion === 2 && sameSentenceWords(claim.previous?.answer, answer)) {
      return NextResponse.json({ error: LEARNER_MESSAGES.answerNotChanged, unchanged: true }, { status: 400 });
    }
    const isVocabulary = item.context.kind === 'vocabulary-sentence';
    const capitalNote = writingCapitalisationNote(answer);
    const targetCheck = isVocabulary
      ? checkVocabularyTarget({ id, onTargetWhen: item.context.target, answer, model: item.model })
      : null;
    const grammarTarget = item.context.kind === 'grammar-use-it'
      ? checkGrammarUseItTarget({ targetCheck: item.context.targetCheck, answer })
      : null;
    // An authored grammar or vocabulary form is checked before the model
    // verdict is trusted. Sentence count was also checked against the item's
    // own range above, so a 1–2 sentence vocabulary task is not mistaken for
    // one-only. The model still supplies a useful correction; an observed
    // missing grammar form can only make its final verdict more conservative.
    const targetDecides = Boolean(
      isVocabulary && targetCheck?.checked && (targetCheck.modelAnswer || !targetCheck.met),
    );

    let result: CheckedResult | null;
    let usedAi = false;
    if (targetDecides && isVocabulary && targetCheck) {
      result = deterministicVocabularyResult({ id, model: item.model, onTargetWhen: item.context.target, answer, check: targetCheck, sentenceCountValid, note: capitalNote });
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
          ? await grammarUseItFeedback({ ...item.context, weekNumber: week }, answer, claim.previous?.answer)
          : await sentenceFeedback({ ...item.context, weekNumber: week }, answer);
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
        return NextResponse.json({ error: 'We could not check this version. Your work is saved. Please try again.' }, { status: 503, headers });
      }
    }
    if (isVocabulary && targetCheck) {
      result = applyVocabularyFeedbackRules({
        id, model: item.model, onTargetWhen: item.context.target, answer, check: targetCheck,
        note: capitalNote, result,
      });
      // A certain mistake of our own fixed rules, also when the model missed it.
      const sentence = result.feedback as SentenceFeedback;
      const certain = targetCheck.modelAnswer ? null
        : certainSentenceRepairs({ answer, corrected: sentence.corrected, weekNumber: week });
      if (certain) {
        const praised = sentence.verdict === 'correct';
        result = {
          ...result,
          onTarget: false,
          feedback: {
            ...sentence,
            good: praised ? 'Your sentence needs one change.' : sentence.good,
            tip: sentence.tip && !praised ? sentence.tip : certain.explanation,
            corrected: certain.corrected,
            verdict: 'nearly',
          },
        };
      }
    } else if (item.context.kind === 'grammar-use-it') {
      const grammar = result.feedback as GrammarUseItFeedback;
      const ordered = prioritiseGrammarUseItFeedback({ target: item.context.target, prompt: item.context.prompt, answer, feedback: grammar, weekNumber: week });
      // Case and final punctuation never decide a verdict. A genuine meaning or
      // target error cannot become a green tick just because the model says so.
      const surfaceOnly = onlySurfaceDifference(answer, grammar.corrected);
      // Generic model suggestions can be stylistic alternatives. Only a
      // high-confidence observed error may overturn a positive model verdict.
      const authoredTargetMet = grammarTarget?.checked !== true || grammarTarget.met;
      const onTarget = authoredTargetMet && !ordered.targetError && !ordered.knownError
        && (result.onTarget || (surfaceOnly && !ordered.hasChanges)
          // The model changed only correct English ("She said she is tired").
          || Boolean(ordered.onlyCorrectEnglish));
      const support = sentenceSupport(week, id);
      const targetFeedback = !authoredTargetMet && !ordered.targetError && !ordered.meaningError
        ? (missingTargetMessage({
          targetCheck: item.context.targetCheck ?? '', answer,
          starters: support?.kind === 'grammar-use-it' ? support.starters : [],
        }) || grammarTarget?.message || ordered.feedback.target)
        : ordered.feedback.target;
      // The missing form comes first; every change in the corrected version
      // still keeps its own explanation.
      const fixPoints = targetFeedback !== ordered.feedback.target && ordered.hasChanges
        ? [ordered.feedback.target, ...ordered.feedback.otherPoints] : ordered.feedback.otherPoints;
      const spare = fixPoints.slice(2).join(' ');
      const remainingPoints = uniqueFeedbackLines([targetFeedback, ...fixPoints]);
      const comparison = requestedVersion === 2 ? {
        // Do not trust model praise about changes that did not happen (including
        // capitalization or punctuation). Describe the actual word-level diff.
        improved: summariseUseItRevision(claim.previous?.answer ?? '', answer),
        // Keep every distinct remaining fix in the stored v2 summary. The card
        // suppresses this line when the same points are already shown above.
        stillToFix: onTarget ? 'There is nothing else to fix.'
          : (remainingPoints.join(' ') || 'Check the grammar feedback above.'),
      } : {};
      // Explained changes are shown even when this week's form is still missing:
      // the first line says so. Dropping them hid every other mistake.
      result = {
        ...result,
        onTarget,
        feedback: {
          ...ordered.feedback,
          ...(!onTarget && targetFeedback !== ordered.feedback.target ? {
            target: targetFeedback,
            otherPoints: fixPoints.slice(0, 2),
            ...(spare ? { also: [ordered.feedback.also ?? 'Also:', spare].join(' ') } : {}),
          } : {}),
          ...(onTarget ? { target: "You used this week's grammar.", otherPoints: [], also: undefined } : {}),
          ...comparison,
          mainPointKind: !onTarget && ordered.meaningError ? 'meaning' : 'grammar',
          corrected: onTarget ? answer : ordered.feedback.corrected,
          verdict: onTarget ? 'correct' : 'nearly',
          note: !onTarget && !/[.!?]\s*$/u.test(answer)
            ? [ordered.feedback.note ?? capitalNote, 'Remember: full stop at the end.'].filter(Boolean).join(' ')
            : (ordered.feedback.note ?? capitalNote),
        },
      };
    }

    // After the last check the learner always sees a right version. When we have
    // no certain correction, or it still lacks the form, that is an authored example.
    if (requestedVersion === 2 && !result.onTarget) {
      const shown = result.feedback.corrected;
      const complete = !answersEquivalent(answer, shown) && (isVocabulary
        ? checkVocabularyTarget({ id, onTargetWhen: item.context.target, answer: shown, model: item.model }).met
        : checkGrammarUseItTarget({ targetCheck: item.context.targetCheck, answer: shown }).met);
      const own = sentenceSupport(week, id)?.examples ?? [];
      if (!complete && own[0]) result = { ...result, feedback: { ...result.feedback, example: own[0] } };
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
      return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503, headers });
    }
    completed = true;

    let addedToReview = false;
    if (!result.onTarget) {
      const explanations = 'otherPoints' in result.feedback
        ? [result.feedback.target, ...result.feedback.otherPoints, result.feedback.stillToFix ?? '']
        : [result.feedback.tip, result.feedback.good];
      const card = explanations.map((explanation) => reviewCardFor({
        kind: item.context.kind === 'grammar-use-it' ? 'use-it' : 'vocabulary-sentence',
        prompt: answer,
        answer,
        corrected: result.feedback.corrected,
        target: item.context.target,
        category: item.category,
        explanation,
      })).find(Boolean);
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
): Promise<AttemptRow[] | null> {
  try {
    const attempts = admin.from(table);
    if (!attempts || typeof attempts.select !== 'function') return null;
    const { data, error } = await attempts
      .select('answer, correct, created_at')
      .eq('user_id', userId)
      .eq('week_number', week)
      .eq('item_id', id)
      // Match the reload/Finish order even when historical timestamps tie.
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    if (error || !Array.isArray(data)) return null;
    return data as AttemptRow[];
  } catch {
    return null;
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

function firstTryPayload(
  item: Resolved,
  answer: string,
  addedToReview: boolean,
  activeNotPassive: boolean,
) {
  const hint = activeNotPassive
    ? `This is not passive yet. Use ${item.context.requiredForm}.`
    : (item.hint ?? (item.context.requiredForm
      ? `Hint: Use ${item.context.requiredForm}.`
      : 'Hint: Use the grammar form in the question.'));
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
    hint,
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
  // A week that is not open yet cannot be practised, same rule as the fixed items.
  const access = await checkWeekOpen({ client, userId: user.id, week: week });
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  const item = resolveItem(week, body.id);
  if (!item) return NextResponse.json({ error: 'This sentence is not available.' }, { status: 404 });

  const admin = createAdminSupabase();
  if (!admin) return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });

  if (item.context.kind !== 'grammar-rewrite') {
    return checkPersonalSentence({ client, admin, userId: user.id, week, id: body.id, answer, item, version: body.version, startedAt });
  }

  const table = attemptTable(item.context.kind);
  const history = await readRewriteAttempts(admin, user.id, week, body.id, table);
  // Never reset a two-try item because its saved history could not be read.
  if (!history) return NextResponse.json({ error: 'Could not load your saved answer. Please try again.' }, { status: 503 });
  const candidates = [item.key, ...item.accepted].filter((value): value is string => Boolean(value));
  const attempts = finalRewriteAttempts(history.map((attempt) => ({
    ...attempt,
    // Older false marks may predate the equivalence rules. Like reload, accept
    // those on read without rewriting the stored history or rejecting a true.
    correct: attempt.correct || (typeof attempt.answer === 'string' && matchesRewriteAnswer(candidates, attempt.answer)),
  })));
  const priorTries = attempts.length;
  const tries = Math.min(priorTries + 1, MAX_TRIES);
  const firstWasWrong = attempts[0]?.correct === false;
  const authoredCorrect = correctSentenceFor(item);
  const openItem = item.openItem;
  if (!openItem || !isOpenAnswerItem(openItem)) {
    return NextResponse.json({ error: 'This sentence is not available.' }, { status: 404 });
  }
  const saved = await readOpenAnswers(admin, { userId: user.id, week, id: body.id });
  if (!saved) return NextResponse.json({ error: 'Could not load your saved answer. Please try again.' }, { status: 503 });
  // One correct answer was already on the page: a right answer now is "with help".
  const sawAnswer = savedOpenAnswerNotice(openItem, saved)?.done === true;
  const withHelp = tries === 2 && firstWasWrong;

  // The first correct answer or the second check is final. Older clients could
  // have written later rows; replay the actual final row, not a later attempt.
  if (attempts[0]?.correct === true || priorTries >= MAX_TRIES) {
    const finalTries = attempts[0]?.correct === true ? 1 : MAX_TRIES;
    const last = attempts[finalTries - 1];
    const lastAnswer = answerText(last?.answer) || answer;
    const lastCorrect = last?.correct === true;
    const ownWording = !matchesRewriteAnswer(candidates, lastAnswer);
    if (lastCorrect) {
      return NextResponse.json(baseRewritePayload({
        item,
        answer: lastAnswer,
        tries: finalTries,
        withHelp: sawAnswer || (finalTries === 2 && firstWasWrong),
        verdict: 'correct',
        corrected: ownWording ? lastAnswer : authoredCorrect || lastAnswer,
        reason: null,
        whyNot: null,
        note: null,
        good: (ownWording ? null : praiseFor(item.context.target, true)) ?? 'You wrote a clear sentence.',
        tip: '',
        addedToReview: false,
        checkedWith: 'target-form',
        formBox: item.formBox ?? null,
      }), { headers: { 'Cache-Control': 'no-store' } });
    }
    const near = missingOrExtraWord(lastAnswer, candidates);
    const omission = rewriteContentOmission({ answer: lastAnswer, candidates, requiredForm: item.context.requiredForm });
    const activeNotPassive = clearlyActiveForPassive(lastAnswer, item.context.requiredForm);
    return NextResponse.json(baseRewritePayload({
      item,
      answer: lastAnswer,
      tries: MAX_TRIES,
      withHelp: false,
      verdict: omission || near ? 'nearly' : 'wrong',
      corrected: authoredCorrect || lastAnswer,
      reason: item.reason ?? null,
      whyNot: item.whyNot?.[lastAnswer] ?? null,
      note: null,
      good: omission?.message ?? (activeNotPassive ? 'This sentence is not passive yet.' : ''),
      tip: '',
      addedToReview: false,
      checkedWith: 'target-form',
      missingWord: !omission && near?.kind === 'missing' ? near.word : undefined,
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
  const activeNotPassive = !onTarget && clearlyActiveForPassive(answer, item.context.requiredForm);

  let headers: Record<string, string> = {};
  let checkedWith = 'target-form';
  let checkReason: string | null = null;
  const proven = onTarget ? null : provenWrongAnswer(openItem, answer);

  // An authored answer is right and a proven mistake is wrong, with no AI. Every
  // other sentence goes to the same check that Review uses, so a good answer
  // that is not in our list is never marked wrong only for being different.
  if (!onTarget) {
    const decision = await decideOpenAnswer({
      client, admin, endpoint: LOG_ENDPOINT, userId: user.id, week, item: openItem, answer, saved,
    });
    if (decision.kind === 'response') return decision.response;
    if (decision.kind === 'save-failed') return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
    headers = decision.headers;
    if (decision.kind === 'notice') {
      return NextResponse.json({ notice: decision.notice }, { headers: { ...headers, 'Cache-Control': 'no-store' } });
    }
    if (decision.kind === 'right') {
      onTarget = true;
      corrected = answer;
      note = null;
    } else {
      checkReason = decision.reason;
    }
    if (!proven) checkedWith = 'model';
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
    return NextResponse.json({ error: LEARNER_MESSAGES.saveFailed }, { status: 503 });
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
      corrected: authoredCorrect || answer,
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
    return NextResponse.json(firstTryPayload(item, answer, addedToReview, activeNotPassive), { headers: responseHeaders });
  }

  if (onTarget) {
    return NextResponse.json(baseRewritePayload({
      item,
      answer,
      tries,
      withHelp: withHelp || sawAnswer,
      verdict: 'correct',
      corrected: corrected || authoredCorrect || answer,
      reason: null,
      whyNot: null,
      note,
      good: (checkedWith === 'model' ? null : praiseFor(item.context.target, true)) ?? 'You wrote a clear sentence.',
      tip: '',
      addedToReview,
      checkedWith,
      formBox: item.formBox ?? null,
    }), { headers: responseHeaders });
  }

  return NextResponse.json(baseRewritePayload({
    item,
    answer,
    tries,
    withHelp: false,
    verdict: proven?.nearly || near ? 'nearly' : 'wrong',
    corrected: authoredCorrect || answer,
    reason: (proven?.nearly ? proven.message : null) ?? item.reason ?? null,
    whyNot: item.whyNot?.[answer] ?? checkReason,
    note: null,
    good: activeNotPassive ? 'This sentence is not passive yet.' : '',
    tip: '',
    addedToReview,
    checkedWith,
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
