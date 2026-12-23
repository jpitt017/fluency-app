'use client';

import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { LEARNER_MESSAGES, verdictSentence, verdictTextClass } from '@/lib/curriculum/learner-messages.mjs';
import { speakPhrase } from '@/lib/b1b2/speech';
import { useBritishVoice } from '@/lib/b1b2/use-british-voice';
import { VOCABULARY_STEP_INSTRUCTIONS, instructionForStep } from '@/lib/curriculum/learner-instructions.mjs';
import { VerdictLabel } from './LearnerFeedback';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import type { LearnerVocabularyCard } from '@/lib/curriculum/learner-vocabulary';
import type { VocabularyExercises } from '@/lib/curriculum/learner-vocabulary-exercises';
import {
  canFinish as canFinishRule,
  finishHint,
  missedInStep,
  missingItemsByStep,
  nextTaskAfter,
  practiceCounts,
  summarySentence,
} from '@/lib/curriculum/week-practice.mjs';
import type { FixSavedAnswer, PracticeProgress, SavedAnswer } from '@/lib/curriculum/week-practice-progress';
import type { SentencePracticeByItem } from '@/lib/curriculum/week-sentence-practice';
import { parseGapText, gapsCoverItems } from '@/lib/curriculum/vocabulary-gap-text.mjs';
import PersonalSentenceBox from './PersonalSentenceBox';
import PracticeItemPager from './PracticeItemPager';
import GapText from './GapText';
import FixMistakesPanel, { type FixMistakeItem } from './FixMistakesPanel';
import {
  FinishSummary,
  MissedQuestionsNote,
  MissingQuestionsList,
  PracticeStepMenu,
  SavedTick,
  type PracticeSummary,
} from './PracticeFeedback';
import { focusNextTask, usePracticeNavigation } from './usePracticeNavigation';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';
import { usePendingChecks } from './usePendingChecks';
import { DiffSentence, ExampleWithWord, NextItemButton, TryLabel } from './FeedbackBits';

type Question = {
  id: string;
  prompt: string;
  options?: string[];
  /** Matching-only context, shown under the word. */
  word?: string;
  example?: string;
  /** Type-the-word authored sentence with first-letter gap. */
  sentence?: string;
  meaning?: string;
};
type Result = {
  correct: boolean;
  feedback: string;
  nearly?: boolean;
  verdict?: 'correct' | 'nearly' | 'wrong' | 'retry';
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  withHelp?: boolean;
  answer?: string;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  answerSentence?: string | null;
  reason?: string | null;
  whyNot?: string | null;
  meaning?: string | null;
  example?: string | null;
  pattern?: string | null;
  word?: string | null;
  collocation?: string | null;
  hint?: string | null;
  letterHint?: string | null;
  /** A one/two-letter or missing-word slip counted as correct with help. */
  spelling?: boolean;
  unfinished?: boolean;
  addedToReview?: boolean;
};

function sentenceForGap(body: string, gap: number): string {
  const marker = `(${gap})`;
  const normalized = body.replace(/\(\d+\)/g, (match) => (match === marker ? '_____' : '___'));
  const sentences = normalized.split(/(?<=[.!?])\s+/);
  return sentences.find((part) => part.includes('_____')) ?? normalized;
}

function cleanTypeWordSentence(sentence: string): string {
  return sentence.replace(/\s*\(=\s*[^)]+\)\s*$/, '').trim();
}



/** Four or five cards at a time: enough to scan, not enough to overwhelm. */
const CARDS_PER_PAGE = 4;

