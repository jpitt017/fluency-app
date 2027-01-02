import { createServerSupabase } from '@/utils/supabase/server';
import { isAdultConfirmed } from '@/lib/auth/adult-confirmation.mjs';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { reviewSchemaSupports0070 } from './schema-compat.mjs';
import { ERROR_CATEGORY_LABELS } from './feedback-schema';
import { deletedWeekRecordings, weekSpeakingAttemptRecordings, weekSpeakingTakeRecording } from './week-speaking-recordings.mjs';
import {
  IMPROVED_TTS_ENDPOINT,
  madridMonthStartIso,
  resolveMonthlyTtsCharLimit,
} from './improved-tts-config.mjs';
import { planQueue } from './review-queue.mjs';
import { normalizeSentenceForCompare } from './diff';
import { participleSecurityLabel } from '@/lib/curriculum/participle-practice.mjs';
import { savedLevelTestResult } from '@/lib/curriculum/placement-progress.mjs';
import { countExtraCardsDue, loadExtraReviewCards } from '@/lib/curriculum/extra-words.mjs';
import { enrichErrorReviewCard, enrichVocabReviewCard } from '@/lib/curriculum/review-enrichment';
import type {
  AiObservabilitySummary,
  DashboardSkillTelemetry,
  ErrorReviewCardRow,
  HeaderSummary,
  PlacementQuestionRow,
  PlacementTextRow,
  RecurringErrorTag,
  ReviewQueueCard,
  TeacherRosterLearner,
  VocabCardState,
  VocabDueRow,
  XpEventRow,
} from './types';
import { isPart3Attempt, part3AttemptPlaceLabel, part3AttemptRecordings, part3PlaceLabel, teacherPart3Recordings, type Part3Recording } from './teacher-part3.mjs';
import { readPart3TurnsWithSource } from './speaking-part3.mjs';
import { TRANSCRIPTION_BACKUP_ENDPOINT, transcriptionBackupSummary } from './transcription-backup.mjs';

/** The live placement diagnostic. `legacy` rows exist alongside it and must not leak in. */
export const PLACEMENT_VERSION = 'v2';

const ERROR_TAG_LABELS: Record<string, string> = {
  ...ERROR_CATEGORY_LABELS,
  articles: 'Articles (a/the)',
  prepositions: 'Prepositions (in/on/at)',
  tense_aspect: 'Verb tenses',
  collocations: 'Natural collocations',
  connectors: 'Linking words',
  pronunciation_stress: 'Word stress and connected speech',
};

export async function getViewer() {
  const supabase = await createServerSupabase();
  if (!supabase) return { user: null, signedIn: false, role: null };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, signedIn: false, role: null };

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle();
  const role = profile?.role === 'teacher' || profile?.role === 'admin' ? profile.role : 'learner';
  return { user, signedIn: true, role };
}

/** True while the learner has a paid subscription that deletion would not cancel. */
export async function loadSubscriptionActive(userId: string): Promise<boolean> {
  const supabase = await createServerSupabase();
  if (!supabase) return false;
  const { data, error } = await supabase.from('profiles').select('subscription_status').eq('id', userId).maybeSingle();
  // If the check fails, show the payment sentence rather than hide it.
  if (error) return true;
  return ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused'].includes(data?.subscription_status ?? '');
}

