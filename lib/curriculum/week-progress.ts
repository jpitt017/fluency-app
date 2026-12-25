import 'server-only';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import vocabularyBank from '../../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json';
import { effectiveVocabularyMark, finalTypedVocabularyAttempts } from './vocabulary-marking.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { practicePlan } from './week-practice-plan';
import { effectiveGrammarMark } from './week-grammar-saved-mark';
import { answeredWithoutMark } from './open-answer.mjs';
import { isTwoTryGrammarItem } from './grammar-marking.mjs';
import { currentInputRows, isFinalInputAttempt } from './input-attempts.mjs';
import { makeWeekProgress } from './week-progress-shape.mjs';
import { weeklyWritingState } from './week-done.mjs';
import { weeklyWritingMinimum } from './week-models';
import { loadWritings } from './work-storage';
import { readPart3Conversation } from './part3-conversation';
import { weekSpeakingAttemptRecordings, weekSpeakingTakeRecording } from '@/lib/b1b2/week-speaking-recordings.mjs';

export type WeekTaskKey = 'grammar' | 'vocabulary' | 'reading' | 'listening' | 'speaking' | 'writing';
export type WeekTaskProgress = { done: boolean; itemsAnswered: number; total: number; minutes: number; mistakesLeft?: number; wordsLeft?: number };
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
      speakingLabResult,
      writingMarkerResult,
    ] = await Promise.all([
      client.from('week_grammar_attempts')
        .select('item_id,answer,correct,created_at')
        .eq('user_id', userId)
        .eq('week_number', week)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
      client.from('week_vocabulary_attempts')
        .select('item_id,answer,correct,created_at')
        .eq('user_id', userId)
        .eq('week_number', week)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
      client.from('week_input_submissions').select('skill').eq('user_id', userId).eq('week_number', week),
      client.from('week_input_answers').select('skill,item_id,correct,created_at,updated_at').eq('user_id', userId).eq('week_number', week),
      client.from('week_speaking_takes').select('id,user_id,week_number,attempt_id,kind,status,sequence,recording_path,transcript').eq('user_id', userId).eq('week_number', week),
      client.from('week_speaking_attempts').select('id,user_id,week_number,first_recording_path,first_transcript,second_recording_path,second_transcript').eq('user_id', userId).eq('week_number', week),
      client.from('speaking_attempts').select('feedback,status,transcript').eq('user_id', userId).eq('week_number', week),
      client.from('week_output_submissions').select('skill').eq('user_id', userId).eq('week_number', week).eq('skill', 'writing'),
    ]);

    // A marker on its own is not completion. Read saved writing and the
    // owner-scoped Part 3 conversation (including its evaluation) separately.
    const [writingRows, conversation] = await Promise.all([
      loadWritings(client, userId, { weekNumber: week, limit: 50 }),
      readPart3Conversation(client, userId, week, { withAudioState: false }),
    ]);
    const writing = weeklyWritingState(writingRows, week, {
      minWords: weeklyWritingMinimum(week), marked: (writingMarkerResult.data ?? []).length > 0,
    });

    const content = details as unknown as {
      reading: { weeks: { week: number; questions: { id: string; options: string[]; answerKey?: string }[] }[] };
      listening: { weeks: { week: number; questions: { id: string; options: string[]; answerKey?: string }[] }[] };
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
    const typedGrammarIds = new Set(grammarQuestions.filter(isTwoTryGrammarItem).map((item) => item.id));
    const grammarIds = [...grammarAttempts]
      .filter(([id, rows]) => {
        if (!typedGrammarIds.has(id)) return true;
        const latest = rows[rows.length - 1];
        return effectiveGrammarMark(week, id, latest.answer, latest.correct) || rows.length >= 2;
      })
      .map(([id]) => id);
    // Done without a mark: answered, and never a mistake to fix.
    const grammarUnmarked = answeredWithoutMark(grammarRows);
    for (const id of grammarUnmarked) if (grammarCountedIds.has(id)) grammarIds.push(id);
    let grammarUnfixedMistakes = 0;
    for (const [id, rows] of grammarAttempts) {
      const latest = rows[rows.length - 1];
      const correct = effectiveGrammarMark(week, id, latest.answer, latest.correct);
      if (correct || (typedGrammarIds.has(id) && rows.length < 2)) continue;
      if (grammarUnmarked.has(`fix:${id}`)) continue;
      const fix = grammarFixes.get(id);
      if (!fix || Date.parse(fix.created_at) < Date.parse(latest.created_at)) {
        grammarUnfixedMistakes += 1;
      }
    }

    // Choices are final on one check; typed vocabulary recall and typed
    // grammar need a correct first check or a second check before counting.
    // Keep dashboard totals aligned with practice and its completion gates.
    const vocabularyCountedIds = new Set(vocabularyQuestions.map((item) => item.id));
    const typedVocabulary = new Set(
      vocabularyQuestions.filter((item) => item.typedRecall).map((item) => item.id),
    );
    const vocabularyRows = (vocabularyResult.data ?? []) as {
      item_id?: unknown;
      answer?: unknown;
      correct?: unknown;
      created_at?: string;
    }[];
    const vocabularyWeek = vocabularyBank.weeks.find((entry) => entry.week === week);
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
      rows.push({
        correct: vocabularyWeek
          ? effectiveVocabularyMark(vocabularyWeek, row.item_id, row.answer, row.correct)
          : row.correct,
        created_at: row.created_at ?? '',
      });
      vocabularyAttempts.set(row.item_id, rows);
    }
    for (const [id, rows] of vocabularyAttempts) {
      if (typedVocabulary.has(id)) vocabularyAttempts.set(id, finalTypedVocabularyAttempts(rows));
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
    type InputRow = { skill?: unknown; item_id?: unknown; correct?: unknown; created_at?: string; updated_at?: string };
    const savedInputRows = (inputAnswerResult.data ?? []) as InputRow[];
    // Rows use each question's answer key: an answer to an older version of a
    // rewritten question does not count for the new one.
    const inputAnswers = (['reading', 'listening'] as const).flatMap((skill) => currentInputRows(
      (skill === 'reading' ? readingDetails : listeningDetails)?.questions ?? [],
      savedInputRows.filter((row) => row.skill === skill),
    ) as InputRow[]).filter((row) => {
      if (row.skill !== 'reading' && row.skill !== 'listening') return false;
      if (typeof row.item_id !== 'string') return false;
      const typed = typedBySkill[row.skill].has(row.item_id);
      return isFinalInputAttempt(row, typed);
    }).map((row) => ({ skill: row.skill as string, item_id: row.item_id as string }));

    // Part 2 is a checked weekly long turn, not a Part 1/4, structure practice,
    // uploading/unchecked take or Part 3 recording. Future/non-dedicated weeks
    // can instead have an explicitly identified, evaluated long-turn attempt.
    const part2FromTakes = (speakingTakeResult.data ?? []).some((take) => (
      ['first', 'retry'].includes(take.kind) && take.status === 'checked'
      && Boolean(take.transcript) && Boolean(weekSpeakingTakeRecording(take))
    ));
    const part2FromLegacy = (speakingAttemptResult.data ?? []).some((attempt) => (
      weekSpeakingAttemptRecordings(attempt).some((recording: { takeNumber: number }) => (
        recording.takeNumber === 1 ? Boolean(attempt.first_transcript) : Boolean(attempt.second_transcript)
      ))
    ));
    const part2FromLabs = (speakingLabResult.data ?? []).some((attempt) => (
      attempt.status === 'evaluated' && Boolean(attempt.transcript)
      && attempt.feedback?.partType === 'long_turn'
    ));

    return makeWeekProgress({
      grammarItemIds: grammarIds,
      vocabularyItemIds: vocabularyIds,
      grammarQuestionIds: grammarQuestions.map((item) => item.id),
      vocabularyQuestionIds: vocabularyQuestions.map((item) => item.id),
      inputSubmissions: inputCompletionResult.data ?? [],
      inputAnswers,
      speakingPart2: part2FromTakes || part2FromLegacy || part2FromLabs,
      speakingPart3Finished: conversation.finished,
      writingDone: writing.done,
      writingWordsLeft: writing.wordsLeft,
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
