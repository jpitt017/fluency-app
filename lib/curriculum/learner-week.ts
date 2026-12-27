import 'server-only';
import { weekDetails as details } from './content/week-details.mjs';
import { listeningSupport } from './content/listening-support.mjs';
import { readingSupport as readingSupportContent } from './content/reading-support.mjs';
import vocabularyMeanings from './vocabulary-meanings.json';
import { playedAudioUrl } from './cleaned-audio.mjs';
import { projectSupport } from './listening-support.mjs';
import { projectReadingSupport } from './reading-support.mjs';
import type {
  UsefulLanguageEntry,
  WritingFeaturedExamples,
  WritingPlanParagraph,
} from './week-writing-support.mjs';
import { createServerSupabase } from '@/utils/supabase/server';
import { projectInputQuestions } from './input-marking.mjs';
import { currentInputRows, isFinalInputAttempt } from './input-attempts.mjs';
import type { SpeakingParts, WritingCallForArticles, WritingInputEmail } from './details';
import {
  getCachedWeekAudio,
  NO_WEEK_AUDIO,
  projectWeekAudio,
  WEEK_AUDIO_TIMEOUT_MS,
  type WeekAudio,
} from './syllabus-cache';

export type LearnerQuestion = { id: string; question: string; options: string[] };
type Input = { title: string; text?: string; audioUrl?: string; questions: LearnerQuestion[] };
/**
 * The learner-facing shape of one week's listening support.
 *
 * Declared here rather than inferred: the projection lives in an untyped .mjs
 * module (so the unit tests can import it without a build step), and inferring
 * across that boundary silently gives every field `any`.
 */
export type LearnerTranscriptSegment = { text: string; gloss?: string; card?: string };
export type InputPreparation = {
  before: string;
  after: string;
  wordsToKnow: { word: string; term: string; meaning: string; es: string }[];
};
export type LearnerListeningSupport = InputPreparation & {
  noticing: string;
  intro: { title: string; context: string; predict: string; ideas: string[]; pictureUrl: string | null };
  keyWords: { word: string; meaning: string; es: string; example: string; note: string | null }[];
  /** The transcript's 7 tap-to-see glosses; null until the transcript unlocks. */
  glosses: { tap: string; meaning: string; es: string }[] | null;
  cardWords: { word: string; meaning: string }[];
  /** Null until this learner has answered every listening question. */
  transcript: LearnerTranscriptSegment[] | null;
  /**
   * Null until the transcript is unlocked. The gloss check is part of "Go
   * further", which is practice on the transcript, so sending its questions
   * early would put the exercise in front of a learner who has not read a word
   * of the text it is about.
   */
  glossCheck: { id: string; stem: string; options: string[] }[] | null;
};
/**
 * The listening support for one week.
 *
 * `transcript` is null until this learner has answered every listening
 * question, and the check is made here, on the server, from the saved answers.
 * The page therefore cannot render the script before then even by accident: it
 * never receives it.
 */
export type LearnerListening = {
  support: LearnerListeningSupport | null;
  /** How many listening questions have a saved answer, and how many exist. */
  answered: number;
  total: number;
  transcriptUnlocked: boolean;
};
export type LearnerReadingSupport = InputPreparation & {
  noticeForTask: string;
  context: string;
  keyWords: { word: string; meaning: string; es: string; example: string; note: string | null }[];
  glosses: { tap: string; meaning: string; es: string }[];
  cardWords: { word: string; meaning?: string }[];
  text: { text: string; gloss?: string; card?: string; known?: boolean }[];
  glossCheck: { id: string; stem: string; options: string[] }[] | null;
};
export type LearnerReading = {
  support: LearnerReadingSupport | null;
  answered: number;
  total: number;
  questionsAnswered: boolean;
};
export type LearnerWeek = {
  canDo: string;
  title: string;
  speakingPrompt: string;
  speakingLength: string | null;
  cueCard: string;
  speakingParts: SpeakingParts | null;
  shadowingChunks: { text: string; note: string; audioUrl: string | null }[];
  writingPrompt: string;
  writingPlanFrame: WritingPlanParagraph[];
  writingRequiredPoints: string[];
  writingUsefulLanguage: UsefulLanguageEntry[];
  writingFeaturedWords: string[];
  writingStretchWords: string[];
  writingFeaturedExamples: WritingFeaturedExamples;
  writingLinkers: string[];
  writingGrammar: string;
  writingWords: [number, number];
  writingInputEmail: WritingInputEmail | null;
  writingCallForArticles: WritingCallForArticles | null;
  writingSafetyNote: string | null;
  /** Shown before Draft 2. Empty when the week has only a note for teachers. */
  writingRevisionQuestions: string[];
  reading: Input;
  listening: Input;
  readingSupport: LearnerReading;
  listeningSupport: LearnerListening;
};

