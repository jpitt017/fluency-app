'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { countWords, fetchWithTimeout, writingHint, writingWordCounter } from '@/lib/b1b2/text-utils.mjs';
import { noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { PLACEMENT_WRITING_PROMPT } from '@/lib/b1b2/placement-writing.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { placementStartWeek } from '@/lib/curriculum/placement-start.mjs';
import { PLACEMENT_NOT_SURE, PLACEMENT_NOT_SURE_LABEL, placementAnswerText, type PlacementAnswer } from '@/lib/b1b2/placement-scoring.mjs';
import {
  PLACEMENT_LEVELS,
  placementProgressKey,
  placementQuestionSet,
  readPlacementProgress,
  serialisePlacementProgress,
} from '@/lib/curriculum/placement-progress.mjs';
import { ADULT_COURSE_TEXT } from '@/lib/auth/adult-confirmation.mjs';
import type { PlacementQuestionRow, PlacementTextRow } from '@/lib/b1b2/types';

type Placement = 'foundation' | 'stage1' | 'stage2';

const SCORE_TIMEOUT_MS = 20_000;
const WRITING_TIMEOUT_MS = 20_000;
const SKILL_LABELS: Record<NonNullable<PlacementQuestionRow['skill']>, string> = {
  grammar: 'Grammar',
  vocabulary: 'Vocabulary',
  reading: 'Reading',
};
const MIN_WRITING_WORDS = 15;
const TARGET_WRITING_WORDS = 60;
/**
 * How long after a Continue click the page may sit on the same question before
 * the learner is told nothing happened. Only a click arms this: picking an answer
 * is not a request to advance, and waiting on a difficult question is normal.
 */
const STUCK_TIMEOUT_MS = 4000;

/** The finished result, kept until it is saved so "Try again" sends the same one. */
type PlacementResult = { score: number; writingScore: number | null; band: string; deletionEpoch: string };

function placementRecommendation(placement: Placement) {
  const band = placement === 'foundation' ? 'Foundation' : placement === 'stage1' ? 'Stage 1' : 'Stage 2';
  const startWeek = placementStartWeek(placement);
  const startsAtRecommendedWeek = startWeek === (placement === 'stage2' ? 17 : 1);
  const startLabel = `Start Week ${startWeek} →`;
  return {
    belowB1: placement === 'foundation',
    band,
    startLabel,
    startHref: `/week/${startWeek}`,
    summary: placement === 'foundation'
      ? `You start at Week ${startWeek}. Some tasks may feel hard at first, so take your time and use the help on each page.`
      : startsAtRecommendedWeek
        ? `You start at Week ${startWeek}.`
        : `You start at Week ${startWeek}. Later weeks are not open yet.`,
  };
}

const noSubscription = () => () => {};

function readStored(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

export default function PlacementQuizClient({ questions, texts, learnerId = null }: {
  questions: PlacementQuestionRow[];
  texts: PlacementTextRow[];
  learnerId?: string | null;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedOption, setSelectedOption] = useState<PlacementAnswer | null>(null);
  const [quizScore, setQuizScore] = useState(0);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [scoreError, setScoreError] = useState('');
  const [answers, setAnswers] = useState<PlacementAnswer[]>([]);
  const [stage, setStage] = useState<'start' | 'quiz' | 'writing' | 'done'>('start');
  const [writingSample, setWritingSample] = useState('');
  const [writingScore, setWritingScore] = useState<number | null>(null);
  const [writingAreaSummary, setWritingAreaSummary] = useState('');
  const [writingFeedback, setWritingFeedback] = useState('');
  const [loading, setLoading] = useState(false);
  // Set by Skip sample, also while the check is running: stop waiting for it.
  const [skipped, setSkipped] = useState(false);
  const skipRef = useRef(false);
  const writingRequest = useRef<AbortController | null>(null);
  // The result that could not be saved, with the answers still on this device.
  const [unsaved, setUnsaved] = useState<PlacementResult | null>(null);
  // The index the "did not move" warning belongs to, not a bare boolean: when the
  // question changes the warning stops matching on its own, with no setState in an
  // effect (and so no cascading render).
  const [stuckAt, setStuckAt] = useState<number | null>(null);
  // The Continue click arms the watchdog; unmounting the timer clears it. Kept in
  // a ref so a re-render cannot leave an orphaned timeout behind.
  const stuckTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const router = useRouter();
  // Kept for auth checks only: creating the Supabase client inside a click handler
  // would add fetches between the click and the visible state change.
  const supabase = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return createClient();
  }, []);
  const progressKey = placementProgressKey(learnerId);
  const questionSet = placementQuestionSet(questions);
  // The server has no saved answers, so the first render never shows them.
  const storedProgress = useSyncExternalStore(noSubscription, () => readStored(progressKey), () => null);
  // Start works only once the page's scripts have loaded.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const savedProgress = stage === 'start' ? readPlacementProgress(storedProgress, questionSet, questions.length) : null;
  const testRunning = stage === 'quiz' || stage === 'writing';

  // During the test the header's Sign out and the report button are hidden
  // (globals.css), so one wrong tap cannot end it.
  useEffect(() => {
    if (!testRunning) return;
    document.documentElement.dataset.placementTest = 'running';
    return () => { delete document.documentElement.dataset.placementTest; };
  }, [testRunning]);

  function saveProgress(nextAnswers: PlacementAnswer[], writing = '') {
    try { window.localStorage.setItem(progressKey, serialisePlacementProgress(questionSet, nextAnswers, writing)); } catch { /* storage is optional */ }
  }

  function clearProgress() {
    try { window.localStorage.removeItem(progressKey); } catch { /* storage is optional */ }
  }

  function beginTest(from: { answers: (string | number)[]; writing: string } | null) {
    if (!from) clearProgress();
    // Answers saved before task 49e are places in the list: read them as text.
    const given = (from?.answers ?? []).map((answer, index) => placementAnswerText(answer, questions[index].options) ?? PLACEMENT_NOT_SURE);
    setAnswers(given);
    setWritingSample(from?.writing ?? '');
    setCurrentIndex(Math.min(given.length, questions.length - 1));
    setStage(given.length >= questions.length ? 'writing' : 'quiz');
  }

  const question = questions[currentIndex];
  const skillLabel = question?.skill ? SKILL_LABELS[question.skill] : null;
  const missingPassage = Boolean(question?.text_id && !texts.some((text) => text.id === question.text_id));

  function clearStuckTimer() {
    if (stuckTimer.current !== null) {
      clearTimeout(stuckTimer.current);
      stuckTimer.current = null;
    }
  }

  // Cancel the timer whenever the question changes, and on unmount, so a stale
  // timer cannot fire against a question the learner has already left.
  useEffect(() => clearStuckTimer, [currentIndex]);

  const counter = writingWordCounter(writingSample, MIN_WRITING_WORDS, 100, TARGET_WRITING_WORDS);
  const hint = writingHint(counter.words, MIN_WRITING_WORDS);

  if (!questions.length) {
    return (
      <main className="mx-auto max-w-2xl px-4 pb-24 pt-12">
        <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center">
          <p className="text-sm text-stone-600">The level test is not available right now. Please try again later.</p>
          <Link href="/labs" className="mt-4 inline-block rounded-xl bg-indigo-700 px-4 py-2 text-xs font-semibold text-white">
            Open Practice →
          </Link>
        </div>
      </main>
    );
  }

  function selectOption(option: PlacementAnswer) {
    // Choosing an answer is not a request to advance, so it does not arm the
    // watchdog; it only clears a warning left over from an earlier click.
    setStuckAt(null);
    setSelectedOption(option);
  }

  function handleNextQuestion() {
    if (selectedOption === null) return;
    // Advancing is synchronous, so if this question is still showing when the
    // timer fires, the click was swallowed by something (a covered button, an
    // interrupted paint) and the learner needs to know.
    setStuckAt(null);
    clearStuckTimer();
    const clickedAt = currentIndex;
    stuckTimer.current = setTimeout(() => setStuckAt(clickedAt), STUCK_TIMEOUT_MS);
    const nextAnswers = [...answers, selectedOption];
    setAnswers(nextAnswers);
    saveProgress(nextAnswers);
    setSelectedOption(null);

    if (currentIndex + 1 < questions.length) {
      setCurrentIndex(currentIndex + 1);
    } else {
      setStage('writing');
    }
  }

  /** Skip works at any time: before the check, or while it is slow. */
  function skipSample() {
    skipRef.current = true;
    setSkipped(true);
    if (loading) writingRequest.current?.abort();
    else void finishPlacement();
  }

  async function saveResult(result: PlacementResult): Promise<boolean> {
    try {
      // A learner who was signed in when the page opened must hear about any
      // failure. For anyone else there may be no account to save to.
      const user = learnerId !== null || (supabase ? (await supabase.auth.getUser()).data.user : null);
      if (!user) return true;
      const response = await fetchWithTimeout('/api/placement/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [DELETION_EPOCH_HEADER]: result.deletionEpoch,
        },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          score: result.score,
          total: questions.length,
          writing_score: result.writingScore,
          band: result.band,
          completed_at: new Date().toISOString(),
        }),
      }, SCORE_TIMEOUT_MS);
      if (!response.ok) {
        noticeDataDeletedElsewhere(response.status, await response.json().catch(() => null));
        throw new Error(`Placement save returned HTTP ${response.status}`);
      }
      return true;
    } catch (err) {
      console.error('Failed to save placement result:', err);
      return false;
    }
  }

  /** The answers leave this device only once the result is saved. */
  async function saveAndShow(result: PlacementResult) {
    setLoading(true);
    const saved = await saveResult(result);
    if (saved) {
      clearProgress();
      router.refresh();
    }
    setUnsaved(saved ? null : result);
    setLoading(false);
    setStage('done');
  }

  async function finishPlacement() {
    // Placement may wait for scoring and writing feedback before saving. Pin
    // the epoch now, rather than adopting a newer one after a deletion.
    const deletionEpoch = browserDeletionGeneration();
    setLoading(true);
    let evaluatedScore: number | null = null;
    let evaluatedAreaSummary = '';
    let feedbackText = '';
    let scored: number;
    let resultPlacement: Placement;
    setScoreError('');

    // The last answer may still be held in the click's state update.
    const submittedAnswers = answers.length === questions.length ? answers : [...answers, selectedOption].filter((answer): answer is PlacementAnswer => answer !== null);

    try {
      const scoreRes = await fetchWithTimeout('/api/placement/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: submittedAnswers }),
      }, SCORE_TIMEOUT_MS, 'We could not check your answers: the connection was slow. Nothing was lost — press the button again.');
      if (!scoreRes.ok) throw new Error('Scoring unavailable');
      const data = (await scoreRes.json()) as { score: number; placement: Placement };
      if (!Number.isInteger(data.score) || !['foundation', 'stage1', 'stage2'].includes(data.placement)) throw new Error('Invalid score');
      scored = data.score;
      resultPlacement = data.placement;
    } catch (error) {
      setScoreError(error instanceof Error && error.message.startsWith('We could not check your answers') ? error.message : 'We could not check your answers. Please try again.');
      setLoading(false);
      skipRef.current = false;
      setSkipped(false);
      return;
    }
    setPlacement(resultPlacement);
    setQuizScore(scored);

    const sample = writingSample.trim();
    if (!skipRef.current && countWords(sample) >= MIN_WRITING_WORDS) {
      const request = new AbortController();
      writingRequest.current = request;
      try {
        const res = await fetchWithTimeout('/api/writing/correct', {
          method: 'POST',
          signal: request.signal,
          headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: deletionEpoch },
          body: JSON.stringify({
            text: sample,
            // The same simple prompt the learner reads on screen — the only
            // placement writing prompt there is.
            prompt: PLACEMENT_WRITING_PROMPT,
            variety: 'British',
          }),
        }, WRITING_TIMEOUT_MS, 'We could not read your writing this time. Your quiz result still shows your level.');
        if (res.ok) {
          const data = (await res.json()) as {
            score?: number;
            feedback?: string;
            areas?: {
              content?: { score?: number | null };
              communicative_achievement?: { score?: number | null };
              organisation?: { score?: number | null };
              language?: { score?: number | null };
            };
          };
          if (data.areas && Object.values(data.areas).some((area) => typeof area?.score === 'number')) {
            evaluatedAreaSummary = [
              typeof data.areas.content?.score === 'number' ? `Content ${data.areas.content.score}/5` : null,
              typeof data.areas.communicative_achievement?.score === 'number'
                ? `Style ${data.areas.communicative_achievement.score}/5`
                : null,
              typeof data.areas.organisation?.score === 'number'
                ? `Organisation ${data.areas.organisation.score}/5`
                : null,
              typeof data.areas.language?.score === 'number'
                ? `Language ${data.areas.language.score}/5`
                : null,
            ]
              .filter(Boolean)
              .join(' · ');
          } else if (typeof data.score === 'number') {
            evaluatedScore = data.score;
          }
          if (typeof data.feedback === 'string') feedbackText = data.feedback;
        } else {
          feedbackText = 'We could not read your writing this time. Your quiz result still shows your level.';
        }
      } catch (error) {
        if (!skipRef.current) console.error('[placement] writing check failed:', error);
        feedbackText = skipRef.current ? '' : error instanceof Error && error.message.startsWith('We could not read your writing')
          ? error.message
          : 'We could not read your writing this time. Your quiz result still shows your level.';
      } finally {
        writingRequest.current = null;
      }
    }

    setWritingScore(evaluatedScore);
    setWritingAreaSummary(evaluatedAreaSummary);
    setWritingFeedback(feedbackText);

    await saveAndShow({
      score: scored,
      writingScore: evaluatedScore,
      band: placementRecommendation(resultPlacement).band,
      deletionEpoch,
    });
  }

  const recommendation = placementRecommendation(placement ?? 'foundation');
  const level = PLACEMENT_LEVELS[placement ?? 'foundation'];
  const continueLabel = currentIndex + 1 === questions.length ? 'Continue to Writing Sample →' : 'Next Question';

  return (
    <main className="mx-auto flex min-h-[calc(100vh-140px)] max-w-2xl items-center justify-center px-4 pb-24 pt-10 sm:px-6">
      <div className="w-full space-y-6 rounded-2xl border border-stone-200 bg-white p-8 shadow-xs">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
            English B1 → B2 · {questions.length} questions and a writing task
          </span>
          {stage === 'start' ? (
            <h1 className="mt-2 text-2xl font-bold text-stone-900">Level test</h1>
          ) : stage === 'quiz' ? (
            <div className="mt-2 flex items-center justify-between gap-2">
              <h1 className="text-xl font-bold text-stone-900">
                Question {currentIndex + 1} of {questions.length}
              </h1>
              {skillLabel && (
                <span data-testid="placement-skill" className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold text-stone-600">
                  {skillLabel}
                </span>
              )}
            </div>
          ) : stage === 'writing' ? (
            <h1 className="mt-2 text-xl font-bold text-stone-900">
              Write a short text (optional)
            </h1>
          ) : (
            <h1 className="mt-2 text-2xl font-bold text-stone-900">Your result</h1>
          )}
        </div>

        {stage === 'start' && (
          <div className="space-y-5" data-testid="placement-start">
            <div className="space-y-2 text-sm leading-6 text-stone-700">
              <p className="font-semibold text-stone-900">
                Level test · about 30 minutes · {questions.length} questions and a short piece of writing.
              </p>
              <p>Please don&apos;t use a dictionary or a translator.</p>
              <p>{ADULT_COURSE_TEXT}</p>
            </div>
            {savedProgress ? (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => beginTest(savedProgress)}
                  className="min-h-11 flex-1 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-800"
                >
                  {savedProgress.answers.length >= questions.length
                    ? 'Continue (writing)'
                    : `Continue (question ${savedProgress.answers.length + 1} of ${questions.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => beginTest(null)}
                  className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
                >
                  Start again
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!hydrated}
                onClick={() => beginTest(null)}
                className="min-h-11 w-full rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                Start
              </button>
            )}
            <p className="text-xs text-stone-600">Your answers are saved on this device, so you can stop and come back.</p>
          </div>
        )}

        {stage === 'quiz' && (
          <div className="space-y-5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-100">
              <div
                className="h-full rounded-full bg-indigo-700 transition-all"
                style={{ width: `${Math.round(((currentIndex + 1) / questions.length) * 100)}%` }}
              />
            </div>

            {question.text_id && (() => {
              const passage = texts.find((text) => text.id === question.text_id);
              return passage ? <section className="rounded-xl bg-stone-50 p-4" aria-label={`Reading ${passage.id === 'RA' ? 'A' : 'B'}`}>
                <h2 className="font-semibold">Reading {passage.id === 'RA' ? 'A' : 'B'}: {passage.title}</h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-6">{passage.body}</p>
              </section> : <p role="alert">Reading text is unavailable. Please try again later.</p>;
            })()}
            <p className="text-sm font-medium leading-6 text-stone-800">{question.question}</p>

            <div className="space-y-2.5" data-testid="placement-options">
              {question.options.map((option, idx) => (
                <button
                  key={`${idx}-${option}`}
                  type="button"
                  data-testid="placement-option"
                  aria-pressed={selectedOption === option}
                  onClick={() => selectOption(option)}
                  className={`w-full rounded-xl border px-4 py-3 text-left text-sm font-medium transition ${
                    selectedOption === option
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-950 shadow-2xs'
                      : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300 hover:bg-stone-50'
                  }`}
                >
                  {option}
                </button>
              ))}
              {/* Task 49 (7.65): a guess must not raise the level, so "I'm not
                  sure" is always offered and is scored as wrong. */}
              <button
                type="button"
                data-testid="placement-not-sure"
                aria-pressed={selectedOption === PLACEMENT_NOT_SURE}
                onClick={() => selectOption(PLACEMENT_NOT_SURE)}
                className={`w-full rounded-xl border border-dashed px-4 py-3 text-left text-sm font-medium transition ${
                  selectedOption === PLACEMENT_NOT_SURE
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-950 shadow-2xs'
                    : 'border-stone-300 bg-white text-stone-600 hover:border-stone-400 hover:bg-stone-50'
                }`}
              >
                {PLACEMENT_NOT_SURE_LABEL}
              </button>
            </div>

            {selectedOption === null && (
              <p className="text-xs text-stone-500">Choose one answer to continue.</p>
            )}
            {missingPassage && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                The reading passage for this question is unavailable, so it cannot be answered. Reload the page. If it keeps happening, message your teacher.
              </p>
            )}
            {stuckAt === currentIndex && (
              <p
                role="status"
                data-testid="placement-stuck-warning"
                className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
              >
                The page did not move to the next question. Nothing was lost — press {continueLabel} again, or message your teacher if it keeps happening.
              </p>
            )}

            <button
              type="button"
              data-testid="placement-continue"
              onClick={handleNextQuestion}
              disabled={selectedOption === null || missingPassage}
              className="w-full rounded-xl bg-indigo-700 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-800 disabled:opacity-50"
            >
              {continueLabel}
            </button>
          </div>
        )}

        {stage === 'writing' && (
          <div className="space-y-4">
            {scoreError && <p role="alert" className="text-red-700">{scoreError}</p>}
            <p className="text-sm leading-6 text-stone-700">
              {PLACEMENT_WRITING_PROMPT}
            </p>
            <textarea
              rows={4}
              value={writingSample}
              onChange={(e) => { setWritingSample(e.target.value); saveProgress(answers, e.target.value); }}
              aria-describedby="placement-writing-counter placement-writing-hint"
              placeholder="Write your answer here, or choose Skip sample"
              className="w-full rounded-xl border border-stone-300 bg-stone-50/60 p-3 text-sm text-stone-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
              <span id="placement-writing-counter" data-testid="writing-word-counter" aria-live="polite" className="font-medium">
                {counter.label}
              </span>
              {counter.overMaximum && <span>That is a little long, but you can send it.</span>}
            </div>
            {hint && !loading && (
              <p id="placement-writing-hint" data-testid="writing-hint" className="text-xs text-stone-600">
                {hint}
              </p>
            )}
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={loading || !counter.meetsMinimum}
                onClick={() => void finishPlacement()}
                className="flex-1 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
              >
                {loading ? (skipped ? 'Finding your level…' : 'Checking your writing…') : 'Check my writing'}
              </button>
              <button
                type="button"
                disabled={skipped}
                onClick={skipSample}
                className="min-h-11 rounded-xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50"
              >
                Skip sample
              </button>
            </div>
            {loading && !skipped && (
              <p role="status" className="text-xs text-stone-600">
                This can take 20 seconds. If it is slow, choose Skip sample.
              </p>
            )}
          </div>
        )}

        {stage === 'done' && (
          <div className="space-y-5">
            {unsaved && (
              <div role="alert" data-testid="placement-not-saved" className="space-y-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                <p>We couldn&apos;t save your result. Try again. Your answers are still on this device.</p>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void saveAndShow(unsaved)}
                  className="min-h-11 rounded-xl bg-indigo-700 px-4 py-2 font-semibold text-white hover:bg-indigo-800 disabled:opacity-50"
                >
                  {loading ? 'Saving…' : LEARNER_MESSAGES.tryAgain}
                </button>
              </div>
            )}
            <div
              className={`space-y-2 rounded-xl border p-5 ${
                recommendation.belowB1
                  ? 'border-amber-200 bg-amber-50/70'
                  : 'border-indigo-200 bg-indigo-50/70'
              }`}
            >
              <p className="text-lg font-bold text-stone-900">Your level: {level.level}</p>
              <p className="text-sm leading-6 text-stone-800">“{level.canDo}”</p>
              <p className="text-sm leading-6 text-stone-700">{recommendation.summary}</p>
              <p className="text-xs text-stone-600">
                You got {quizScore} of {questions.length} questions right.
                {writingAreaSummary
                  ? ` Your writing: ${writingAreaSummary}.`
                  : writingScore !== null
                    ? ` Your writing: ${writingScore}/100.`
                    : ''}
              </p>
              {writingFeedback && (
                <p className="rounded-lg bg-white/80 p-2.5 text-xs text-stone-700">{writingFeedback}</p>
              )}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={() => router.push(recommendation.startHref)}
                disabled={loading}
                className="flex-1 rounded-xl bg-indigo-700 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-800 disabled:opacity-60"
              >
                {recommendation.startLabel}
              </button>
              <Link
                href="/dashboard"
                className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-center text-sm font-semibold text-stone-700 hover:bg-stone-100"
              >
                Open Dashboard
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