export async function loadDashboard(): Promise<{
  signedIn: boolean;
  userId: string | null;
  recentXp: XpEventRow[];
  weeklyGoalHours: number;
  subscriptionStatus: string | null;
  telemetry: DashboardSkillTelemetry;
}> {
  const emptyTelemetry: DashboardSkillTelemetry = {
    activeVocabMastered: 0,
    activeVocabTotal: 0,
    speakingCount: 0,
    speakingLatest: null,
    speakingDelta: null,
    writingCount: 0,
    writingLatest: null,
    writingDelta: null,
    recurringErrors: [],
    errorsPer100Words: null,
    errorsPer100WordsDelta: null,
    hasEnoughWordData: false,
    hasEnoughTrendData: false,
    minWordsRequired: 200,
    totalWordsEvaluated: 0,
    placementRecommendation: null,
  };

  const supabase = await createServerSupabase();
  if (!supabase) {
    return {
      signedIn: false,
      userId: null,
      recentXp: [],
      weeklyGoalHours: 3.5,
      subscriptionStatus: null,
      telemetry: emptyTelemetry,
    };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      signedIn: false,
      userId: null,
      recentXp: [],
      weeklyGoalHours: 3.5,
      subscriptionStatus: null,
      telemetry: emptyTelemetry,
    };
  }

  const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const fourteenDaysAgoIso = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();

  const [
    xpRes,
    prefRes,
    subRes,
    vocabMasteredRes,
    vocabTotalRes,
    speakingRes,
    writingRes,
    learnerErrorsRes,
  ] = await Promise.all([
    supabase
      .from('xp_events')
      .select('id, source, points, note, created_at')
      .order('created_at', { ascending: false })
      .limit(6),
    supabase.from('curriculum_preferences').select('target_hours_per_week').maybeSingle(),
    supabase.from('profiles').select('subscription_status, placement_result').eq('id', user.id).maybeSingle(),
    supabase
      .from('vocab_cards')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('ladder_step', 3),
    supabase
      .from('vocab_cards')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id),
    supabase
      .from('speaking_attempts')
      .select('overall, word_count, created_at, feedback')
      .eq('user_id', user.id)
      .eq('status', 'evaluated')
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('writing_submissions')
      .select('overall, word_count, created_at, feedback')
      .eq('user_id', user.id)
      .eq('status', 'evaluated')
      .order('created_at', { ascending: false })
      .limit(30),
    supabase
      .from('learner_errors')
      .select('category, created_at, source_word_count')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(300),
  ]);


  const speakingRows = (speakingRes.data ?? []) as {
    overall: number | null;
    word_count: number | null;
    created_at: string;
    feedback: { errorPatterns?: string[] } | null;
  }[];
  const writingRows = (writingRes.data ?? []) as {
    overall: number | null;
    word_count: number | null;
    created_at: string;
    feedback: { errorPatterns?: string[] } | null;
  }[];

  const speakingLatest = typeof speakingRows[0]?.overall === 'number' ? Math.round(speakingRows[0].overall) : null;
  const speakingPrev = typeof speakingRows[1]?.overall === 'number' ? Math.round(speakingRows[1].overall) : null;
  const writingLatest = typeof writingRows[0]?.overall === 'number' ? Math.round(writingRows[0].overall) : null;
  const writingPrev = typeof writingRows[1]?.overall === 'number' ? Math.round(writingRows[1].overall) : null;

  let totalWords = 0;
  let currentWeekWords = 0;
  let prevWeekWords = 0;
  for (const row of [...speakingRows, ...writingRows]) {
    const wc = Number(row.word_count ?? 0);
    if (wc > 0) {
      totalWords += wc;
      if (row.created_at >= sevenDaysAgoIso) currentWeekWords += wc;
      else if (row.created_at >= fourteenDaysAgoIso) prevWeekWords += wc;
    }
  }

  const tagCounts = new Map<string, number>();
  const weeklyCounts = new Map<string, number>();
  const prevWeeklyCounts = new Map<string, number>();

  const normalizedErrors = (learnerErrorsRes.data ?? []) as {
    category: string;
    created_at: string;
    source_word_count: number | null;
  }[];

  let totalErrorsCurrentWeek = 0;
  let totalErrorsPrevWeek = 0;

  if (normalizedErrors.length > 0) {
    for (const row of normalizedErrors) {
      tagCounts.set(row.category, (tagCounts.get(row.category) ?? 0) + 1);
      if (row.created_at >= sevenDaysAgoIso) {
        weeklyCounts.set(row.category, (weeklyCounts.get(row.category) ?? 0) + 1);
        totalErrorsCurrentWeek++;
      } else if (row.created_at >= fourteenDaysAgoIso) {
        prevWeeklyCounts.set(row.category, (prevWeeklyCounts.get(row.category) ?? 0) + 1);
        totalErrorsPrevWeek++;
      }
    }
  }

  const MIN_WORDS_FOR_RATE = 200;
  const hasEnoughWordData = totalWords >= MIN_WORDS_FOR_RATE;
  const hasEnoughTrendData =
    currentWeekWords >= MIN_WORDS_FOR_RATE && prevWeekWords >= MIN_WORDS_FOR_RATE;

  const safeWordsTotal = totalWords > 0 ? totalWords : 100;
  const currentDensityDenom = currentWeekWords > 0 ? currentWeekWords : safeWordsTotal;

  const errorsPer100Words =
    hasEnoughWordData && normalizedErrors.length > 0
      ? Number(((normalizedErrors.length / totalWords) * 100).toFixed(1))
      : null;

  const currentRate = hasEnoughTrendData
    ? Number(((totalErrorsCurrentWeek / currentWeekWords) * 100).toFixed(1))
    : null;
  const prevRate = hasEnoughTrendData
    ? Number(((totalErrorsPrevWeek / prevWeekWords) * 100).toFixed(1))
    : null;
  const errorsPer100WordsDelta =
    currentRate !== null && prevRate !== null ? Number((currentRate - prevRate).toFixed(1)) : null;

  const recurringErrors: RecurringErrorTag[] = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([tag, count]) => {
      const wkCount = weeklyCounts.get(tag) ?? 0;
      const prevWkCount = prevWeeklyCounts.get(tag) ?? 0;
      const per100 = Number((((currentWeekWords > 0 ? wkCount : count) / currentDensityDenom) * 100).toFixed(1));
      const per100Prev = hasEnoughTrendData
        ? Number(((prevWkCount / prevWeekWords) * 100).toFixed(1))
        : null;
      const trend: RecurringErrorTag['trend'] =
        !hasEnoughTrendData || per100Prev === null
          ? 'stable'
          : per100 < per100Prev - 0.1
            ? 'improving'
            : per100 > per100Prev + 0.1
              ? 'worsening'
              : 'stable';

      return {
        tag,
        label: ERROR_TAG_LABELS[tag] ?? tag.replace(/_/g, ' '),
        count,
        weeklyCount: wkCount,
        per100Words: per100,
        per100WordsPrev: per100Prev,
        trend,
      };
    });

  const placementRaw = subRes.data?.placement_result as { band?: string; recommended_lesson?: number } | null | undefined;

  return {
    signedIn: true,
    userId: user.id,
    recentXp: (xpRes.data as XpEventRow[] | null) ?? [],
    weeklyGoalHours: Number(prefRes.data?.target_hours_per_week ?? 3.5),
    subscriptionStatus: subRes.data?.subscription_status ?? null,
    telemetry: {
      activeVocabMastered: vocabMasteredRes.count ?? 0,
      activeVocabTotal: vocabTotalRes.count ?? 0,
      speakingCount: speakingRows.length,
      speakingLatest,
      speakingDelta: speakingLatest !== null && speakingPrev !== null ? speakingLatest - speakingPrev : null,
      writingCount: writingRows.length,
      writingLatest,
      writingDelta: writingLatest !== null && writingPrev !== null ? writingLatest - writingPrev : null,
      recurringErrors,
      errorsPer100Words,
      errorsPer100WordsDelta,
      hasEnoughWordData,
      hasEnoughTrendData,
      minWordsRequired: MIN_WORDS_FOR_RATE,
      totalWordsEvaluated: totalWords,
      placementRecommendation: placementRaw ?? null,
    },
  };
}

export async function loadHeaderSummary(): Promise<HeaderSummary> {
  try {
    const supabase = await createServerSupabase();
    if (!supabase) {
      return { signedIn: false, level: null };
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return { signedIn: false, level: null };
    }

    const profileRes = await supabase.from('profiles').select('placement_result, role').eq('id', user.id).maybeSingle();

    return {
      signedIn: true,
      level: savedLevelTestResult(profileRes.data?.placement_result as { band?: unknown } | null | undefined),
      role: (profileRes.data?.role as HeaderSummary['role']) ?? 'learner',
      // Either the learner's own confirmation or the teacher's (pilot, 7.3).
      adultConfirmed: isAdultConfirmed(user.user_metadata) || isAdultConfirmed(user.app_metadata),
    };
  } catch {
    return { signedIn: false, level: null };
  }
}

/** The learner's next word cards to come due, in the shape get_due_cards() returns. */
async function upcomingWordCards(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabase>>>, userId: string, now: Date, limit: number,
): Promise<{ data: VocabDueRow[]; error: null }> {
  const { data, error } = await supabase
    .from('vocab_cards')
    .select('id, due_at, vocab_item_id, vocab_items(term, part_of_speech, definition, example, translation_es)')
    .eq('user_id', userId)
    .eq('suspended', false)
    .gt('due_at', now.toISOString())
    .order('due_at', { ascending: true })
    .limit(limit);
  if (error) console.error('[review] could not read upcoming word cards:', error.message);
  const rows = (data ?? []).flatMap((row) => {
    const item = Array.isArray(row.vocab_items) ? row.vocab_items[0] : row.vocab_items;
    return item ? [{ ...item, card_id: row.id, vocab_item_id: row.vocab_item_id, due_at: row.due_at } as unknown as VocabDueRow] : [];
  });
  return { data: rows, error: null };
}