/** Clip addresses only; all text comes from the repo. No clips when the read fails. */
async function loadWeekAudio(number: number): Promise<WeekAudio> {
  try {
    const cached = await getCachedWeekAudio(number);
    if (cached) return cached;
    // Local environments without a service-role key still use the learner's
    // safe view, deliberately uncached rather than caching a request-scoped
    // response across learners.
    const client = await createServerSupabase();
    if (!client) return NO_WEEK_AUDIO;
    const { data, error } = await client.from('syllabus_week_details_safe')
      .select('payload').eq('week_number', number)
      .abortSignal(AbortSignal.timeout(WEEK_AUDIO_TIMEOUT_MS)).maybeSingle();
    return error ? NO_WEEK_AUDIO : projectWeekAudio(data?.payload);
  } catch {
    return NO_WEEK_AUDIO;
  }
}

/** Explicit allowlist: never serialize answer keys, models or listening transcripts. */
export async function loadLearnerWeek(number: number): Promise<LearnerWeek | null> {
  const week = details.weeks.find((entry) => entry.number === number);
  const reading = details.reading.weeks.find((entry) => entry.week === number);
  const listening = details.listening.weeks.find((entry) => entry.week === number);
  // A week in preparation can have its grammar before its speaking and writing.
  if (!week?.speaking || !week.writing || !reading || !listening) return null;
  const audio = await loadWeekAudio(number);
  const questionsFor = (fallback: typeof reading.questions): LearnerQuestion[] => {
    // Week 1–4 comprehension items are bundled with the server marking keys.
    // A legacy syllabus_input_items row may contain older choices; using it here
    // would show options the mark route cannot score. Keep one source of truth
    // for the displayed options and the server-side answer key.
    return projectInputQuestions(fallback) as LearnerQuestion[];
  };
  const readingQuestions = questionsFor(reading.questions);
  const listeningQuestions = questionsFor(listening.questions);
  const readingSupport = await loadReadingSupport(number, readingQuestions, reading.text);
  const listeningSupport = await loadListeningSupport(number, listeningQuestions, listening.script);

  const rawWeekWriting = week.writing as typeof week.writing & {
    inputEmail?: WritingInputEmail;
    callForArticles?: WritingCallForArticles;
    safetyNote?: string;
    reviseAndRetryFocus?: string | string[];
  };
  const rawWeekSpeaking = week.speaking as typeof week.speaking & {
    parts?: SpeakingParts;
  };
  return {
    title: week.title, canDo: week.canDo,
    shadowingChunks: week.speaking.shadowingChunks.map((chunk) => ({ text: chunk.chunk, note: chunk.listenFor, audioUrl: playedAudioUrl(audio.sentenceAudio[chunk.chunk] ?? null) })),
    speakingPrompt: week.speaking.prompt, speakingLength: week.speaking.flow.record.match(/\b\d+[–-]\d+\s*s\b/)?.[0].replace(/\s*s$/, ' seconds') ?? null, cueCard: week.speaking.cueCard,
    speakingParts: rawWeekSpeaking.parts ?? null,
    writingPrompt: week.writing.prompt,
    writingPlanFrame: Array.isArray(week.writing.planFrame)
      ? ([...week.writing.planFrame] as WritingPlanParagraph[])
      : [],
    writingRequiredPoints: Array.isArray(week.writing.requiredPoints) ? [...week.writing.requiredPoints] : [],
    writingUsefulLanguage: Array.isArray(week.writing.usefulLanguage)
      ? ([...week.writing.usefulLanguage] as UsefulLanguageEntry[])
      : [],
    writingFeaturedWords: Array.isArray(week.writing.featuredWords) ? [...week.writing.featuredWords] : [],
    writingStretchWords: Array.isArray((week.writing as { stretchWords?: unknown }).stretchWords)
      ? ((week.writing as { stretchWords: unknown[] }).stretchWords.filter((word): word is string => typeof word === 'string'))
      : [],
    writingFeaturedExamples: week.writing.featuredExamples && typeof week.writing.featuredExamples === 'object'
      ? ({ ...week.writing.featuredExamples } as unknown as WritingFeaturedExamples)
      : {},
    writingLinkers: Array.isArray(week.writing.linkers) ? [...week.writing.linkers] : [],
    writingGrammar: typeof week.writing.grammar === 'string' ? week.writing.grammar : '',
    writingWords:
      Array.isArray(week.writing.words) && week.writing.words.length >= 2
        ? [Number(week.writing.words[0]) || 120, Number(week.writing.words[1]) || 150]
        : [120, 150],
    writingInputEmail: rawWeekWriting.inputEmail ?? null,
    writingCallForArticles: rawWeekWriting.callForArticles ?? null,
    writingSafetyNote: rawWeekWriting.safetyNote ?? null,
    writingRevisionQuestions: Array.isArray(rawWeekWriting.reviseAndRetryFocus) ? [...rawWeekWriting.reviseAndRetryFocus] : [],
    reading: { title: reading.title, text: reading.text, questions: readingQuestions },
    listening: { title: listening.title, audioUrl: (listening as { audioUrl?: string }).audioUrl, questions: listeningQuestions },
    readingSupport,
    listeningSupport,
  };
}

