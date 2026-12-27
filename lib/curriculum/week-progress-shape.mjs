import { WEEK_TASKS } from './week-tasks.mjs';

/**
 * Pure mapping for the six weekly tasks. `minutes` is an estimate prorated
 * from the syllabus task time and saved answer count, not a timer reading.
 */
export const WEEK_PROGRESS_TASKS = WEEK_TASKS.map(({ key, minutes }) => ({ key, minutes }));

/** @param {{
 * grammarItemIds?: string[], vocabularyItemIds?: string[],
 * grammarQuestionIds?: string[], vocabularyQuestionIds?: string[],
 * inputSubmissions?: {skill: string}[], inputAnswers?: {skill: string, item_id: string}[],
 * speakingPart2?: boolean, speakingPart3Finished?: boolean, writingDone?: boolean, writingWordsLeft?: number,
 * readingQuestionIds?: string[], listeningQuestionIds?: string[], readingTotal?: number, listeningTotal?: number,
 * grammarTotal?: number, vocabularyTotal?: number,
 * grammarUnfixedMistakes?: number, vocabularyUnfixedMistakes?: number,
 * }} input
 */
export function makeWeekProgress(input = {}) {
  const {
    grammarItemIds = [],
    vocabularyItemIds = [],
    grammarQuestionIds = [],
    vocabularyQuestionIds = [],
    inputSubmissions = [],
    inputAnswers = [],
    speakingPart2 = false,
    speakingPart3Finished = false,
    writingDone = false,
    writingWordsLeft = 0,
    readingQuestionIds = [],
    listeningQuestionIds = [],
    readingTotal = 0,
    listeningTotal = 0,
    grammarTotal = 0,
    vocabularyTotal = 0,
    grammarUnfixedMistakes = 0,
    vocabularyUnfixedMistakes = 0,
  } = input;
  const uniqueCount = (values) => new Set(values.filter((value) => typeof value === 'string' && value.length)).size;
  const plannedCount = (values, ids) => {
    const allowed = new Set(ids);
    return uniqueCount(values.filter((value) => allowed.has(value)));
  };
  const has = (rows, skill) => rows.some((row) => row.skill === skill);
  const inputCount = (skill) => {
    const allowed = new Set(skill === 'reading' ? readingQuestionIds : listeningQuestionIds);
    return uniqueCount(inputAnswers.filter((row) => row.skill === skill && allowed.has(row.item_id)).map((row) => row.item_id));
  };
  // Grammar/vocabulary Finish writes a score snapshot, and may be partial.
  // Task completion requires every counted item answered AND every mistake
  // taken through "Fix your mistakes" (so unfixed mistakes === 0).
  const grammarAnswered = plannedCount(grammarItemIds, grammarQuestionIds);
  const vocabularyAnswered = plannedCount(vocabularyItemIds, vocabularyQuestionIds);
  const raw = {
    grammar: {
      done: grammarTotal > 0 && grammarAnswered >= grammarTotal && grammarUnfixedMistakes === 0,
      itemsAnswered: grammarAnswered,
      total: grammarTotal,
      mistakesLeft: grammarAnswered >= grammarTotal ? grammarUnfixedMistakes : 0,
    },
    vocabulary: {
      done: vocabularyTotal > 0 && vocabularyAnswered >= vocabularyTotal && vocabularyUnfixedMistakes === 0,
      itemsAnswered: vocabularyAnswered,
      total: vocabularyTotal,
      mistakesLeft: vocabularyAnswered >= vocabularyTotal ? vocabularyUnfixedMistakes : 0,
    },
    reading: { done: has(inputSubmissions, 'reading'), itemsAnswered: inputCount('reading'), total: readingTotal },
    listening: { done: has(inputSubmissions, 'listening'), itemsAnswered: inputCount('listening'), total: listeningTotal },
    // The saved Part 2 long turn and a finished Part 3 discussion are both
    // required. A marker, an optional part, or an unfinished turn is not a ✓.
    speaking: {
      done: speakingPart2 && speakingPart3Finished,
      itemsAnswered: Number(speakingPart2) + Number(speakingPart3Finished),
      total: 2,
    },
    // A saved text that is too short is started, not done.
    writing: { done: writingDone, itemsAnswered: writingDone ? 1 : 0, total: 1, wordsLeft: writingDone ? 0 : writingWordsLeft },
  };

  // When every input answer is saved, treat it as complete even if the separate
  // completion upsert was interrupted. The server loader also retries that
  // marker in the answer-save route so week unlocking and progress stay aligned.
  for (const skill of ['reading', 'listening']) {
    const task = raw[skill];
    if (task.total > 0 && task.itemsAnswered >= task.total) task.done = true;
  }

  return Object.fromEntries(WEEK_PROGRESS_TASKS.map(({ key, minutes }) => {
    const task = raw[key];
    const itemsAnswered = Math.min(task.itemsAnswered, task.total || task.itemsAnswered);
    const estimatedMinutes = task.total > 0 && itemsAnswered > 0
      ? Math.min(minutes, Math.ceil(minutes * itemsAnswered / task.total))
      : task.done ? minutes : 0;
    return [key, {
      done: task.done, itemsAnswered, total: task.total, minutes: estimatedMinutes,
      // What is still to do when every question has an answer.
      ...(task.mistakesLeft ? { mistakesLeft: task.mistakesLeft } : {}),
      ...(task.wordsLeft ? { wordsLeft: task.wordsLeft } : {}),
    }];
  }));
}