/**
 * Today's review queue.
 *
 * Two card types share one daily allowance: error-repair cards from the learner's
 * own mistakes, and vocabulary cards fed by the weekly steps. They are fetched
 * as two due lists, merged, ordered and cut at the day's limits by
 * `planQueue()`: due mistake cards first, then due word cards, then new cards.
 *
 * The count of what has already been reviewed today is read here rather than in
 * the browser, so reloading the page does not hand out twenty more cards; the
 * same is true of today's new cards, which is what the 10-a-day limit counts.
 *
 * Quiz cards (error repair) also carry whether they have a typed answer:
 * a card with no typed answer keeps its four self-rating buttons, and a
 * vocabulary card is answered by recall, so it is self-rated.
 */
export async function loadReviewQueue(options: { ignoreCap?: boolean; ahead?: number } = {}): Promise<{
  signedIn: boolean;
  queue: ReturnType<typeof planQueue> & { cards: ReviewQueueCard[] };
  totalDue: number;
  reviewedToday: number;
  newToday: number;
  /** Cards waiting beyond today's allowance, for the staff view. */
  waiting: { due: number; new: number };
}> {
  const empty = planQueue([]);
  const signedOut = {
    signedIn: false,
    queue: { ...empty, cards: [] },
    totalDue: 0,
    reviewedToday: 0,
    newToday: 0,
    waiting: { due: 0, new: 0 },
  };
  const supabase = await createServerSupabase();
  if (!supabase) return signedOut;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return signedOut;

  const now = new Date();
  // The same day boundary the database uses: apply_fsrs_review() stamps
  // last_reviewed_on with current_date, and this has to count the same stamp.
  const today = now.toISOString().slice(0, 10);

  // 0070 adds check_due_at/finished_at/first_reviewed_on. During a rolling
  // deployment the new app can serve against the old database for a few minutes,
  // so the read has to degrade to 0080's columns instead of 400-ing.
  const hasReviewSchedule = await reviewSchemaSupports0070(supabase);
  const cardColumns = hasReviewSchedule
    ? 'id, category, prompt_sentence, corrected_sentence, context_sentence, normalized_key, card_format, occurrence_count, mastered, explanation, due_at, interval_days, stability, difficulty, fsrs_state, learning_steps, reps, lapses, last_review_at, last_reviewed_on, check_due_at, finished_at'
    : 'id, category, prompt_sentence, corrected_sentence, context_sentence, normalized_key, card_format, occurrence_count, mastered, explanation, due_at, interval_days, stability, difficulty, fsrs_state, learning_steps, reps, lapses, last_review_at, last_reviewed_on';
  const vocabStateColumns = hasReviewSchedule
    ? 'id, reps, lapses, interval_days, stability, difficulty, fsrs_state, learning_steps, last_review_at, check_due_at, first_reviewed_on'
    : 'id, reps, lapses, interval_days, stability, difficulty, fsrs_state, learning_steps, last_review_at';

  // Every due card, not only the first 20: the page has to know how many are
  // left over to decide whether "Review more" is worth offering. One row per
  // learner-day cap keeps this small in practice.
  const ahead = Math.max(0, options.ahead ?? 0);
  const activeErrorCards = () => supabase
      .from('error_review_cards')
      // The cast is type-only: the client's generated types need a literal
      // select string, and the columns differ per schema at runtime.
      .select(cardColumns as '*')
      .eq('user_id', user.id)
      .eq('suspended', false)
      .eq('mastered', false)
      .order('due_at', { ascending: true });
  const [errorResult, vocabResult, errorToday, vocabToday, newErrorToday, newVocabToday, extraWords] = await Promise.all([
    // "Practise anyway" (7.64) brings forward the next cards to come due.
    ahead
      ? activeErrorCards().gt('due_at', now.toISOString()).limit(ahead)
      : activeErrorCards().lte('due_at', now.toISOString()).limit(200),
    ahead ? upcomingWordCards(supabase, user.id, now, ahead) : supabase.rpc('get_due_cards', { p_limit: 200 }),
    supabase
      .from('error_review_cards')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('last_reviewed_on', today),
    supabase
      .from('vocab_reviews')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('reviewed_at', `${today}T00:00:00.000Z`),
    // A card "entered Review" on the day it was first graded (reps 0 -> 1).
    // This is what the 10-new-cards-a-day limit counts. Before 0070 there is no
    // such column, and the limit simply has no history to count: 0080 graded a
    // card with the same function that stamped last_reviewed_on, so on the old
    // schema today's first reviews are already counted by the daily cap above.
    hasReviewSchedule
      ? supabase
        .from('error_review_cards')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('first_reviewed_on', today)
      : Promise.resolve({ count: 0, error: null }),
    hasReviewSchedule
      ? supabase
        .from('vocab_cards')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .eq('first_reviewed_on', today)
      : Promise.resolve({ count: 0, error: null }),
    loadExtraReviewCards(supabase, user.id, { now, ahead }),
  ]);

  const errorRows = (errorResult.data as (ErrorReviewCardRow & { normalized_key?: string | null })[] | null) ?? [];
  // Finished cards never come back, whatever their due date says. This is
  // filtered here rather than in the query so the read also works on 0080,
  // where `finished_at` does not exist yet.
  const errorCards = errorRows.filter((card) => !card.finished_at);
  const vocabRows = (vocabResult.data as VocabDueRow[] | null) ?? [];

  // get_due_cards() returns what the card *is*, not where it is in the schedule,
  // so the card's own FSRS state is read here. Without it every word card would
  // look brand new (reps null) and the new-card limit would count it again
  // every day, and the page could not know a card was at its one-more check.
  const vocabState = new Map<string, VocabCardState>();
  if (vocabRows.length) {
    const { data: states } = await supabase
      .from('vocab_cards')
      .select(vocabStateColumns as '*')
      .eq('user_id', user.id)
      .in('id', vocabRows.map((row) => row.card_id));
    for (const row of (states ?? []) as VocabCardState[]) vocabState.set(row.id, row);
  }

  const allCards: ReviewQueueCard[] = [
    ...errorCards.map((card) => {
      const reviewMeta = enrichErrorReviewCard(card);
      const { normalized_key: _unusedKey, ...rest } = card;
      void _unusedKey;
      const contextSentence = card.context_sentence
        && normalizeSentenceForCompare(card.context_sentence) !== normalizeSentenceForCompare(card.prompt_sentence)
        ? card.context_sentence
        : null;
      return {
        ...rest,
        context_sentence: contextSentence,
        corrected_sentence: reviewMeta.displayCorrectedSentence || card.corrected_sentence,
        explanation: reviewMeta.rule?.reason || card.explanation,
        type: 'error' as const,
        // An error card is repaired by typing (or choosing an option); that is the whole exercise.
        hasTypedAnswer: true as const,
        reviewMeta,
      };
    }),
    ...vocabRows.map((row) => {
      const vocabMeta = enrichVocabReviewCard(row);
      const state = vocabState.get(row.card_id);
      return {
        type: 'vocab' as const,
        id: row.card_id,
        vocab_item_id: row.vocab_item_id,
        term: row.term,
        definition: vocabMeta.meaning || row.definition,
        example: row.example,
        part_of_speech: row.part_of_speech,
        translation_es: vocabMeta.es,
        due_at: row.due_at,
        interval_days: state?.interval_days ?? null,
        stability: state?.stability ?? null,
        difficulty: state?.difficulty ?? null,
        fsrs_state: state?.fsrs_state ?? null,
        learning_steps: state?.learning_steps ?? null,
        reps: state?.reps ?? 0,
        lapses: state?.lapses ?? 0,
        last_review_at: state?.last_review_at ?? null,
        last_reviewed_on: null,
        check_due_at: state?.check_due_at ?? null,
        first_reviewed_on: state?.first_reviewed_on ?? null,
        hasTypedAnswer: false as const,
        vocabMeta,
      };
    }),
    ...extraWords.cards,
  ];

  const cards = ahead
    ? [...allCards].sort((a, b) => Number(a.type === 'extra') - Number(b.type === 'extra') || String(a.due_at).localeCompare(String(b.due_at))).slice(0, ahead)
    : allCards;
  const reviewedToday = (errorToday.count ?? 0) + (vocabToday.count ?? 0) + extraWords.reviewedToday;
  const newToday = (newErrorToday.count ?? 0) + (newVocabToday.count ?? 0) + extraWords.newToday;
  // "Review more" lifts the card cap for this sitting; the 15 minutes stay.
  const plan = planQueue(cards, { reviewedToday, newToday, wantMore: options.ignoreCap || ahead > 0 });
  // planQueue decided both the order and which cards fit; take exactly its list
  // rather than re-slicing the order, or a new card held back for the 10-a-day
  // limit would slide a later card into the gap.
  const queue = { ...plan, cards: plan.cards as ReviewQueueCard[] };

  return {
    signedIn: true,
    queue,
    totalDue: cards.length,
    reviewedToday,
    newToday,
    waiting: {
      due: plan.remaining,
      new: plan.newWaiting,
    },
  };
}

