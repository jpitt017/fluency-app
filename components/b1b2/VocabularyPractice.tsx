'use client';

import { endGroups } from '@/lib/curriculum/end-screen.mjs';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, CHOOSE_FIRST_HINT, SECONDARY_ACTION_BUTTON_CLASS, WRITE_FIRST_HINT, taskBarNextText } from '@/lib/curriculum/week-tasks.mjs';
import { LEARNER_MESSAGES, verdictPanelClass, verdictSentence } from '@/lib/curriculum/learner-messages.mjs';
import { VOCABULARY_STEP_INSTRUCTIONS, WORDS_WITH_AUDIO_INSTRUCTION, instructionForStep } from '@/lib/curriculum/learner-instructions.mjs';
import { withoutRepeats } from '@/lib/curriculum/feedback-lines.mjs';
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
  SavedTick,
  type PracticeSummary,
} from './PracticeFeedback';
import { usePracticeNavigation } from './usePracticeNavigation';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';
import { usePendingChecks } from './usePendingChecks';
import { CorrectSentence, ExampleWithWord, TryLabel } from './FeedbackBits';
import OptionCards from './OptionCards';
import ReadyBox, { usePageReady } from './ReadyBox';
import TaskBar, { type TaskBarAction } from './TaskBar';
import TaskStepper from './TaskStepper';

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
  return (
    <article className={`rounded-control border border-line bg-white ${compact ? 'p-3' : 'p-4'}`}>
      <h4 className={compact ? 'text-body font-semibold' : 'text-subheading font-semibold'}>
        {card.word}{' '}
        <span className="text-small font-normal text-ink-soft">{card.type}</span>
      </h4>
      <p className="text-body">{card.meaning}</p>
      <p className="mt-1 text-small italic text-ink-soft">{card.example}</p>
      {(card.stress || card.ipa) && (
        <p className="mt-1 text-small text-ink-soft">
          <span className="font-semibold">Say it:</span>{' '}
          {card.stress && <span data-testid="word-stress">{card.stress}</span>}
          {card.ipa && <>{' '}<span lang="en-GB-fonipa">{card.ipa}</span></>}
        </p>
      )}
      {note && <p className="mt-2 rounded-control bg-info-soft px-3 py-2 text-small">{note}</p>}
      {/* Listen shows only where a recording exists (7.63). */}
      {card.audioUrl && (
        <button type="button" onClick={onPlay} className="mt-2 inline-flex min-h-11 items-center text-small font-semibold text-primary underline">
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
  const ready = usePageReady();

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
  const empty = !answer.trim();
  // Do not repeat what the question, the right answer or a line above says.
  const notes = withoutRepeats(
    [question.prompt, question.meaning, question.example, correctText, result?.correct ? shownAnswer : null],
    {
      reason: result?.reason ?? result?.feedback,
      whyNot: result?.whyNot,
      meaning: result?.meaning,
      example: result?.example,
      pattern: result?.pattern,
    },
  );
  function change(value: string) {
    setAnswer(value);
    setResult(null);
    setSavedAt(false);
  }
  const extraNotes = (
    <>
      {notes.meaning && <p><span className="font-semibold">Meaning: </span>{notes.meaning}</p>}
      {notes.example && (
        <p><span className="font-semibold">Example: </span>
          {result?.word ? <ExampleWithWord example={notes.example} word={result.word} /> : notes.example}
        </p>
      )}
      {notes.pattern && <p><span className="font-semibold">Pattern: </span>({notes.pattern})</p>}
    </>
  );

  return <div id={`practice-item-${question.id}`} data-answer-item tabIndex={-1} className="scroll-mt-20 space-y-4">
    <div>
      {question.options
        ? <p id={`${question.id}-prompt`} className="text-body font-semibold">{question.prompt}</p>
        : <label htmlFor={question.id} id={`${question.id}-prompt`} className="block text-body font-semibold">{question.prompt}</label>}
      {question.meaning && <p className="mt-1 text-small text-ink-soft">({question.meaning})</p>}
      {question.example && question.word && (
        <p className="mt-1 text-small italic text-ink-soft">
          <ExampleWithWord example={question.example} word={question.word} />
        </p>
      )}
    </div>
    {question.options ? (
      <OptionCards
        name={`${question.id}-options`}
        options={question.options}
        value={answer}
        labelledBy={`${question.id}-prompt`}
        disabled={busy || resolved}
        result={result && !result.retry ? { correct: result.correct, correctAnswer: result.correctAnswer } : null}
        onChange={change}
      />
    ) : (
      <ReadyBox value={answer} className="min-h-12 w-full rounded-control border border-line-strong bg-white px-3 py-2 text-body">
        <input id={question.id} value={answer} disabled={busy || resolved} onChange={(event) => change(event.target.value)} maxLength={500} className="min-h-12 w-full rounded-control border border-line-strong bg-white px-3 py-2 text-body" />
      </ReadyBox>
    )}
    <div className={ACTION_ROW_CLASS}>
      <button type="button" disabled={!ready || !signedIn || empty || busy || finishing || resolved} aria-describedby={signedIn && empty ? `${question.id}-hint` : undefined} onClick={check} className={ACTION_BUTTON_CLASS}>{busy ? 'Checking…' : 'Check'}</button>
      {typedRecall && !resolved && <TryLabel tries={tries + 1} />}
      {signedIn && empty && <span id={`${question.id}-hint`} className="text-small text-ink-soft">{typedRecall ? WRITE_FIRST_HINT : CHOOSE_FIRST_HINT}</span>}
    </div>
    {result && (
      <div
        ref={feedbackRef}
        role="status"
        aria-live="polite"
        data-verdict={result.correct ? 'correct' : result.verdict === 'nearly' ? 'nearly' : 'not-quite'}
        className={`scroll-mt-20 ${verdictPanelClass(result.correct ? 'correct' : result.verdict === 'nearly' ? 'nearly' : 'wrong')}`}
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
            <p><VerdictLabel verdict="correct" withHelp={result.withHelp} />{notes.reason && ` ${notes.reason}`}</p>
          )}
          {result.spelling && shownAnswer && <p>Your answer: {shownAnswer}</p>}
          {extraNotes}
        </div>
      ) : (
        <div className="space-y-1">
          <p><VerdictLabel verdict="wrong" /></p>
          {typedRecall && shownAnswer && <p>Your answer: {shownAnswer}</p>}
          {correctText && (
            <p>
              <span className="font-semibold">Correct: </span>
              {result.correctSentence
                ? <CorrectSentence sentence={result.correctSentence} original={result.answerSentence} word={result.correctAnswer} answer={shownAnswer} />
                : result.correctAnswer}
            </p>
          )}
          {notes.reason && <p>{notes.reason}</p>}
          {notes.whyNot && <p>{notes.whyNot}</p>}
          {extraNotes}
        </div>
      )}
      {result.addedToReview && <p className="mt-1 text-ink-soft">I added this to your Review cards so you can practise it again.</p>}
    </div>)}
    {/* Saving is quiet and belongs below the feedback, not beside Check. */}
    <SavedTick saved={savedAt} saving={busy} />
    {error && <p role="alert" className="text-small text-error">{error}</p>}
  </div>;
}

