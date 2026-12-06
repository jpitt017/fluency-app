import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import { createServerSupabase } from '@/utils/supabase/server';
import { practicePlan } from './week-practice-plan';
import { effectiveGrammarMark } from './week-grammar-saved-mark';
import { isGrammarGapFill } from './grammar-marking.mjs';
import { isFinalInputAttempt } from './input-attempts.mjs';
import { makeWeekProgress } from './week-progress-shape.mjs';
import { weekNumberOfRow } from './week-done.mjs';
import { loadWritings, loadRecordings } from './work-storage';

export type WeekTaskKey = 'grammar' | 'vocabulary' | 'reading' | 'listening' | 'speaking' | 'writing';
export type WeekTaskProgress = { done: boolean; itemsAnswered: number; minutes: number };
export type WeekProgress = Record<WeekTaskKey, WeekTaskProgress>;

const EMPTY_PROGRESS: WeekProgress = makeWeekProgress({}) as WeekProgress;

/**
 * Read this learner's six-task progress using their authenticated Supabase
 * client (and therefore the tables' own-row RLS policies). This is the shared
 * source of truth for the /week overview and learner dashboard.
 */
export async function loadWeekProgress(userId: string | null, week: number): Promise<WeekProgress> {
  if (!userId || !Number.isInteger(week) || week < 1 || week > 32) return EMPTY_PROGRESS;
  try {
    const client = await createServerSupabase();
    if (!client) return EMPTY_PROGRESS;
    const { data: auth } = await client.auth.getUser();
    if (auth?.user?.id !== userId) return EMPTY_PROGRESS;

    const [
      grammarResult,
      vocabularyResult,
      inputCompletionResult,
      inputAnswerResult,
      speakingTakeResult,
      speakingAttemptResult,
    ] = await Promise.all([
      client.from('week_grammar_attempts')
        .select('item_id,answer,correct,created_at')
        .eq('user_id', userId)
        .eq('week_number', week)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
      client.from('week_vocabulary_attempts')
        .select('item_id,correct,created_at')
        .eq('user_id', userId)
        .eq('week_number', week)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
      client.from('week_input_submissions').select('skill').eq('user_id', userId).eq('week_number', week),
      client.from('week_input_answers').select('skill,item_id,correct,created_at,updated_at').eq('user_id', userId).eq('week_number', week),
      client.from('week_speaking_takes').select('kind,status').eq('user_id', userId).eq('week_number', week),
      client.from('week_speaking_attempts').select('first_recording_path,second_recording_path').eq('user_id', userId).eq('week_number', week),
    ]);

    // Saved work is read through the shared storage layer (0090 columns, with a
    // tolerated fallback on the old schema). A completion marker on its own is
    // not counted: the writing task is done only when a submitted row for this
    // week exists, and speaking only when a kept recording for it exists.
    const [writingRows, recordings] = await Promise.all([
      loadWritings(client, userId, { weekNumber: week, limit: 50 }),
      loadRecordings(client, userId, { weekNumber: week, limit: 50 }),
    ]);
    const writingForWeek = writingRows.filter((row) => weekNumberOfRow(row) === week).length;

    const content = details as unknown as {
      reading: { weeks: { week: number; questions: { id: string; options: string[] }[] }[] };
      listening: { weeks: { week: number; questions: { id: string; options: string[] }[] }[] };
    };
    const readingDetails = content.reading.weeks.find((entry) => entry.week === week);
    const listeningDetails = content.listening.weeks.find((entry) => entry.week === week);
    const grammarQuestions = practicePlan('grammar', week)?.items.filter((item) => item.counted) ?? [];
    const vocabularyQuestions = practicePlan('vocabulary', week)?.items.filter((item) => item.counted) ?? [];
    const grammarTotal = grammarQuestions.length;
    const vocabularyTotal = vocabularyQuestions.length;

    const grammarCountedIds = new Set(grammarQuestions.map((item) => item.id));
    const grammarRows = (grammarResult.data ?? []) as {
      item_id?: unknown;
      answer?: unknown;
      correct?: unknown;
      created_at?: string;
    }[];
    const grammarAttempts = new Map<string, { answer: unknown; correct: boolean; created_at: string }[]>();
    const grammarFixes = new Map<string, { created_at: string }>();
    for (const row of grammarRows) {
      if (typeof row.item_id !== 'string' || typeof row.correct !== 'boolean') continue;
      if (row.item_id.startsWith('fix:')) {
        const targetId = row.item_id.slice(4);
        if (grammarCountedIds.has(targetId)) {
          grammarFixes.set(targetId, { created_at: row.created_at ?? '' });
        }
        continue;
      }
      if (!grammarCountedIds.has(row.item_id)) continue;
      const list = grammarAttempts.get(row.item_id) ?? [];
      list.push({ answer: row.answer, correct: row.correct, created_at: row.created_at ?? '' });
      grammarAttempts.set(row.item_id, list);
    }
    const grammarGapFillIds = new Set(grammarQuestions.filter(isGrammarGapFill).map((item) => item.id));
    const grammarIds = [...grammarAttempts]
      .filter(([id, rows]) => {
        if (!grammarGapFillIds.has(id)) return true;
        const latest = rows[rows.length - 1];
        return effectiveGrammarMark(week, id, latest.answer, latest.correct) || rows.length >= 2;
      })
      .map(([id]) => id);
    let grammarUnfixedMistakes = 0;
    for (const [id, rows] of grammarAttempts) {
      const latest = rows[rows.length - 1];
      const correct = effectiveGrammarMark(week, id, latest.answer, latest.correct);
      if (correct || (grammarGapFillIds.has(id) && rows.length < 2)) continue;
      const fix = grammarFixes.get(id);
      if (!fix || Date.parse(fix.created_at) < Date.parse(latest.created_at)) {
        grammarUnfixedMistakes += 1;
      }
    }

    // Choices are final on one check; typed vocabulary recall and grammar
    // gap fills need a correct first check or a second check before counting.
    // Keep dashboard totals aligned with practice and its completion gates.
    const vocabularyCountedIds = new Set(vocabularyQuestions.map((item) => item.id));
    const typedVocabulary = new Set(
      vocabularyQuestions.filter((item) => item.typedRecall).map((item) => item.id),
    );
    const vocabularyRows = (vocabularyResult.data ?? []) as {
      item_id?: unknown;
      correct?: unknown;
      created_at?: string;
    }[];
    const vocabularyAttempts = new Map<string, { correct: boolean; created_at: string }[]>();
    const vocabularyFixes = new Map<string, { created_at: string }>();
    for (const row of vocabularyRows) {
      if (typeof row.item_id !== 'string' || typeof row.correct !== 'boolean') continue;
      if (row.item_id.startsWith('help:')) continue;
      if (row.item_id.startsWith('fix:')) {
        const targetId = row.item_id.slice(4);
        if (vocabularyCountedIds.has(targetId)) {
          vocabularyFixes.set(targetId, { created_at: row.created_at ?? '' });
        }
        continue;
      }
      if (!vocabularyCountedIds.has(row.item_id)) continue;
      const rows = vocabularyAttempts.get(row.item_id) ?? [];
      rows.push({ correct: row.correct, created_at: row.created_at ?? '' });
      vocabularyAttempts.set(row.item_id, rows);
    }
    const vocabularyIds = [...vocabularyAttempts]
      .filter(([id, rows]) => !typedVocabulary.has(id) || rows.some((row) => row.correct) || rows.length >= 2)
      .map(([id]) => id);
    let vocabularyUnfixedMistakes = 0;
    for (const id of vocabularyIds) {
      const rows = vocabularyAttempts.get(id) ?? [];
      const latest = rows[rows.length - 1];
      if (!latest || latest.correct) continue;
      const fix = vocabularyFixes.get(id);
      if (!fix || Date.parse(fix.created_at) < Date.parse(latest.created_at)) {
        vocabularyUnfixedMistakes += 1;
      }
    }

    const typedInputIds = (skill: 'reading' | 'listening') => new Set(
      (skill === 'reading' ? readingDetails : listeningDetails)?.questions
        .filter((question) => question.options.length === 0)
        .map((question) => question.id) ?? [],
    );
    const typedBySkill = { reading: typedInputIds('reading'), listening: typedInputIds('listening') };
    const inputAnswers = ((inputAnswerResult.data ?? []) as {
      skill?: unknown;
      item_id?: unknown;
      correct?: unknown;
      created_at?: string;
      updated_at?: string;
    }[]).filter((row) => {
      if (row.skill !== 'reading' && row.skill !== 'listening') return false;
      if (typeof row.item_id !== 'string') return false;
      const typed = typedBySkill[row.skill].has(row.item_id);
      return isFinalInputAttempt(row, typed);
    }).map((row) => ({ skill: row.skill as string, item_id: row.item_id as string }));

    const speakingTakes = (speakingTakeResult.data ?? []) as { kind: string; status: string }[];
    const legacySpeaking = (speakingAttemptResult.data ?? []) as { first_recording_path: string | null; second_recording_path: string | null }[];
    const keptRecordings = speakingTakes.filter((take) => ['first', 'retry'].includes(take.kind) && take.status === 'ready').length
      + legacySpeaking.reduce((count, row) => count + Number(Boolean(row.first_recording_path)) + Number(Boolean(row.second_recording_path)), 0);
    // Includes Labs attempts saved against this week, which never appear in the
    // weekly take tables.
    const recordingsForWeek = recordings.filter((item) => item.weekNumber === week).length;

    return makeWeekProgress({
      grammarItemIds: grammarIds,
      vocabularyItemIds: vocabularyIds,
      grammarQuestionIds: grammarQuestions.map((item) => item.id),
      vocabularyQuestionIds: vocabularyQuestions.map((item) => item.id),
      inputSubmissions: inputCompletionResult.data ?? [],
      inputAnswers,
      speakingRecordings: Math.max(keptRecordings, recordingsForWeek),
      writingSubmissions: writingForWeek,
      readingQuestionIds: readingDetails?.questions.map((question) => question.id) ?? [],
      listeningQuestionIds: listeningDetails?.questions.map((question) => question.id) ?? [],
      readingTotal: readingDetails?.questions.length ?? 0,
      listeningTotal: listeningDetails?.questions.length ?? 0,
      grammarTotal,
      vocabularyTotal,
      grammarUnfixedMistakes,
      vocabularyUnfixedMistakes,
    }) as WeekProgress;
  } catch (error) {
    console.error('[week-progress] Could not load weekly progress:', error);
    return EMPTY_PROGRESS;
  }
}