/**
 * How many cards are waiting by the end of tomorrow, across both card types
 * (task 49 · 7.64). Cards not reached today are included: they wait too.
 */
export async function loadTomorrowCount(): Promise<number | null> {
  const supabase = await createServerSupabase();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (!supabase || !user) return null;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const end = `${tomorrow}T23:59:59.999Z`;
  const [errors, words, extra] = await Promise.all([
    supabase.from('error_review_cards').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('suspended', false).eq('mastered', false).lte('due_at', end),
    supabase.from('vocab_cards').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).eq('suspended', false).lte('due_at', end),
    countExtraCardsDue(supabase, user.id, end),
  ]);
  if (errors.error || words.error) return null;
  return (errors.count ?? 0) + (words.count ?? 0) + extra;
}

/**
 * "Verb forms you know well: X of 80" for the dashboard: verbs whose participle
 * Review card FSRS now leaves for a week or more.
 *
 * Rolling-deploy tolerant like the queue read: finished_at only exists on 0070.
 */
export async function loadParticipleSecurity(): Promise<string> {
  const supabase = await createServerSupabase();
  if (!supabase) return participleSecurityLabel([]);
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return participleSecurityLabel([]);

  const hasReviewSchedule = await reviewSchemaSupports0070(supabase);
  const columns = hasReviewSchedule ? 'normalized_key, mastered, interval_days, finished_at' : 'normalized_key, mastered, interval_days';
  const { data, error } = await supabase
    .from('error_review_cards')
    .select(columns as '*')
    .eq('user_id', user.id)
    .like('normalized_key', 'participle:%')
    .limit(80);
  if (error) {
    console.error('participle security load failed:', error.message);
    return participleSecurityLabel([]);
  }
  return participleSecurityLabel((data ?? []) as { normalized_key?: string | null; mastered?: boolean | null; interval_days?: number | null; finished_at?: string | null }[]);
}

export interface OperationalErrorDailyRow {
  day_utc: string;
  page: string;
  action: string;
  event_kind: 'client_error' | 'server_error' | 'save_failure' | 'ai_failure';
  event_count: number;
  last_seen_at: string;
}

export async function loadErrorMonitoringSummary(days = 90): Promise<{ supported: boolean; rows: OperationalErrorDailyRow[] }> {
  const admin = createAdminSupabase();
  if (!admin) return { supported: false, rows: [] };
  try {
    const { data, error } = await admin.rpc('get_app_error_daily', { p_days: Math.min(90, Math.max(1, days)) });
    if (error || !Array.isArray(data)) return { supported: false, rows: [] };
    return { supported: true, rows: data as OperationalErrorDailyRow[] };
  } catch {
    return { supported: false, rows: [] };
  }
}

/**
 * How often the Whisper backup was used in the last `days` days, for the
 * Teacher Console (task 49 · 4.3). The page has already checked the staff role.
 * Null when the log cannot be read.
 */
export async function loadTranscriptionBackups(days = 30): Promise<string | null> {
  const admin = createAdminSupabase();
  if (!admin) return null;
  const { data, error } = await admin
    .from('ai_request_logs')
    .select('error_message')
    .eq('endpoint', TRANSCRIPTION_BACKUP_ENDPOINT)
    .gte('created_at', new Date(Date.now() - days * 86_400_000).toISOString())
    .limit(1000);
  if (error) {
    console.error('transcription backup count failed:', error.message);
    return null;
  }
  return transcriptionBackupSummary(data);
}