function StepProgress({ current, total, label, headingRef }: {
  current: number; total: number; label: string; headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const percent = Math.round((current / total) * 100);
  return (
    <div className="space-y-1">
      <h3 ref={headingRef} tabIndex={-1} data-practice-step-heading className="text-sm font-medium text-stone-700">
        Step {current} of {total}: {label}
      </h3>
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-stone-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={current}
        aria-label={`Step ${current} of ${total}`}
      >
        <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function WordCard({
  card,
  note,
  onPlay,
  compact,
}: {
  card: LearnerVocabularyCard;
  note?: string;
  onPlay: () => void;
  compact?: boolean;
}) {
  // A recorded word clip is always available; the device voice is the fallback,
  // and only when it is British.
  const britishVoice = useBritishVoice();
  // A card with authored IPA has no recording yet: it shows the IPA and never
  // falls back to the device voice (Task 49a, 1.6).
  const canListen = Boolean(card.audioUrl) || (britishVoice && !card.ipa);
  return (
    <article className={compact ? 'rounded-lg border border-stone-200 p-3' : 'rounded-xl border border-stone-200 p-4'}>
      <h4 className={compact ? 'text-sm font-semibold' : 'font-semibold'}>
        {card.word}{' '}
        <span className="text-sm font-normal text-stone-500">{card.type}</span>
      </h4>
      <p className={compact ? 'text-sm' : ''}>{card.meaning}</p>
      <p className="mt-1 text-sm italic">{card.example}</p>
      {!card.audioUrl && card.ipa && (
        <p className="mt-1 text-sm text-stone-600">
          <span className="font-semibold">Say it:</span> <span lang="en-GB-fonipa">{card.ipa}</span>
        </p>
      )}
      {note && <p className="mt-2 text-sm text-amber-900">{note}</p>}
      {canListen && (
        <button type="button" onClick={onPlay} className="mt-2 inline-flex min-h-11 items-center text-sm text-indigo-700 underline">
          Listen
        </button>
      )}
    </article>
  );
}

function PracticeQuestion({
  question,
  week,
  signedIn,
  saved,
  largeOptions = false,
  finishing = false,
  usedWordList = false,
  onAnswered,
  onCheckingChange,
}: {
  question: Question;
  week: number;
  signedIn: boolean;
  /** The saved answer and mark, so a reload shows what the learner already did. */
  saved?: SavedAnswer;
  largeOptions?: boolean;
  finishing?: boolean;
  usedWordList?: boolean;
  onAnswered: (id: string, saved: SavedAnswer) => void;
  onCheckingChange: (id: string, checking: boolean) => void;
}) {
  const [answer, setAnswer] = useState(saved?.answer ?? '');
  const [tries, setTries] = useState(saved?.tries ?? 0);
  const [letterShown, setLetterShown] = useState(false);
  // The typed word exercise is the only one with a quiet first retry. Every
  // choice-based exercise restores its one-check feedback, right or wrong.
  const typedRecall = !question.options;
  // The saved reason is the authored feedback for this item; the sentence it
  // belongs to is the one they read when they checked, so the restore is whole.
  const [result, setResult] = useState<Result | null>(() => {
    if (!saved) return null;
    if (saved.retry) {
      return {
        correct: false,
        verdict: saved.unfinished ? 'nearly' : 'retry',
        retry: true,
        unfinished: saved.unfinished,
        feedback: saved.unfinished ? `${LEARNER_MESSAGES.nearly}. Finish the last word. ${LEARNER_MESSAGES.tryAgain}.` : verdictSentence('wrong', { retry: true }),
        tries: saved.tries ?? 1,
        answer: saved.answer,
        hint: saved.hint ?? null,
        letterHint: saved.letterHint ?? null,
      };
    }
    if (saved.correct) {
      return {
        correct: true,
        verdict: 'correct',
        feedback: saved.reason ?? 'That is right.',
        reason: saved.reason,
        tries: saved.tries ?? 1,
        withHelp: saved.withHelp,
        answer: saved.answer,
        spelling: saved.spelling,
        meaning: saved.meaning,
        example: saved.example,
        pattern: saved.pattern,
        word: saved.word,
        collocation: saved.collocation,
      };
    }
    return {
      correct: false,
      verdict: 'wrong',
      feedback: saved.reason ?? verdictSentence('wrong'),
      reason: saved.reason,
      tries: saved.tries ?? 1,
      answer: saved.answer,
      correctAnswer: saved.correctAnswer,
      correctSentence: saved.correctSentence,
      answerSentence: saved.answerSentence,
      whyNot: saved.whyNot,
      meaning: saved.meaning,
      example: saved.example,
      pattern: saved.pattern,
      word: saved.word,
      collocation: saved.collocation,
    };
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(result);

  async function check() {
    setError('');
    setBusy(true);
    onCheckingChange(question.id, true);
    setSavedAt(false);
    try {
      const response = await fetch('/api/week/vocabulary/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, id: question.id, answer, usedWordList }),
      });
      const data = await response.json() as Result & { error?: string };
      if (!response.ok) {
        console.error('[vocabulary] check failed:', data.error ?? response.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }
      requestFeedbackScroll();
      setResult(data);
      setTries(data.tries ?? 1);
      setLetterShown(false);
      setSavedAt(true);
      if (!data.retry) {
        onAnswered(question.id, {
          answer,
          correct: data.correct,
          reason: data.reason ?? data.feedback,
          tries: data.tries,
          retry: data.retry,
          withHelp: data.withHelp,
          correctAnswer: data.correctAnswer,
          correctSentence: data.correctSentence,
          answerSentence: data.answerSentence,
          whyNot: data.whyNot,
          spelling: data.spelling,
          meaning: data.meaning,
          example: data.example,
          pattern: data.pattern,
          word: data.word,
          collocation: data.collocation,
        });
      }
    } catch (err) {
      console.error('[vocabulary] check failed:', err);
      setError('We could not check your answer. Please try again.');
    }
    finally { setBusy(false); onCheckingChange(question.id, false); }
  }

  // Typed recall locks after its second try; every other exercise is final
  // on the first check, matching the server, which replays the first saved
  // answer for any later request. The "Complete the text" gaps follow the
  // same two-try rule.
  const resolved = Boolean(result && !result.retry);
  const shownAnswer = result?.answer ?? answer;
  const correctText = result?.correctSentence || result?.correctAnswer || null;
  const prompt = (
    <span className="block">
      <span className="block font-medium">{question.prompt}</span>
      {question.meaning && (
        <span className="mt-1 block text-sm font-normal text-stone-600">
          ({question.meaning})
        </span>
      )}
      {question.example && question.word && (
        <span className="mt-1 block text-sm font-normal italic text-stone-600">
          <ExampleWithWord example={question.example} word={question.word} />
        </span>
      )}
    </span>
  );

  return <div id={`practice-item-${question.id}`} tabIndex={-1} className="scroll-mt-20 space-y-2 rounded-xl bg-stone-50 p-4">
    {largeOptions && question.options ? (
      <fieldset>
        <legend className="font-medium">{question.prompt}</legend>
        {question.example && question.word && (
          <p className="mt-1 text-sm italic text-stone-600">
            <ExampleWithWord example={question.example} word={question.word} />
          </p>
        )}
        <div className="mt-2 space-y-2">
          {question.options.map((option) => (
            <label key={option} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-base focus-within:ring-2 focus-within:ring-indigo-600 ${answer === option ? 'border-indigo-600 bg-indigo-50' : 'border-stone-300 bg-white'}`}>
              <input type="radio" name={`${question.id}-options`} value={option} checked={answer === option} disabled={busy || resolved}
                onChange={() => { setAnswer(option); setResult(null); setSavedAt(false); }} />
              {option}
            </label>
          ))}
        </div>
      </fieldset>
    ) : <>
      <label htmlFor={question.id} className="block font-medium">{prompt}</label>
      {question.options ? <select id={question.id} value={answer} disabled={busy || resolved} onChange={e => { setAnswer(e.target.value); setResult(null); setSavedAt(false); }} className="w-full rounded-lg border border-stone-300 bg-white p-2"><option value="">Choose an answer</option>{question.options.map(option => <option key={option} value={option}>{option}</option>)}</select>
        : <input id={question.id} value={answer} disabled={busy || resolved} onChange={e => { setAnswer(e.target.value); setResult(null); setSavedAt(false); }} maxLength={500} className={`w-full rounded-lg border border-stone-300 bg-white p-2 ${largeOptions ? 'min-h-12' : ''}`} />}
    </>}
    <div className={ACTION_ROW_CLASS}>
      <button type="button" disabled={!signedIn || !answer.trim() || busy || finishing || resolved} onClick={check} className={ACTION_BUTTON_CLASS}>{busy ? 'Checking…' : 'Check'}</button>
      {typedRecall && !resolved && <TryLabel tries={tries + 1} />}
    </div>
    {result && (
      <div
        ref={feedbackRef}
        role="status"
        aria-live="polite"
        data-verdict={result.correct ? 'correct' : result.verdict === 'nearly' ? 'nearly' : 'not-quite'}
        className={verdictTextClass(result.correct ? 'correct' : result.verdict === 'nearly' ? 'nearly' : 'wrong')}
      >
      {result.retry ? (
        <div className="space-y-2">
          <p>
            {result.unfinished
              ? <><VerdictLabel verdict="nearly" /> Finish the last word. {LEARNER_MESSAGES.tryAgain}.</>
              : <VerdictLabel verdict="wrong" retry />}
          </p>
          {/* The typed prompt already carries the first letters; do not
              repeat the hint underneath the one retry message. */}
          {result.hint && !question.prompt.includes(result.hint) && !question.sentence?.includes(result.hint) && (
            <p>{result.hint}</p>
          )}
          {typedRecall && result.letterHint && (
            <div>
              {letterShown ? (
                <p data-testid="letter-hint" className="text-sm font-medium text-stone-800">
                  Hint: <span className="font-mono">{result.letterHint}</span>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setLetterShown(true)}
                  className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50"
                >
                  Show a letter
                </button>
              )}
            </div>
          )}
        </div>
      ) : result.correct ? (
        <div className="space-y-1">
          {result.spelling && result.withHelp ? (
            <p><VerdictLabel verdict="correct" withHelp /> — {(result.reason ?? result.feedback).replace(/^Check\b/, 'check')}</p>
          ) : (
            <p><VerdictLabel verdict="correct" withHelp={result.withHelp} />{' '}{result.reason ?? result.feedback}</p>
          )}
          {result.spelling && shownAnswer && <p>Your answer: {shownAnswer}</p>}
          {result.meaning && <p><span className="font-semibold">Meaning: </span>{result.meaning}</p>}
          {result.example && (
            <p><span className="font-semibold">Example: </span>
              {result.word
                ? <ExampleWithWord example={result.example} word={result.word} />
                : result.example}
            </p>
          )}
          {result.pattern && <p><span className="font-semibold">Pattern: </span>({result.pattern})</p>}
        </div>
      ) : (
        <div className="space-y-1">
          <p><VerdictLabel verdict="wrong" /></p>
          {!question.options && shownAnswer && <p>Your answer: {shownAnswer}</p>}
          {correctText && (
            <p>
              <span className="font-semibold">Correct: </span>
              {result.correctSentence
                ? <DiffSentence original={result.answerSentence || shownAnswer} corrected={result.correctSentence} />
                : result.correctAnswer}
            </p>
          )}
          {result.reason && <p>{result.reason}</p>}
          {result.whyNot && <p>{result.whyNot}</p>}
          {result.meaning && <p><span className="font-semibold">Meaning: </span>{result.meaning}</p>}
          {result.example && (
            <p><span className="font-semibold">Example: </span>
              {result.word
                ? <ExampleWithWord example={result.example} word={result.word} />
                : result.example}
            </p>
          )}
          {result.pattern && <p><span className="font-semibold">Pattern: </span>({result.pattern})</p>}
          <NextItemButton id={question.id} />
        </div>
      )}
      {result.addedToReview && <p className="mt-1 text-stone-600">I added this to your Review cards so you can practise it again.</p>}
    </div>)}
    {/* Saving is quiet and belongs below the feedback, not beside Check. */}
    <SavedTick saved={savedAt} saving={busy} />
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </div>;
}

/**
 * Step 1, split by what the learner has to do with each word rather than by the
 * bank's internal `use` flag: the words they must produce come first and larger,
 * the words they only need to recognise come second and smaller.
 */
function WordGroups({
  cards,
  careful,
  onPlay,
  onPageChanged,
}: {
  cards: LearnerVocabularyCard[];
  careful: VocabularyExercises['careful'];
  onPlay: (card: LearnerVocabularyCard) => void;
  onPageChanged: () => void;
}) {
  const [page, setPage] = useState(0);

  // Pagination runs across both groups in order, so the learner always moves
  // forward through "words to use" before "words to understand". Built in one
  // memo from `cards` so the grouping and the pages cannot disagree.
  const pages = useMemo(() => {
    const groups = [
      { key: 'active', heading: 'Words to use', items: cards.filter((card) => card.use === 'P'), compact: false },
      { key: 'recognition', heading: 'Words to understand', items: cards.filter((card) => card.use !== 'P'), compact: true },
    ].filter((group) => group.items.length > 0);

    const flat = groups.flatMap((group) => group.items.map((card) => ({ group, card })));
    const chunks: { group: (typeof groups)[number]; card: LearnerVocabularyCard }[][] = [];
    for (let i = 0; i < flat.length; i += CARDS_PER_PAGE) chunks.push(flat.slice(i, i + CARDS_PER_PAGE));
    return chunks;
  }, [cards]);

  const current = pages[Math.min(page, pages.length - 1)] ?? [];
  const noteFor = (word: string) => careful.find((entry) => entry.target === word)?.note;

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-700">
        This week: {cards.length} new words. You&apos;ll practise them in the next steps.
      </p>
      {current.map(({ group, card }, index) => {
        const isFirstOfGroup = index === 0 || current[index - 1].group.key !== group.key;
        return (
          <div key={card.word} className="space-y-2">
            {isFirstOfGroup && (
              <h3
                className={
                  group.compact
                    ? 'pt-2 text-sm font-semibold text-stone-700'
                    : 'text-base font-semibold text-stone-900'
                }
              >
                {group.heading}
              </h3>
            )}
            <WordCard card={card} note={noteFor(card.word)} onPlay={() => onPlay(card)} compact={group.compact} />
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-stone-600">
          Page {Math.min(page, pages.length - 1) + 1} of {pages.length}
        </p>
        <button
          type="button"
          disabled={page >= pages.length - 1}
          onClick={() => {
            setPage((value) => Math.min(pages.length - 1, value + 1));
            onPageChanged();
          }}
          className={ACTION_BUTTON_CLASS}
        >
          Next words →
        </button>
      </div>
    </div>
  );
}

export default function VocabularyPractice({
  cards,
  exercises,
  signedIn,
  progress,
  sentencePractice,
}: {
  cards: LearnerVocabularyCard[];
  exercises: VocabularyExercises;
  signedIn: boolean;
  /** What the server has saved for this learner. */
  progress?: PracticeProgress | null;
  sentencePractice?: SentencePracticeByItem;
}) {
  const router = useRouter();
  const steps = ['Words', 'Match', 'Complete the text', 'Choose the verb', 'Word forms', 'Type the word', 'Your sentences'];
  const groups: Question[][] = useMemo(() => [
    [],
    exercises.match.words.map((q) => ({
      id: q.id,
      prompt: q.word,
      options: exercises.match.meanings,
      word: q.word,
      example: q.example,
    })),
    exercises.text.items.map((q) => ({
      id: q.id,
      prompt: `Gap ${q.gap}`,
      options: exercises.text.wordBox,
    })),
    exercises.chooseVerb.map((q) => ({ id: q.id, prompt: q.question, options: q.options })),
    exercises.wordForms.map((q) => ({ id: q.id, prompt: q.question, options: q.options })),
    exercises.typeTheWord.items.map((q) => ({
      id: q.id,
      prompt: q.sentence ? cleanTypeWordSentence(q.sentence) : `${q.meaning} (${q.hint})`,
      sentence: q.sentence,
      meaning: q.sentence ? q.meaning : undefined,
    })),
  ], [exercises]);

  const sortedWords = useMemo(
    () =>
      [...new Set(cards.map((card) => card.word.trim()).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'en-GB', { sensitivity: 'base' }),
      ),
    [cards],
  );

  // The inline gap text needs every bank item to have its marker in the body.
  const gapTextReady = useMemo(
    () => gapsCoverItems(parseGapText(exercises.text.body, exercises.text.items), exercises.text.items),
    [exercises],
  );

  const [results, setResults] = useState<Record<string, boolean>>(() => {
    const restored: Record<string, boolean> = {};
    for (const [id, saved] of Object.entries(progress?.answers ?? {})) {
      if (!saved.retry) restored[id] = saved.correct;
    }
    return restored;
  });
  const [savedAnswers, setSavedAnswers] = useState<Record<string, SavedAnswer>>(progress?.answers ?? {});
  const [fixAnswers, setFixAnswers] = useState<Record<string, FixSavedAnswer>>(progress?.fixAnswers ?? {});
  const [fixOpen, setFixOpen] = useState(false);
  const [wordListOpen, setWordListOpen] = useState(false);
  const [wordListUsed, setWordListUsed] = useState(false);
  // A first typed try is restored on its own item, but it is not answered yet.
  const settledAnswers = Object.fromEntries(
    Object.entries(savedAnswers).filter(([, saved]) => !saved.retry),
  );
  const [summary, setSummary] = useState(progress?.summary ?? null);
  const { sectionRef, stepHeadingRef, focusStep } = usePracticeNavigation();
  const wordsRef = useRef<HTMLDivElement>(null);
  const { checking, setChecking } = usePendingChecks();
  const [busy, setBusy] = useState(false);
  const [finishError, setFinishError] = useState('');
  const [stepLastItem, setStepLastItem] = useState<Record<number, boolean>>({});
  const [missedNote, setMissedNote] = useState<{ stepIndex: number; items: { id: string; number: number }[] } | null>(null);

  const handleStepPositionChange = useCallback((stepIndex: number, isLast: boolean) => {
    setStepLastItem((prev) => (prev[stepIndex] === isLast ? prev : { ...prev, [stepIndex]: isLast }));
  }, []);

  // Steps 1-5 are the questions, step 6 is the learner's own sentences.
  const planned = useMemo(
    () =>
      groups
        .flatMap((group, groupIndex) => group.map((question) => ({ id: question.id, index: groupIndex })))
        .concat(exercises.yourSentence.map((q) => ({ id: q.id, index: 6 })))
        .map(({ id, index }) => ({ id, optional: index === 6, counted: index > 0 && index < 6 })),
    [groups, exercises.yourSentence],
  );
  const stepPlans = useMemo(
    () =>
      steps.map((title, stepIndex) => {
        if (stepIndex === 6) {
          return { title, items: exercises.yourSentence.map((q) => ({ id: q.id, optional: true })) };
        }
        return {
          title,
          items: groups[stepIndex].map((q) => ({ id: q.id, optional: false })),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, exercises.yourSentence],
  );
  const liveCounts = useMemo(() => practiceCounts(planned, results), [planned, results]);
  const missingSteps = useMemo(() => missingItemsByStep(stepPlans, results), [stepPlans, results]);
  const remainingCount = useMemo(
    () => missingSteps.reduce((sum, group) => sum + group.items.length, 0),
    [missingSteps],
  );
  const mistakeItems = useMemo<FixMistakeItem[]>(() => {
    const list: FixMistakeItem[] = [];
    for (const q of exercises.match.words) {
      if (results[q.id] === false) {
        list.push({
          id: q.id,
          kind: 'choice',
          stepTitle: 'Match',
          prompt: `Match "${q.word}" to its meaning:`,
          options: exercises.match.meanings,
        });
      }
    }
    for (const item of exercises.text.items) {
      if (results[item.id] === false) {
        list.push({
          id: item.id,
          kind: 'gap-text',
          stepTitle: 'Complete the text',
          prompt: sentenceForGap(exercises.text.body, item.gap),
          options: exercises.text.wordBox,
        });
      }
    }
    for (const q of exercises.chooseVerb) {
      if (results[q.id] === false) {
        list.push({
          id: q.id,
          kind: 'choice',
          stepTitle: 'Choose the verb',
          prompt: q.question,
          options: q.options,
        });
      }
    }
    for (const q of exercises.wordForms) {
      if (results[q.id] === false) {
        list.push({
          id: q.id,
          kind: 'choice',
          stepTitle: 'Word forms',
          prompt: q.question,
          options: q.options,
        });
      }
    }
    for (const q of exercises.typeTheWord.items) {
      if (results[q.id] === false) {
        list.push({
          id: q.id,
          kind: 'type-word',
          stepTitle: 'Type the word',
          prompt: q.sentence ? cleanTypeWordSentence(q.sentence) : q.meaning,
          meaning: q.sentence ? q.meaning : undefined,
          hint: q.sentence ? undefined : q.hint,
        });
      }
    }
    return list;
  }, [exercises, results]);
  const unfixedCount = useMemo(
    () => mistakeItems.filter((item) => !fixAnswers[item.id]).length,
    [mistakeItems, fixAnswers],
  );

  const displayedSummary = useMemo(() => {
    if (!summary) return null;
    if (
      liveCounts.answered === summary.answered &&
      liveCounts.correct === summary.correct &&
      liveCounts.total === summary.total
    ) {
      return summary;
    }
    const reviewReady = !summary.scoreNeedsRefresh && summary.reviewMistakes >= liveCounts.wrong;
    return {
      ...summary,
      answered: liveCounts.answered,
      correct: liveCounts.correct,
      wrong: liveCounts.wrong,
      total: liveCounts.total,
      sentence: summarySentence({ ...liveCounts, skill: 'vocabulary', reviewReady }),
    };
  }, [summary, liveCounts]);

  // The server restores the first unfinished step; a new learner sees the words.
  const [step, setStep] = useState(() =>
    Math.min(progress?.step ?? 0, steps.length - 1),
  );
  const lastStep = step === steps.length - 1;
  const pagedStep = step === 3 || step === 4 || step === 5 || step === 6;
  const showNextStepButton = !pagedStep || stepLastItem[step] === true;
  const next = nextTaskAfter('vocabulary');

  function play(card: LearnerVocabularyCard) {
    if (card.audioUrl) { void new Audio(card.audioUrl).play(); return; }
    if (card.ipa) return;
    // A recorded word clip plays as recorded; otherwise a British device voice
    // speaks it, or nothing does (the meaning and example stay on screen).
    void speakPhrase(card.word);
  }

  async function finish() {
    setBusy(true);
    setFinishError('');
    try {
      const response = await fetch('/api/week/practice/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week: exercises.week, skill: 'vocabulary' }),
      });
      const data = (await response.json()) as {
        error?: string;
        summary?: PracticeSummary;
      };
      if (!response.ok || !data.summary) {
        console.error('[vocabulary] finish failed:', data.error ?? response.status);
        setFinishError(LEARNER_MESSAGES.saveFailed);
        return;
      }
      setSummary({ ...data.summary, next: 'reading' });
      router.refresh();
    } catch (err) {
      console.error('[vocabulary] finish failed:', err);
      setFinishError(LEARNER_MESSAGES.saveFailed);
    } finally {
      setBusy(false);
      focusStep();
    }
  }

  function goToNextTask() {
    focusNextTask(next.href.replace('#', ''));
  }

  function changeStep(nextStepIndex: number, target?: RefObject<HTMLElement | null>) {
    setMissedNote(null);
    setStep(Math.max(0, Math.min(steps.length - 1, nextStepIndex)));
    focusStep(target);
  }

  function jumpToItem(stepIndex: number, itemId: string) {
    setMissedNote(null);
    const isPaged = stepIndex === 3 || stepIndex === 4 || stepIndex === 5 || stepIndex === 6;
    if (stepIndex !== step) {
      setStep(stepIndex);
      focusStep();
    }
    requestAnimationFrame(() => {
      if (isPaged) {
        window.dispatchEvent(new CustomEvent('practice:select-item', { detail: { id: itemId, focus: true } }));
      } else if (stepIndex === 2 && gapTextReady) {
        const textItem = exercises.text.items.find((entry) => entry.id === itemId);
        const gapButton = textItem
          ? document.querySelector<HTMLElement>(`button[aria-label^="Gap ${textItem.gap}"]`)
          : null;
        if (gapButton) {
          gapButton.focus({ preventScroll: true });
          const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          gapButton.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
        }
      } else {
        const el = document.getElementById(`practice-item-${itemId}`);
        if (el) {
          el.focus({ preventScroll: true });
          const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          el.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
        }
      }
    });
  }

  function tryAdvanceStep() {
    const stepPlan = stepPlans[step];
    const missed = stepPlan ? missedInStep(stepPlan.items, results) : [];
    if (missed.length) {
      setMissedNote({ stepIndex: step, items: missed });
      return;
    }
    changeStep(step + 1);
  }

  const stepMenuItems = useMemo(
    () =>
      stepPlans.map((stepPlan, idx) => {
        const required = stepPlan.items.filter((item) => !item.optional);
        const complete = idx > 0 && required.length > 0 && required.every((item) => typeof results[item.id] === 'boolean');
        return { title: stepPlan.title, complete };
      }),
    [stepPlans, results],
  );

  // One instruction per step: the authored line when this step has one,
  // otherwise the general line. The step used to show both.
  const stepInstruction = instructionForStep({
    generic: VOCABULARY_STEP_INSTRUCTIONS[step],
    authored: step === 1 ? exercises.match.instruction : step === 2 ? exercises.text.instruction : '',
  });

  return <section ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }} className="scroll-mt-20 space-y-4">
    <PracticeStepMenu
      label="Vocabulary steps"
      steps={stepMenuItems}
      currentStep={step}
      onSelectStep={(stepIdx) => changeStep(stepIdx)}
    />
    <StepProgress current={step + 1} total={steps.length} label={steps[step]} headingRef={stepHeadingRef} />
    <p className="text-sm text-stone-600">{stepInstruction}</p>
    {finishError && <p role="alert" className="text-sm text-red-700">{finishError}</p>}
    {displayedSummary && (
      <div className="space-y-3">
        <FinishSummary
          title="Vocabulary practice finished"
          skill="vocabulary"
          summary={displayedSummary}
          nextLabel={next.label}
          nextHref={next.href}
          mistakesCount={mistakeItems.length}
          unfixedCount={unfixedCount}
          onOpenFix={() => setFixOpen((open) => !open)}
          onRevisit={() => changeStep(0, wordsRef)}
          onNext={goToNextTask}
        />
        {missingSteps.length > 0 && (
          <MissingQuestionsList
            skill="vocabulary"
            missingSteps={missingSteps}
            remaining={remainingCount}
            onGoToMissing={(stepIdx, itemId) => jumpToItem(stepIdx, itemId)}
          />
        )}
        {fixOpen && mistakeItems.length > 0 && (
          <FixMistakesPanel
            week={exercises.week}
            skill="vocabulary"
            items={mistakeItems}
            fixAnswers={fixAnswers}
            signedIn={signedIn}
            onFixed={(id, res) => {
              setFixAnswers((prev) => ({ ...prev, [id]: res }));
              router.refresh();
            }}
            onClose={() => setFixOpen(false)}
          />
        )}
      </div>
    )}
    {!signedIn && <p className="rounded-lg bg-amber-50 p-3 text-sm">Sign in to check and save your answers.</p>}
    {step === 0 && <div ref={wordsRef} id="vocabulary-words" role="group" aria-label="Words for this week" tabIndex={-1} className="scroll-mt-20">
      <WordGroups cards={cards} careful={exercises.careful} onPlay={play} onPageChanged={focusStep} />
    </div>}

    {/* Step 3: the gaps sit inside the text. The plain version below only runs
        if a future bank edit leaves a gap without an item — the parse tests
        pin the current bank, so learners see the inline version. */}
    {gapTextReady && (
      // Keep the component mounted when changing steps so both unfinished
      // choices and checked feedback are still there when the learner returns.
      <div hidden={step !== 2}>
        <GapText
          week={exercises.week}
          text={exercises.text}
          signedIn={signedIn}
          saved={savedAnswers}
          finishing={busy}
          onCheckingChange={(checking) => setChecking('gap-text', checking)}
          onAnswered={(id, correct) => {
            setResults((prev) => ({ ...prev, [id]: correct }));
            setMissedNote((prev) => (prev && prev.stepIndex === 2
              ? (() => {
                  const remaining = prev.items.filter((entry) => entry.id !== id);
                  return remaining.length ? { ...prev, items: remaining } : null;
                })()
              : prev));
            setSummary((prev) => prev ? { ...prev, scoreNeedsRefresh: true } : prev);
          }}
          onChanged={(id) => setResults((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          })}
        />
      </div>
    )}
    {step === 2 && !gapTextReady && <><p className="leading-7">{exercises.text.body}</p><p className="text-sm">Word box: {exercises.text.wordBox.join(' · ')}</p></>}
    {step === 5 && (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            aria-expanded={wordListOpen}
            onClick={() => {
              setWordListOpen((open) => {
                const nextOpen = !open;
                if (nextOpen) setWordListUsed(true);
                return nextOpen;
              });
            }}
            className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 hover:bg-indigo-50"
          >
            Word list
          </button>
        </div>
        {wordListOpen && (
          <div data-testid="vocabulary-word-list" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-sm">
            <p className="font-semibold text-indigo-950">This week&apos;s words (A–Z)</p>
            <p className="mt-1 text-stone-700">Using this list marks checked answers as answered with help.</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {sortedWords.map((word) => (
                <li key={word} className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 font-medium text-stone-800">
                  {word}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )}
    {[1, ...(!gapTextReady ? [2] : [])].map((stepIndex) => (
      <div key={steps[stepIndex]} hidden={step !== stepIndex} className="space-y-3">
        {groups[stepIndex].map((q) => (
          <PracticeQuestion key={q.id} question={q} week={exercises.week} signedIn={signedIn}
            saved={savedAnswers[q.id]} finishing={busy} onCheckingChange={setChecking}
            onAnswered={(id, saved) => {
              setResults((prev) => ({ ...prev, [id]: saved.correct }));
              setSavedAnswers((prev) => ({ ...prev, [id]: saved }));
              setMissedNote((prev) => (prev && prev.stepIndex === stepIndex
                ? (() => {
                    const remaining = prev.items.filter((entry) => entry.id !== id);
                    return remaining.length ? { ...prev, items: remaining } : null;
                  })()
                : prev));
              setSummary((prev) => prev ? { ...prev, scoreNeedsRefresh: true } : prev);
            }}
          />
        ))}
      </div>
    ))}
    {[3, 4, 5].map((stepIndex) => <div key={steps[stepIndex]} hidden={step !== stepIndex}>
      <PracticeItemPager
        label={`Vocabulary ${steps[stepIndex]}`}
        initiallyAnswered={settledAnswers}
        onPositionChange={({ isLast }) => handleStepPositionChange(stepIndex, isLast)}
        items={groups[stepIndex].map((q) => ({
          id: q.id,
          content: <PracticeQuestion key={q.id} question={q} week={exercises.week} signedIn={signedIn}
            saved={savedAnswers[q.id]} largeOptions finishing={busy}
            usedWordList={stepIndex === 5 ? wordListUsed : false}
            onCheckingChange={setChecking}
            onAnswered={(id, saved) => {
              setResults((prev) => ({ ...prev, [id]: saved.correct }));
              setSavedAnswers((prev) => ({ ...prev, [id]: saved }));
              setMissedNote((prev) => (prev && prev.stepIndex === stepIndex
                ? (() => {
                    const remaining = prev.items.filter((entry) => entry.id !== id);
                    return remaining.length ? { ...prev, items: remaining } : null;
                  })()
                : prev));
              setSummary((prev) => prev ? { ...prev, scoreNeedsRefresh: true } : prev);
            }}
          />,
        }))}
      />
    </div>)}
    <div hidden={step !== 6}>
      <PracticeItemPager
        label="Vocabulary Your sentences"
        initiallyAnswered={settledAnswers}
        onPositionChange={({ isLast }) => handleStepPositionChange(6, isLast)}
        items={exercises.yourSentence.map((q) => ({
          id: q.id,
          content: <PersonalSentenceBox key={q.id} week={exercises.week} id={q.id} prompt={q.prompt} signedIn={signedIn}
            kind="vocabulary-sentence" guidance={{ pattern: q.pattern ?? 'Use the words from this week.', starter: q.starter }}
            initial={sentencePractice?.[q.id]} initialAnswer={savedAnswers[q.id]?.answer}
            onChecked={(onTarget, answer) => {
              setResults((prev) => ({ ...prev, [q.id]: onTarget }));
              setSavedAnswers((prev) => ({ ...prev, [q.id]: { answer, correct: onTarget, reason: null } }));
            }}
          />,
        }))}
      />
    </div>
    {missedNote && missedNote.stepIndex === step && (
      <MissedQuestionsNote
        missed={missedNote.items}
        onGoToItem={(itemId) => jumpToItem(step, itemId)}
        onContinueAnyway={() => changeStep(step + 1)}
      />
    )}
    <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
      <button
        type="button"
        disabled={step === 0}
        onClick={() => changeStep(step - 1)}
        className="min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
      >
        Previous step
      </button>
      {lastStep ? (
        <div className="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled={!signedIn || busy || checking || !canFinishRule(planned, results)}
            onClick={finish}
            className={ACTION_BUTTON_CLASS}
          >
            {busy ? 'Saving…' : 'Finish vocabulary'}
          </button>
          {checking ? (
            <span role="status" className="text-sm text-stone-600">Checking your answers. Please wait to finish.</span>
          ) : signedIn && !summary && finishHint(planned, results) && (
            <span className="text-sm text-stone-600">{finishHint(planned, results)}</span>
          )}
        </div>
      ) : showNextStepButton ? (
        <button
          type="button"
          onClick={tryAdvanceStep}
          className={SECONDARY_ACTION_BUTTON_CLASS}
        >
          Next step →
        </button>
      ) : null}
    </div>
  </section>;
}