/**
 * Step 1, split by what the learner has to do with each word rather than by the
 * bank's internal `use` flag: the words they must produce come first and larger,
 * the words they only need to recognise come second and smaller.
 */
type WordGroup = { key: string; heading: string; items: LearnerVocabularyCard[]; compact: boolean };
type WordPage = { group: WordGroup; card: LearnerVocabularyCard }[];

/** Words to use first, then words to understand, a few cards on each page. */
function wordPages(cards: LearnerVocabularyCard[]): WordPage[] {
  const groups = [
    { key: 'active', heading: 'Words to use', items: cards.filter((card) => card.use === 'P'), compact: false },
    { key: 'recognition', heading: 'Words to understand', items: cards.filter((card) => card.use !== 'P'), compact: true },
  ];
  const flat = groups.flatMap((group) => group.items.map((card) => ({ group, card })));
  const pages: WordPage[] = [];
  for (let i = 0; i < flat.length; i += CARDS_PER_PAGE) pages.push(flat.slice(i, i + CARDS_PER_PAGE));
  return pages;
}

function WordGroups({ current, careful, countText, onPlay }: {
  /** The cards on the open page; the task bar moves between pages. */
  current: WordPage;
  countText: string;
  careful: VocabularyExercises['careful'];
  onPlay: (card: LearnerVocabularyCard) => void;
}) {
  const noteFor = (word: string) => careful.find((entry) => entry.target === word)?.note;
  return (
    <div className="space-y-3">
      <p className="text-small text-ink-soft">
        This week: {countText}. You&apos;ll practise them in the next steps.
      </p>
      {current.map(({ group, card }, index) => {
        const isFirstOfGroup = index === 0 || current[index - 1].group.key !== group.key;
        return (
          <div key={card.word} className="space-y-2">
            {isFirstOfGroup && <h3 className={group.compact ? 'pt-2 text-body font-semibold' : 'text-subheading font-semibold'}>{group.heading}</h3>}
            <WordCard card={card} note={noteFor(card.word)} onPlay={() => onPlay(card)} compact={group.compact} />
          </div>
        );
      })}
    </div>
  );
}