export async function loadObservabilitySummary(days = 7): Promise<AiObservabilitySummary | null> {
  const supabase = await createServerSupabase();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase.rpc('get_ai_observability_summary', { p_days: days });
  if (error || !data) return null;

  let ttsMonthlyChars = 0;
  const admin = createAdminSupabase();
  if (admin) {
    const { data: ttsRows } = await admin
      .from('ai_request_logs')
      .select('input_chars')
      .eq('endpoint', IMPROVED_TTS_ENDPOINT)
      .eq('cache_hit', false)
      .eq('status_code', 200)
      .gte('created_at', madridMonthStartIso());
    if (Array.isArray(ttsRows)) {
      ttsMonthlyChars = ttsRows.reduce(
        (sum, row) => sum + (typeof row?.input_chars === 'number' && row.input_chars > 0 ? row.input_chars : 0),
        0,
      );
    }
  }

  return {
    ...(data as AiObservabilitySummary),
    tts_monthly_chars: ttsMonthlyChars,
    tts_monthly_char_limit: resolveMonthlyTtsCharLimit(process.env.ELEVENLABS_MONTHLY_CHAR_LIMIT),
  };
}

/** Learner-facing placement questions: no answer indices, via the safe view. */
export async function loadPlacementQuestions(): Promise<PlacementQuestionRow[]> {
  const supabase = await createServerSupabase();
  if (!supabase) return [];
  // `placement_questions_safe` returns the active v2 questions plus the 24 legacy
  // ones, and both versions share sort_order 1–24. Ordering by sort_order alone
  // therefore interleaves them: 48 rows, two per question, each with four options.
  // The page then rendered eight answer buttons per question and the component's
  // "answers.length !== questions.length" read was meaningless. Select the
  // version explicitly and dedupe by position so a question is never shown twice.
  const { data, error } = await supabase
    .from('placement_questions_safe')
    .select('id, sort_order, area, skill, question, options, code, text_id, version')
    .eq('version', PLACEMENT_VERSION)
    .order('sort_order', { ascending: true });
  if (error || !data) return [];
  const seen = new Set<number>();
  return data
    .filter((row) => {
      const order = Number(row.sort_order);
      if (seen.has(order)) return false;
      seen.add(order);
      return true;
    })
    .map((row) => ({
      id: String(row.id),
      sort_order: Number(row.sort_order),
      code: String(row.code),
      text_id: row.text_id ? String(row.text_id) : null,
      skill: row.skill === 'grammar' || row.skill === 'vocabulary' || row.skill === 'reading' ? row.skill : null,
      area: String(row.area),
      question: String(row.question),
      options: Array.isArray(row.options) ? row.options.map(String) : [],
    }));
}

/** Public reading passages for the placement quiz. */
export async function loadPlacementTexts(): Promise<PlacementTextRow[]> {
  const supabase = await createServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase.from('placement_texts_safe').select('id, title, body');
  if (error || !data) return [];
  return data.map((row) => ({ id: String(row.id), title: String(row.title), body: String(row.body) }));
}

/** Server-only answer key for placement scoring; never sent to the browser. */
export async function loadPlacementAnswerKey(): Promise<{ options: string[]; answer: string }[]> {
  const admin = createAdminSupabase();
  if (!admin) {
    console.error('[placement] Answer key client is not configured');
    return [];
  }
  const { data, error } = await admin
    .from('placement_questions')
    .select('options, answer_index')
    .eq('active', true)
    .eq('version', 'v2')
    .order('sort_order', { ascending: true });
  if (error || !data) {
    console.error('[placement] Could not load answer key:', error ?? 'no data');
    return [];
  }
  return data.map((row) => {
    const options = Array.isArray(row.options) ? row.options.map(String) : [];
    return { options, answer: options[Number(row.answer_index)] };
  });
}