/** Card meanings are the vocabulary step's own wording, so "tap for meaning" matches. */
function cardMeanings(weekNumber: number, words: string[]): Record<string, string> {
  const definitions = vocabularyMeanings.weeks.find((entry) => entry.week === weekNumber)?.definitions ?? [];
  const byTarget = new Map(definitions.map((entry) => [entry.target.toLowerCase(), entry.definition as string]));
  const found: Record<string, string> = {};
  for (const word of words) {
    const definition = byTarget.get(word.toLowerCase());
    if (definition) found[word] = definition;
  }
  return found;
}

/**
 * The saved input answers that are finished. Choices finish on their one check;
 * a typed gap finishes when it is right or has had its second check. Keep this
 * shared by the reading and listening gates so neither unlocks early.
 */
function finalInputIds(
  savedRows: { item_id?: unknown; correct?: unknown; created_at?: string; updated_at?: string }[],
  questions: LearnerQuestion[],
  skill: 'reading' | 'listening',
  weekNumber: number,
): Set<string> {
  const typed = new Set(questions.filter((question) => question.options.length === 0).map((question) => question.id));
  // Saved rows are keyed by the question's answer key; an answer to an older
  // version of a rewritten question does not count for the new one.
  const bundled = details[skill].weeks.find((entry) => entry.week === weekNumber)?.questions ?? [];
  const rows = currentInputRows(bundled, savedRows) as typeof savedRows;
  return new Set(rows
    .filter((row) => typeof row.item_id === 'string' && isFinalInputAttempt(row, typed.has(row.item_id)))
    .map((row) => row.item_id as string));
}

/**
 * Build reading support and gate only card-word definitions and the optional
 * check on saved, server-checked answers to every reading question.
 */
async function loadReadingSupport(
  weekNumber: number,
  questions: LearnerQuestion[],
  text: string,
): Promise<LearnerReading> {
  const authored = readingSupportContent.weeks.find((entry) => entry.week === weekNumber);
  const cardTerms = (authored?.cardWords ?? []).map((entry) => entry.card);
  let answeredIds = new Set<string>();
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    if (client && user) {
      const saved = await client
        .from('week_input_answers')
        .select('item_id,correct,created_at,updated_at')
        .eq('user_id', user.id)
        .eq('week_number', weekNumber)
        .eq('skill', 'reading');
      if (!saved.error && saved.data) answeredIds = finalInputIds(saved.data, questions, 'reading', weekNumber);
    }
  } catch {
    // Signed out or a failed query: keep the meanings and optional check locked.
  }
  const answered = questions.filter((question) => answeredIds.has(question.id)).length;
  const questionsAnswered = questions.length > 0 && answered === questions.length;
  // The authored "Title: … First line: … ?" predict line is deliberately not
  // projected: teachers keep it in the JSON and on the teacher page, but the
  // learner's pre-reading is only the context line and the two key words.
  const support = projectReadingSupport(readingSupportContent, weekNumber, {
    text,
    cardMeanings: cardMeanings(weekNumber, cardTerms),
    questionsAnswered,
  });
  return {
    support: support && {
      ...support,
      // Keep the answer key and feedback server-side. The check is not sent
      // before the saved-answer gate opens it.
      glossCheck: questionsAnswered ? support.glossCheck : null,
    },
    answered,
    total: questions.length,
    questionsAnswered,
  };
}

/**
 * Build the week's listening support, and decide whether this learner has
 * earned the transcript.
 *
 * The gate reads `week_input_answers`: one row per listening question, written
 * by the marking route as each answer is checked. Reading it server-side is the
 * point — a browser flag would be a suggestion, not a gate.
 */
async function loadListeningSupport(
  weekNumber: number,
  questions: LearnerQuestion[],
  script: string,
): Promise<LearnerListening> {
  const support = projectSupport(listeningSupport, weekNumber, {
    script,
    cardMeanings: cardMeanings(
      weekNumber,
      (listeningSupport.weeks.find((entry) => entry.week === weekNumber)?.cardWords ?? []) as string[],
    ),
  });

  let answeredIds = new Set<string>();
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    if (client && user) {
      const saved = await client
        .from('week_input_answers')
        .select('item_id,correct,created_at,updated_at')
        .eq('user_id', user.id)
        .eq('week_number', weekNumber)
        .eq('skill', 'listening');
      if (!saved.error && saved.data) answeredIds = finalInputIds(saved.data, questions, 'listening', weekNumber);
    }
  } catch {
    // Signed out or offline: the transcript stays closed, as it should.
  }

  const answered = questions.filter((question) => answeredIds.has(question.id)).length;
  const transcriptUnlocked = support !== null && questions.length > 0 && answered === questions.length;

  return {
    // Nothing about the transcript, or the check that practices it, survives
    // when it is locked.
    support: support && {
      ...support,
      // The key words before the player stay: they are preparation. Everything
      // that only makes sense beside the transcript arrives with it.
      transcript: transcriptUnlocked ? support.transcript : null,
      glosses: transcriptUnlocked ? support.glosses : null,
      glossCheck: transcriptUnlocked ? support.glossCheck : null,
    },
    answered,
    total: questions.length,
    transcriptUnlocked,
  };
}