export default function VocabularyPractice({
  cards,
  countText,
  exercises,
  signedIn,
  progress,
  sentencePractice,
}: {
  cards: LearnerVocabularyCard[];
  /** "15 words and phrases + 1 word family" */
  countText?: string | null;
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
  const [stepPositions, setStepPositions] = useState<Record<number, string>>({});
  const [wordPage, setWordPage] = useState(0);
  const pagesOfWords = useMemo(() => wordPages(cards), [cards]);
  const [missedNote, setMissedNote] = useState<{ stepIndex: number; items: { id: string; number: number }[] } | null>(null);

  const handleStepPositionChange = useCallback((stepIndex: number, id: string) => {
    setStepPositions((prev) => (prev[stepIndex] === id ? prev : { ...prev, [stepIndex]: id }));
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
  const next = nextTaskAfter('vocabulary', exercises.week);

  function play(card: LearnerVocabularyCard) {
    if (card.audioUrl) void new Audio(card.audioUrl).play();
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

  function changeStep(nextStepIndex: number, target?: RefObject<HTMLElement | null>) {
    setMissedNote(null);
    setStep(Math.max(0, Math.min(steps.length - 1, nextStepIndex)));
    focusStep(target);
  }

  function jumpToItem(stepIndex: number, itemId: string) {
    setMissedNote(null);
    if (stepIndex !== step) {
      setStep(stepIndex);
      focusStep();
    }
    requestAnimationFrame(() => {
      const gap = stepIndex === 2 && gapTextReady ? exercises.text.items.find((entry) => entry.id === itemId)?.gap : undefined;
      if (gap === undefined) {
        showItem(itemId);
        return;
      }
      const gapButton = document.querySelector<HTMLElement>(`button[aria-label^="Gap ${gap}"]`);
      gapButton?.focus({ preventScroll: true });
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      gapButton?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
    });
  }

  function showItem(id: string) {
    setMissedNote(null);
    window.dispatchEvent(new CustomEvent('practice:select-item', { detail: { id, focus: true } }));
  }

  function showWords(page: number) {
    setWordPage(page);
    focusStep();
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
    // Listen is only promised when every word has a recording.
    generic: step === 0 && cards.length > 0 && cards.every((card) => card.audioUrl)
      ? WORDS_WITH_AUDIO_INSTRUCTION : VOCABULARY_STEP_INSTRUCTIONS[step],
    authored: step === 1 ? exercises.match.instruction : step === 2 ? exercises.text.instruction : '',
  });

  // The items the bar moves through: pages of words, then one question a page.
  // The gap text is one page, because its gaps are read together.
  const pageIds = step === 0 ? pagesOfWords.map((_, page) => String(page))
    : step === 2 && gapTextReady ? []
      : step === 6 ? exercises.yourSentence.map((q) => q.id) : groups[step].map((q) => q.id);
  const pageIndex = step === 0 ? wordPage : Math.max(0, pageIds.indexOf(stepPositions[step] ?? ''));
  const goToPage = (page: number) => (step === 0 ? showWords(page) : showItem(pageIds[page]));
  const answeredHere = step === 0
    || (step === 2 && gapTextReady ? exercises.text.items.every((item) => typeof results[item.id] === 'boolean') : typeof results[pageIds[pageIndex]] === 'boolean');
  const finished = Boolean(summary && !summary.scoreNeedsRefresh && summary.reviewMistakes >= summary.wrong);
  const unit = step === 0 ? 'words' : 'item';

  function barActions(): { back: TaskBarAction; next: TaskBarAction } {
    const back: TaskBarAction = pageIndex > 0
      ? { text: 'Back', label: `Back to the previous ${unit}`, onClick: () => goToPage(pageIndex - 1) }
      : step > 0
        ? { text: 'Back', label: `Back to ${steps[step - 1]}`, onClick: () => changeStep(step - 1) }
        : { text: 'Back', label: `Back to Week ${exercises.week}`, href: `/week/${exercises.week}` };
    if (pageIndex < pageIds.length - 1) {
      return { back, next: { text: 'Next', label: `Next ${unit}`, onClick: () => goToPage(pageIndex + 1), primary: answeredHere } };
    }
    if (!lastStep) {
      return { back, next: { text: 'Next', label: `Next step: ${steps[step + 1]}`, onClick: tryAdvanceStep, primary: answeredHere } };
    }
    if (finished) return { back, next: { text: taskBarNextText(next.label), label: next.label, href: next.href, primary: true } };
    return { back, next: { text: busy ? 'Saving…' : 'Finish', label: busy ? undefined : 'Finish vocabulary', onClick: finish, disabled: !signedIn || busy || checking || !canFinishRule(planned, results), primary: true } };
  }

  const bar = barActions();
  const finishNote = !lastStep || pageIndex < pageIds.length - 1 ? null
    : checking ? 'Checking your answers. Please wait to finish.'
      : signedIn && !summary ? finishHint(planned, results) : null;

  /** One marked question: keep its result, and take it off the "missed" note. */
  function recordAnswer(stepIndex: number, id: string, correct: boolean, saved?: SavedAnswer) {
    setResults((prev) => ({ ...prev, [id]: correct }));
    if (saved) setSavedAnswers((prev) => ({ ...prev, [id]: saved }));
    setMissedNote((prev) => {
      if (!prev || prev.stepIndex !== stepIndex) return prev;
      const remaining = prev.items.filter((entry) => entry.id !== id);
      return remaining.length ? { ...prev, items: remaining } : null;
    });
    setSummary((prev) => prev ? { ...prev, scoreNeedsRefresh: true } : prev);
  }

  return <section data-testid="vocabulary-practice" ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }} className="flex flex-1 scroll-mt-20 flex-col gap-4">
    <TaskStepper label="Vocabulary steps" steps={stepMenuItems} current={step} headingRef={stepHeadingRef} onSelect={(stepIdx) => changeStep(stepIdx)} />
    <p className="text-small text-ink-soft">{stepInstruction}</p>
    {finishError && <p role="alert" className="text-small text-error">{finishError}</p>}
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
          groups={endGroups(stepPlans.flatMap((plan) => plan.items.map((item) => ({ label: plan.title, correct: results[item.id] }))))}
          onOpenFix={() => setFixOpen((open) => !open)}
          onFinishAgain={finish}
          finishDisabled={busy || checking}
          onRevisit={() => changeStep(0, wordsRef)}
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
    {!signedIn && <p className="rounded-control bg-warning-soft p-3 text-small">Sign in to check and save your answers.</p>}
    {step === 0 && <div ref={wordsRef} id="vocabulary-words" role="group" aria-label="Words for this week" tabIndex={-1} className="scroll-mt-20">
      <WordGroups current={pagesOfWords[wordPage] ?? []} countText={countText ?? `${cards.length} words and phrases`} careful={exercises.careful} onPlay={play} />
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
          onAnswered={(id, correct) => recordAnswer(2, id, correct)}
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
            className={SECONDARY_ACTION_BUTTON_CLASS}
          >
            Word list
          </button>
        </div>
        {wordListOpen && (
          <div data-testid="vocabulary-word-list" className="rounded-control border border-line bg-info-soft p-4 text-small">
            <p className="font-semibold">This week&apos;s words (A–Z)</p>
            <p className="mt-1">Using this list marks checked answers as answered with help.</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {sortedWords.map((word) => (
                <li key={word} className="rounded-control border border-line bg-white px-2.5 py-1 font-medium">
                  {word}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )}
    {[1, ...(gapTextReady ? [] : [2]), 3, 4, 5].map((stepIndex) => <div key={steps[stepIndex]} hidden={step !== stepIndex} data-practice-step={steps[stepIndex]} data-practice-step-open={step === stepIndex ? 'true' : 'false'}>
      <PracticeItemPager
        label={`Vocabulary ${steps[stepIndex]}`}
        initiallyAnswered={settledAnswers}
        marks={results}
        navigation={false}
        onPositionChange={({ id }) => handleStepPositionChange(stepIndex, id)}
        items={groups[stepIndex].map((q) => ({
          id: q.id,
          content: <PracticeQuestion key={q.id} question={q} week={exercises.week} signedIn={signedIn}
            saved={savedAnswers[q.id]} finishing={busy}
            usedWordList={stepIndex === 5 ? wordListUsed : false}
            onCheckingChange={setChecking}
            onAnswered={(id, saved) => recordAnswer(stepIndex, id, saved.correct, saved)}
          />,
        }))}
      />
    </div>)}
    <div hidden={step !== 6} data-practice-step={steps[6]} data-practice-step-open={step === 6 ? 'true' : 'false'}>
      <PracticeItemPager
        label="Vocabulary Your sentences"
        initiallyAnswered={settledAnswers}
        marks={results}
        navigation={false}
        onPositionChange={({ id }) => handleStepPositionChange(6, id)}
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
    <div className="mt-auto">
      {finishNote && <p role="status" className="text-right text-small text-ink-soft">{finishNote}</p>}
    </div>
    <TaskBar
      label="Vocabulary navigation"
      back={bar.back}
      next={bar.next}
      position={`Step ${step + 1} of ${steps.length}`}
      detail={pageIds.length > 1 ? (step === 0 ? `Page ${pageIndex + 1} of ${pageIds.length}` : `${pageIndex + 1} of ${pageIds.length} questions`) : null}
    />
  </section>;
}