export async function loadTeacherRoster(): Promise<{
  signedIn: boolean;
  authorized: boolean;
  learners: TeacherRosterLearner[];
}> {
  const supabase = await createServerSupabase();
  if (!supabase) return { signedIn: false, authorized: false, learners: [] };

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { signedIn: false, authorized: false, learners: [] };

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle();

  const role = profile?.role;
  if (role !== 'teacher' && role !== 'admin') {
    return { signedIn: true, authorized: false, learners: [] };
  }

  // Pin learner generations before loading any roster data. If a deletion
  // happens between these reads, the old generation makes a later pilot write
  // fail closed instead of resurrecting an assignment from a stale page.
  // 0080 has no such RPC; the old schema retains its existing behavior.
  const generationRes = await supabase.rpc('teacher_get_data_deletion_generations');
  if (generationRes.error && !['PGRST202', '42883'].includes(generationRes.error.code)) {
    console.error('teacher deletion generations unavailable:', generationRes.error.message);
  }
  const generations = generationRes.data && typeof generationRes.data === 'object' && !Array.isArray(generationRes.data)
    ? generationRes.data as Record<string, unknown> : {};

  const [{ data, error }, attemptsRes, pilotRes, extraRes] = await Promise.all([
    supabase.rpc('teacher_get_roster'),
    supabase
      .from('mediation_attempts')
      .select('id, user_id, week, task_key, transcript, response_text, feedback, needs_review, review_reason, disputed, created_at')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('pilot_learners').select('user_id'),
    // Numbers only, and only for staff (0109). Absent before it is live.
    supabase.rpc('teacher_get_extra_practice'),
  ]);
  if (error) {
    console.error('teacher_get_roster failed:', error.message);
    return { signedIn: true, authorized: true, learners: [] };
  }

  const extraPractice = (extraRes.error ? {} : extraRes.data ?? {}) as Record<string, TeacherRosterLearner['extra_practice']>;

  const attemptsByUser = new Map<string, TeacherRosterLearner['mediation_attempts']>();
  for (const row of attemptsRes.data ?? []) {
    const list = attemptsByUser.get(row.user_id) ?? [];
    list.push({
      id: String(row.id),
      week: Number(row.week),
      task_key: String(row.task_key),
      transcript: row.transcript ? String(row.transcript) : null,
      response_text: row.response_text ? String(row.response_text) : null,
      feedback: (row.feedback ?? {}) as Record<string, unknown>,
      needs_review: Boolean(row.needs_review),
      review_reason: row.review_reason ? String(row.review_reason) : null,
      disputed: Boolean(row.disputed),
      created_at: String(row.created_at),
    });
    attemptsByUser.set(row.user_id, list);
  }

  const roster = (Array.isArray(data) ? data : []) as TeacherRosterLearner[];
  const recordingsByUser = new Map<string, ReturnType<typeof weekSpeakingAttemptRecordings>>();
  const weeklyTakesByUser = new Map<string, NonNullable<TeacherRosterLearner['weekly_takes']>>();
  // The roster RPC is already staff-gated. Use the service-role client for the
  // weekly rows when available so teacher playback works before 0062 is applied
  // to a project; otherwise the authenticated client's staff RLS policy applies.
  const recordingClient = createAdminSupabase() ?? supabase;
  if (roster.length > 0) {
    const { data: recordingRows, error: recordingError } = await recordingClient
      .from('week_speaking_attempts')
      .select('id,user_id,week_number,first_recording_path,second_recording_path,created_at')
      .in('user_id', roster.map((learner) => learner.user_id))
      .order('created_at', { ascending: false })
      .order('week_number', { ascending: true })
      .limit(500);
    if (recordingError) {
      console.error('teacher weekly recordings failed:', recordingError.message);
    } else {
      for (const row of recordingRows ?? []) {
        const list = recordingsByUser.get(row.user_id) ?? [];
        list.push(...weekSpeakingAttemptRecordings(row));
        recordingsByUser.set(row.user_id, list);
      }
    }
    const { data: takeRows, error: takeError } = await recordingClient
      .from('week_speaking_takes')
      .select('id,user_id,week_number,attempt_id,kind,sequence,recording_path,status,transcript,feedback,created_at')
      .in('user_id', roster.map((learner) => learner.user_id))
      .in('status', ['ready', 'checking', 'checked', 'abandoned'])
      .order('created_at', { ascending: false }).limit(1500);
    if (takeError) console.error('teacher weekly takes failed:', takeError.message);
    else for (const row of takeRows ?? []) {
      const link = weekSpeakingTakeRecording(row);
      if (link) {
        const list = recordingsByUser.get(row.user_id) ?? [];
        list.push(link);
        recordingsByUser.set(row.user_id, list);
      }
      if (row.status === 'checked' && (row.kind === 'first' || row.kind === 'retry')) {
        const takesList = weeklyTakesByUser.get(row.user_id) ?? [];
        if (takesList.length < 10) {
          takesList.push({
            id: String(row.id),
            week_number: Number(row.week_number),
            kind: String(row.kind),
            sequence: Number(row.sequence),
            transcript: row.transcript ? String(row.transcript) : null,
            feedback: (row.feedback as Record<string, unknown> | null) ?? null,
            created_at: String(row.created_at),
          });
          weeklyTakesByUser.set(row.user_id, takesList);
        }
      }
    }
    // Audio deleted after 12 months: say so, never "ask the learner to re-record".
    const deleted = await deletedWeekRecordings(recordingClient, recordingRows ?? [], takeRows ?? []);
    for (const list of recordingsByUser.values()) {
      for (const recording of list) if (deleted.has(recording.id)) Object.assign(recording, { deleted: true });
      list.sort((a, b) => a.weekNumber - b.weekNumber || a.takeNumber - b.takeNumber);
    }
  }

  const speakingSources = await loadRecentSpeakingSources(recordingClient, roster);

  // Review load per learner (requirement 3e): how many cards are due now, and
  // how many are waiting beyond today's allowance. The roster RPC is already
  // staff-gated; these counts are read through the service-role client when it
  // is available so the staff view does not depend on learner RLS.
  const reviewByUser = new Map<string, TeacherRosterLearner['review']>();
  if (roster.length > 0) {
    const reviewClient = createAdminSupabase() ?? supabase;
    const ids = roster.map((learner) => learner.user_id);
    // Same rolling-deploy tolerance as the learner queue: on 0080 there is no
    // first_reviewed_on, so "waiting" is counted from the due date alone.
    const hasReviewSchedule = await reviewSchemaSupports0070(reviewClient);
    const [dueErrors, dueWords, newErrors, newWords, today] = await Promise.all([
      reviewClient
        .from('error_review_cards')
        .select('user_id')
        .in('user_id', ids)
        .eq('suspended', false)
        .eq('mastered', false)
        .lte('due_at', new Date().toISOString()),
      reviewClient
        .from('vocab_cards')
        .select('user_id')
        .in('user_id', ids)
        .eq('suspended', false)
        .lte('due_at', new Date().toISOString()),
      hasReviewSchedule
        ? reviewClient.from('error_review_cards').select('user_id').in('user_id', ids).is('first_reviewed_on', null)
        : reviewClient.from('error_review_cards').select('user_id').in('user_id', ids),
      hasReviewSchedule
        ? reviewClient.from('vocab_cards').select('user_id').in('user_id', ids).is('first_reviewed_on', null)
        : reviewClient.from('vocab_cards').select('user_id').in('user_id', ids),
      reviewClient
        .from('error_review_cards')
        .select('user_id')
        .in('user_id', ids)
        .eq('last_reviewed_on', new Date().toISOString().slice(0, 10)),
    ]);
    const failed = [dueErrors, dueWords, newErrors, newWords, today].find((result) => result.error);
    if (failed?.error) {
      console.error('teacher review load failed:', failed.error.message);
    } else {
      for (const learner of roster) {
        const due =
          (dueErrors.data ?? []).filter((row) => row.user_id === learner.user_id).length +
          (dueWords.data ?? []).filter((row) => row.user_id === learner.user_id).length;
        // "Waiting" is every unfinished card, due or not: the backlog the daily
        // allowance is working through.
        const waiting =
          (newErrors.data ?? []).filter((row) => row.user_id === learner.user_id).length +
          (newWords.data ?? []).filter((row) => row.user_id === learner.user_id).length;
        reviewByUser.set(learner.user_id, {
          due,
          waiting,
          finished_today: (today.data ?? []).filter((row) => row.user_id === learner.user_id).length,
        });
      }
    }
  }

  const learners = roster.map((learner) => ({
    ...learner,
    recent_speaking: (learner.recent_speaking ?? []).map((item) => ({ ...item, ...speakingSources.get(item.id) })),
    pilot: pilotRes.error ? null : (pilotRes.data ?? []).some((row) => row.user_id === learner.user_id),
    deletion_generation: typeof generations[learner.user_id] === 'string' ? generations[learner.user_id] as string : null,
    mediation_attempts: attemptsByUser.get(learner.user_id) ?? [],
    weekly_recordings: recordingsByUser.get(learner.user_id) ?? [],
    weekly_takes: weeklyTakesByUser.get(learner.user_id) ?? [],
    review: reviewByUser.get(learner.user_id) ?? { due: 0, waiting: 0, finished_today: 0 },
    extra_practice: extraPractice[learner.user_id] ?? null,
  }));

  return { signedIn: true, authorized: true, learners };
}

/**
 * The week of each recent speaking submission and, for Part 3, its recordings.
 * `teacher_get_roster()` returns neither, so they are read beside it. If this
 * fails, the cards still show, without the week and the players.
 */
async function loadRecentSpeakingSources(
  client: NonNullable<Awaited<ReturnType<typeof createServerSupabase>>>,
  roster: TeacherRosterLearner[],
): Promise<Map<string, { week_number: number | null; part3: boolean; part3_place: string; recordings: Part3Recording[] }>> {
  const ids = roster.flatMap((learner) => (learner.recent_speaking ?? []).map((item) => item.id));
  if (ids.length === 0) return new Map();
  const { data: attempts, error } = await client
    .from('speaking_attempts').select('id,user_id,week_number,audio_path,feedback').in('id', ids);
  if (error) {
    console.error('teacher speaking weeks failed:', error.message);
    return new Map();
  }
  const owners = [...new Set((attempts ?? []).filter(isPart3Attempt).map((attempt) => attempt.user_id))];
  const { data: turns, error: turnError } = owners.length
    ? await readPart3TurnsWithSource((sourceColumn) => client
        .from('speaking_part3_turns')
        .select(`id,user_id,week_number,turn_index,recording_path,status,created_at${sourceColumn}`)
        .in('user_id', owners).eq('status', 'ready')
        .order('created_at', { ascending: false }).limit(1000))
    : { data: [], error: null };
  if (turnError) console.error('teacher Part 3 recordings failed:', turnError.message);
  const recordings = await teacherPart3Recordings(client, turns ?? []);
  return new Map((attempts ?? []).map((attempt) => [String(attempt.id), {
    week_number: typeof attempt.week_number === 'number' ? attempt.week_number : null,
    part3: isPart3Attempt(attempt),
    part3_place: part3AttemptPlaceLabel(attempt, turns ?? []),
    recordings: part3AttemptRecordings(attempt, turns ?? [], recordings),
  }]));
}

/* -------------------------------------------------------------------------- */
/* Teacher feedback                                                           */
/* -------------------------------------------------------------------------- */

/** One piece of a learner's work as it appears in the teacher's review queue. */
export type TeacherFeedbackQueueItem = {
  /** `teacher_feedback` target, the same vocabulary the write route accepts. */
  targetType: 'writing' | 'take' | 'attempt' | 'part3';
  id: string;
  learnerId: string;
  learnerName: string;
  /** 'writing' | 'speaking' — what the learner's badge groups by. */
  kind: 'writing' | 'speaking';
  weekNumber: number | null;
  title: string;
  /** The learner's own words, for the teacher to read before commenting. */
  preview: string;
  createdAt: string;
  /** The AI's stored corrections, already shaped like CorrectionItemSchema. */
  corrections: TeacherMistakeCandidate[];
  reviewState: 'not_reviewed' | 'reviewed';
  reviewedAt: string | null;
  /** The newest teacher comment on this work, if any. */
  feedback: { comment: string; teacherName: string; createdAt: string } | null;
  /** Part 3 only: the turn, or every turn of a checked discussion. */
  recordings?: Part3Recording[];
};

export type TeacherMistakeCandidate = {
  original: string;
  corrected: string;
  category: string;
  explanation: string | null;
};

function firstCorrections(raw: unknown, limit = 3): TeacherMistakeCandidate[] {
  if (!Array.isArray(raw)) return [];
  const out: TeacherMistakeCandidate[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const original = typeof record.original === 'string' ? record.original.trim() : '';
    const corrected =
      typeof record.corrected_sentence === 'string'
        ? record.corrected_sentence.trim()
        : typeof record.corrected === 'string'
          ? record.corrected.trim()
          : '';
    if (!original || !corrected) continue;
    out.push({
      original: original.slice(0, 300),
      corrected: corrected.slice(0, 400),
      category: typeof record.error_category === 'string' ? record.error_category : 'other',
      explanation: typeof record.explanation === 'string' && record.explanation.trim()
        ? record.explanation.trim().slice(0, 500)
        : null,
    });
    if (out.length >= limit) break;
  }
  return out;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * The teacher's review queue: every learner's writing and every speaking
 * recording, newest first, with the comment already left on it (if any).
 *
 * Staff-only in the database, so this is called only from the console page
 * after `loadTeacherRoster()` has established the role. It reads through the
 * service-role client when the console has one, because a teacher is not the
 * owner of any of this work; when the service key is absent the authenticated
 * client's staff policies apply instead.
 *
 * Returns `supported: false` when `teacher_feedback` does not exist yet, which
 * is the old-database half of the rolling deploy: the console then lists the
 * work but explains that comments cannot be saved until the migration lands.
 */
export async function loadTeacherFeedbackQueue(
  learners: TeacherRosterLearner[],
): Promise<{ supported: boolean; items: TeacherFeedbackQueueItem[]; loadError: string | null }> {
  if (learners.length === 0) return { supported: true, items: [], loadError: null };
  const client = createAdminSupabase() ?? (await createServerSupabase());
  if (!client) return { supported: true, items: [], loadError: null };

  const names = new Map(learners.map((learner) => [learner.user_id, learner.full_name || learner.email || 'Learner']));
  const ids = [...names.keys()];

  // The comment table may not exist yet. A missing table is not an error here.
  const feedbackRes = await client
    .from('teacher_feedback')
    .select('id,owner_id,writing_id,take_id,attempt_id,part3_turn_id,kind,week_number,comment,teacher_name,created_at')
    .in('owner_id', ids)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (feedbackRes.error) {
    const code = String(feedbackRes.error.code ?? '');
    if (code === '42P01' || code === 'PGRST205' || /could not find the table/i.test(feedbackRes.error.message)) {
      return { supported: false, items: [], loadError: null };
    }
    console.error('teacher feedback queue failed:', feedbackRes.error.message);
    return { supported: true, items: [], loadError: feedbackRes.error.message };
  }

  const latestByTarget = new Map<string, { comment: string; teacherName: string; createdAt: string }>();
  for (const row of feedbackRes.data ?? []) {
    const key = row.writing_id
      ? `writing:${row.writing_id}`
      : row.take_id
        ? `take:${row.take_id}`
        : row.attempt_id
          ? `attempt:${row.attempt_id}`
          : row.part3_turn_id
            ? `part3:${row.part3_turn_id}`
            : '';
    // Ordered newest first, so the first row seen for a target is the newest.
    if (key && !latestByTarget.has(key)) {
      latestByTarget.set(key, {
        comment: String(row.comment ?? ''),
        teacherName: String(row.teacher_name ?? 'your teacher'),
        createdAt: String(row.created_at),
      });
    }
  }

  const [writingRes, takeRes, attemptRes, part3Res] = await Promise.all([
    client
      .from('writing_submissions')
      .select('id,user_id,week_number,body,feedback,created_at,teacher_status,teacher_reviewed_at')
      .in('user_id', ids)
      .eq('status', 'evaluated')
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('week_speaking_takes')
      .select('id,user_id,week_number,kind,sequence,transcript,feedback,created_at')
      .in('user_id', ids)
      .in('status', ['ready', 'checking', 'checked'])
      .order('created_at', { ascending: false })
      .limit(200),
    client
      .from('speaking_attempts')
      .select('id,user_id,week_number,source,audio_path,transcript,feedback,created_at,teacher_status,teacher_reviewed_at')
      .in('user_id', ids)
      .order('created_at', { ascending: false })
      .limit(200),
    readPart3TurnsWithSource((sourceColumn) => client
      .from('speaking_part3_turns')
      .select(`id,user_id,week_number,turn_index,recording_path,transcript,reply,status,created_at${sourceColumn}`)
      .in('user_id', ids)
      .eq('status', 'ready')
      .order('created_at', { ascending: false })
      // More than the queue lists, so an older discussion still finds its turns.
      .limit(1000)),
  ]);

  for (const result of [writingRes, takeRes, attemptRes, part3Res]) {
    if (result.error) console.error('teacher feedback queue source failed:', result.error.message);
  }

  const part3Recordings = await teacherPart3Recordings(client, part3Res.data ?? []);

  const items: TeacherFeedbackQueueItem[] = [];
  const push = (item: Omit<TeacherFeedbackQueueItem, 'reviewState' | 'reviewedAt' | 'feedback' | 'learnerName'> & {
    reviewedAt?: string | null;
  }) => {
    const feedback = latestByTarget.get(`${item.targetType}:${item.id}`) ?? null;
    items.push({
      ...item,
      learnerName: names.get(item.learnerId) ?? 'Learner',
      reviewState: feedback || item.reviewedAt ? 'reviewed' : 'not_reviewed',
      reviewedAt: item.reviewedAt ?? feedback?.createdAt ?? null,
      feedback,
    });
  };

  for (const row of writingRes.data ?? []) {
    const record = row as Record<string, unknown>;
    const feedback = (record.feedback && typeof record.feedback === 'object' ? record.feedback : {}) as Record<string, unknown>;
    const reviewer = record.teacher_status === 'pending' ? null : textOrNull(record.teacher_reviewed_at);
    push({
      targetType: 'writing',
      id: String(record.id),
      learnerId: String(record.user_id),
      kind: 'writing',
      weekNumber: typeof record.week_number === 'number' ? record.week_number : null,
      title: typeof record.week_number === 'number' ? `Week ${record.week_number} writing` : 'Practice writing',
      preview: typeof record.body === 'string' ? record.body.slice(0, 600) : '',
      createdAt: String(record.created_at),
      corrections: firstCorrections(feedback.corrections),
      reviewedAt: reviewer,
    });
  }

  for (const row of takeRes.data ?? []) {
    const record = row as Record<string, unknown>;
    const feedback = (record.feedback && typeof record.feedback === 'object' ? record.feedback : {}) as Record<string, unknown>;
    const reviewedAt = textOrNull(feedback.teacherReviewedAt);
    push({
      targetType: 'take',
      id: String(record.id),
      learnerId: String(record.user_id),
      kind: 'speaking',
      weekNumber: typeof record.week_number === 'number' ? record.week_number : null,
      title: `Week ${record.week_number} speaking · ${String(record.kind ?? 'take')} ${Number(record.sequence) || 1}`,
      preview: typeof record.transcript === 'string' ? record.transcript.slice(0, 600) : '',
      createdAt: String(record.created_at),
      // A take's AI feedback has an improved response, not per-sentence
      // corrections, so there is nothing to tick as a Review card from it.
      corrections: [],
      reviewedAt,
    });
  }

  for (const row of attemptRes.data ?? []) {
    const record = row as Record<string, unknown>;
    const feedback = (record.feedback && typeof record.feedback === 'object' ? record.feedback : {}) as Record<string, unknown>;
    const source = textOrNull(record.source);
    push({
      targetType: 'attempt',
      id: String(record.id),
      learnerId: String(record.user_id),
      kind: 'speaking',
      weekNumber: typeof record.week_number === 'number' ? record.week_number : null,
      title:
        typeof record.week_number === 'number'
          ? isPart3Attempt(record) ? `Week ${record.week_number} · Part 3 discussion${part3AttemptPlaceLabel(record, part3Res.data ?? [])}` : `Week ${record.week_number} speaking`
          : source === 'labs'
            ? 'Practice speaking'
            : 'Speaking',
      preview: typeof record.transcript === 'string' ? record.transcript.slice(0, 600) : '',
      createdAt: String(record.created_at),
      corrections: firstCorrections(feedback.corrections),
      reviewedAt: record.teacher_status === 'pending' ? null : textOrNull(record.teacher_reviewed_at),
      recordings: part3AttemptRecordings(record, part3Res.data ?? [], part3Recordings),
    });
  }

  for (const row of (part3Res.data ?? []).slice(0, 200)) {
    const record = row as unknown as Record<string, unknown>;
    const recording = part3Recordings.get(String(record.id));
    push({
      targetType: 'part3',
      id: String(record.id),
      learnerId: String(record.user_id),
      kind: 'speaking',
      weekNumber: typeof record.week_number === 'number' ? record.week_number : null,
      title: `Week ${record.week_number} · Part 3 turn ${Number(record.turn_index) || 1}${part3PlaceLabel(record)}`,
      preview: typeof record.transcript === 'string' ? record.transcript.slice(0, 600) : '',
      createdAt: String(record.created_at),
      corrections: [],
      reviewedAt: null,
      recordings: recording ? [recording] : [],
    });
  }

  items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return { supported: true, items: items.slice(0, 300), loadError: null };
}
