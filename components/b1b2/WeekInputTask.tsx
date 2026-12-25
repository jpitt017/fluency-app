'use client';

import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, CHOOSE_FIRST_HINT, WRITE_FIRST_HINT, taskBarNextText } from '@/lib/curriculum/week-tasks.mjs';
import { LEARNER_MESSAGES, verdictPanelClass } from '@/lib/curriculum/learner-messages.mjs';
import { VerdictLabel } from './LearnerFeedback';
import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { distinctLines } from '@/lib/curriculum/feedback-lines.mjs';
import { useRouter } from 'next/navigation';
import type { LearnerQuestion } from '@/lib/curriculum/learner-week';
import type { SavedInputAnswer, SavedInputAnswers } from '@/lib/curriculum/week-input-types';
import PracticeItemPager from './PracticeItemPager';
import { inputSummary, isInputQuestionResolved } from '@/lib/curriculum/week-input-ui.mjs';
import type { PlayableTrial } from '@/lib/curriculum/listening-audio';
import { endGroups, inputGroupLabel, wellAndReview } from '@/lib/curriculum/end-screen.mjs';
import EndScreen from './EndScreen';
import ReviewWordsBox from './ReviewWordsBox';
import { CorrectSentence, TryLabel } from './FeedbackBits';
import ListeningClip from './ListeningClip';
import ListeningTrialPlayer from './ListeningTrialPlayer';
import OptionCards from './OptionCards';
import ReadyBox, { usePageReady } from './ReadyBox';
import { AnsweredCount } from './AnsweredCount';
import { ReadingPracticeLayout } from './ReadingSupport';
import TaskBar, { type TaskBarAction } from './TaskBar';
import TaskStepper from './TaskStepper';
import { usePracticeNavigation } from './usePracticeNavigation';
import { choiceFeedbackLines } from '@/lib/curriculum/input-choice-feedback.mjs';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';

type Marked = SavedInputAnswer;

function Question({
  week,
  skill,
  question,
  index,
  signedIn,
  finishing,
  initialAnswer,
  clip,
  onAnswered,
  onChanged,
}: {
  week: number;
  skill: 'reading' | 'listening';
  question: LearnerQuestion;
  index: number;
  signedIn: boolean;
  finishing: boolean;
  initialAnswer?: SavedInputAnswer;
  /** The sentence this question is about, as a part of the week's track. */
  clip?: { src: string; start: number; end: number } | null;
  onAnswered: (id: string, correct: boolean) => void;
  onChanged: (id: string) => void;
}) {
  const [answer, setAnswer] = useState(initialAnswer?.answer ?? '');
  const [marked, setMarked] = useState<Marked | null>(initialAnswer ?? null);
  const [tries, setTries] = useState(initialAnswer?.tries ?? 0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const typed = question.options.length === 0;
  const resolved = isInputQuestionResolved(marked, typed);
  const needsAnswer = signedIn && !answer.trim();
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(marked);
  const ready = usePageReady();

  function choose(value: string) {
    if (resolved) return;
    setAnswer(value);
    setMarked(null);
    onChanged(question.id);
  }

  async function check() {
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/week/input/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, skill, id: question.id, answer }),
      });
      const data = (await response.json()) as Marked & { error?: string };
      if (!response.ok) {
        console.error('[week-input] check failed:', data.error ?? response.status);
        setError(data.error || 'We could not check your answer. Please try again.');
        return;
      }
      requestFeedbackScroll();
      setMarked(data);
      if (typeof data.answer === 'string') setAnswer(data.answer);
      setTries(data.tries ?? 1);
      if (!data.retry) onAnswered(question.id, data.correct);
    } catch (err) {
      console.error('[week-input] check failed:', err);
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-answer-item className="space-y-4">
      <p id={`${question.id}-question`} className="text-body font-semibold">{question.question}</p>
      {clip && <ListeningClip key={question.id} {...clip} />}
      {typed ? (
        <ReadyBox value={answer} className="min-h-12 w-full rounded-control border border-line-strong bg-white px-3 py-2 text-body">
          <input
            aria-label={`Answer to question ${index + 1}`}
            aria-describedby={`${question.id}-question`}
            maxLength={500}
            value={answer}
            disabled={busy || finishing || resolved}
            onChange={(event) => choose(event.target.value)}
            className="min-h-12 w-full rounded-control border border-line-strong bg-white px-3 py-2 text-body"
          />
        </ReadyBox>
      ) : (
        <OptionCards
          name={question.id}
          options={question.options}
          value={answer}
          labelledBy={`${question.id}-question`}
          disabled={busy || finishing || resolved}
          result={marked ? { correct: marked.correct, correctAnswer: marked.correctAnswer } : null}
          onChange={choose}
        />
      )}
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          disabled={!ready || !signedIn || busy || finishing || resolved || !answer.trim()}
          aria-describedby={needsAnswer ? `${question.id}-hint` : undefined}
          onClick={check}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        {typed && !resolved && <TryLabel tries={tries + 1} />}
        {needsAnswer && <span id={`${question.id}-hint`} className="text-small text-ink-soft">{typed ? WRITE_FIRST_HINT : CHOOSE_FIRST_HINT}</span>}
      </div>
      {marked && (
        <div ref={feedbackRef} role="status" data-verdict={marked.correct ? 'correct' : marked.verdict === 'nearly' ? 'nearly' : 'not-quite'} className={`scroll-mt-20 space-y-1 ${verdictPanelClass(marked.correct ? 'correct' : marked.verdict === 'nearly' ? 'nearly' : 'wrong')}`}>
          {!typed ? (
            <div className="space-y-1" data-testid="input-choice-feedback">
              <p><VerdictLabel verdict={marked.correct ? 'correct' : 'wrong'} /></p>
              <p><span className="font-semibold">Correct answer: </span>{marked.correctAnswer || (marked.correct ? marked.answer : '')}</p>
              {choiceFeedbackLines(marked).map((line) => <p key={line}>{line}</p>)}
            </div>
          ) : marked.retry ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="wrong" retry /></p>
              {marked.hint && <p>{marked.hint}</p>}
            </div>
          ) : marked.correct ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="correct" withHelp={marked.withHelp} /></p>
              {distinctLines([marked.reason, marked.sourceLine && `“${marked.sourceLine}”`]).map((line) => <p key={line}>{line}</p>)}
            </div>
          ) : (
            <div className="space-y-1">
              <p><VerdictLabel verdict={marked.verdict === 'nearly' ? 'nearly' : 'wrong'} /></p>
              {marked.answer && <p>You wrote: {marked.answer}</p>}
              {(marked.correctSentence || marked.correctAnswer) && (
                <p>
                  <span className="font-semibold">Correct: </span>
                  <CorrectSentence sentence={marked.correctSentence || marked.correctAnswer || ''} word={marked.correctAnswer} answer={marked.answer ?? ''} />
                </p>
              )}
              {distinctLines([marked.reason, marked.whyNot]).map((line) => <p key={line}>{line}</p>)}
            </div>
          )}
          {marked.addedToReview && (
            <p className="mt-1 text-ink-soft">I added this to your Review cards so you can practise it again.</p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-small text-error">
          {error}
        </p>
      )}
    </div>
  );
}

export default function WeekInputTask({
  week,
  skill,
  questions,
  available,
  signedIn,
  initiallyAnswered = {},
  before = null,
  after = null,
  text = null,
  trial = null,
  audioUrl = null,
  clips = {},
  next = null,
  hasReviewWords = false,
}: {
  week: number;
  skill: 'reading' | 'listening';
  questions: LearnerQuestion[];
  available: boolean;
  signedIn: boolean;
  initiallyAnswered?: SavedInputAnswers;
  /** Before you read / listen: a reason to read and the words to know. */
  before?: ReactNode;
  /** After you read / listen: the personal question, and the transcript. */
  after?: ReactNode;
  /** The reading text. */
  text?: ReactNode;
  /** The released listening track, or a plain audio file. */
  trial?: PlayableTrial | null;
  audioUrl?: string | null;
  /** Times of the short clips for the language questions. */
  clips?: Record<string, { start: number; end: number }>;
  next?: { href: string; label: string } | null;
  /** This text has Words to know, so the last step offers them to Review. */
  hasReviewWords?: boolean;
}) {
  const [results, setResults] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(questions.flatMap((question) => {
      const saved = initiallyAnswered[question.id];
      const typed = question.options.length === 0;
      return saved && isInputQuestionResolved(saved, typed) ? [[question.id, saved.correct]] : [];
    })),
  );
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ index: 0, total: questions.length });
  const handlePosition = useCallback(({ index, total }: { index: number; total: number }) => {
    setPosition((prev) => (prev.index === index && prev.total === total ? prev : { index, total }));
  }, []);
  const { sectionRef, stepHeadingRef, focusStep } = usePracticeNavigation();

  const answered = Object.keys(results).length;
  const correct = Object.values(results).filter(Boolean).length;
  const complete = questions.length > 0 && answered === questions.length;

  // Before → questions → after. A learner comes back to the questions they
  // started, or to the result when every question is answered.
  const verb = skill === 'reading' ? 'read' : 'listen';
  const steps = [
    { title: `Before you ${verb}` },
    { title: skill === 'reading' ? 'Read and answer' : 'Listen and answer', complete },
    { title: `After you ${verb}` },
  ];
  const [step, setStep] = useState(() => (complete ? 2 : answered > 0 ? 1 : 0));

  // Every answer is saved by /mark. Refreshing the server tree once the last one
  // is checked is what opens the transcript and card-word meanings: those gates
  // read the saved rows on the server, never a browser flag.
  useEffect(() => {
    if (complete && available && signedIn) router.refresh();
  }, [complete, available, signedIn, router]);

  async function finish() {
    setBusy(true);
    setMessage('');
    try {
      // Completion is recorded once every question has been marked: the answers
      // are already saved one at a time by the marking endpoint.
      const response = await fetch('/api/week/input', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, skill }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        console.error('[week-input] save failed:', result.error ?? response.status);
        setMessage(LEARNER_MESSAGES.saveFailed);
        return;
      }
      setMessage('Your answers are saved.');
      changeStep(2);
      router.refresh();
    } catch (error) {
      console.error('[week-input] save failed:', error);
      setMessage(LEARNER_MESSAGES.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  // The pager keeps every question mounted but hidden, so a draft, its mark and
  // its reason all survive jumping back and forwards.
  const pages = questions.map((question, index) => ({
    id: question.id,
    content: (
      <Question
        week={week}
        skill={skill}
        question={question}
        index={index}
        signedIn={signedIn}
        finishing={busy}
        initialAnswer={initiallyAnswered[question.id]}
        clip={trial && clips[question.id] ? { src: trial.audioUrl, ...clips[question.id] } : null}
        onAnswered={(id, isCorrect) => {
          setMessage('');
          setResults((prev) => ({ ...prev, [id]: isCorrect }));
        }}
        onChanged={(id) => {
          setMessage('');
          setResults((prev) => {
            if (!(id in prev)) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
        }}
      />
    ),
  }));

  function changeStep(index: number) {
    setStep(index);
    focusStep();
  }

  function showQuestion(index: number) {
    window.dispatchEvent(new CustomEvent('practice:select-item', { detail: { id: questions[index].id, focus: true } }));
  }

  // "Go to the questions" in the last step opens the step that has them.
  function openQuestions(event: MouseEvent<HTMLElement>) {
    if (!(event.target as HTMLElement).closest(`a[href="#${skill}-questions"]`)) return;
    event.preventDefault();
    changeStep(1);
  }

  const lastQuestion = position.index >= questions.length - 1;
  const answeredHere = questions[position.index] ? questions[position.index].id in results : true;
  const nextTask: TaskBarAction | null = next && { text: taskBarNextText(next.label), label: next.label, href: next.href, primary: complete };
  const back: TaskBarAction = step === 0
    ? { text: 'Back', label: `Back to Week ${week}`, href: `/week/${week}` }
    : step === 1 && position.index > 0
      ? { text: 'Back', label: 'Back to the previous question', onClick: () => showQuestion(position.index - 1) }
      : { text: 'Back', label: `Back to ${steps[step - 1].title}`, onClick: () => changeStep(step - 1) };
  const forward: TaskBarAction | null = step === 2
    ? nextTask
    : step === 0
      ? { text: 'Next', label: `Next step: ${steps[1].title}`, onClick: () => changeStep(1), primary: true }
      : !lastQuestion
        ? { text: 'Next', label: 'Next question', onClick: () => showQuestion(position.index + 1), primary: answeredHere }
        : complete && available && signedIn
          ? { text: busy ? 'Saving…' : 'Finish', label: busy ? undefined : 'Finish and save', onClick: finish, disabled: busy, primary: true }
          : { text: 'Next', label: `Next step: ${steps[2].title}`, onClick: () => changeStep(2), primary: false };

  const { well, review } = wellAndReview(endGroups(questions.map((question) => ({ label: inputGroupLabel(question.id), correct: results[question.id] }))));
  const groupText = (group: { label: string; right: number; total: number }) => `Questions about ${group.label}: ${group.right} of ${group.total}`;

  const questionStep = (
    <div id={`${skill}-questions`} className="space-y-4">
      <PracticeItemPager
        label={skill === 'reading' ? 'Reading' : 'Listening'}
        unit="Question"
        items={pages}
        initiallyAnswered={results}
        marks={results}
        navigation={false}
        onPositionChange={handlePosition}
      />
      {complete ? (
        <p role="status" className="text-body font-semibold">{inputSummary(answered, correct, questions.length)}</p>
      ) : answered > 0 && (
        <p className="text-small text-ink-soft">{correct} of {answered} correct so far.</p>
      )}
      {available && !signedIn && <p className="text-small text-ink-soft">Sign in to check and save your answers.</p>}
    </div>
  );
  const afterStep = (
    <div hidden={step !== 2} className="space-y-6" onClick={openQuestions}>
      {complete && (
        <EndScreen
          title={skill === 'reading' ? 'Reading finished' : 'Listening finished'}
          score={inputSummary(answered, correct, questions.length)}
          well={well && groupText(well)}
          review={review && groupText(review)}
          next={next}
        />
      )}
      {complete && step === 2 && signedIn && hasReviewWords && <ReviewWordsBox week={week} skill={skill} />}
      <AnsweredCount.Provider value={answered}>{after}</AnsweredCount.Provider>
    </div>
  );

  return (
    <div ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }} data-testid={`${skill}-task`} className="flex flex-1 flex-col gap-4">
      <TaskStepper label={skill === 'reading' ? 'Reading steps' : 'Listening steps'} steps={steps} current={step} headingRef={stepHeadingRef} onSelect={changeStep} />
      <div hidden={step !== 0}>{before}</div>
      {skill === 'reading' ? (
        <>
          <div hidden={step !== 1}>{text ? <ReadingPracticeLayout text={text} questions={questionStep} /> : questionStep}</div>
          {afterStep}
        </>
      ) : trial ? (
        // The track stays in place for the transcript in the last step.
        <div hidden={step === 0}>
          <ListeningTrialPlayer trial={trial} dock={dock}>
            <div hidden={step !== 1}>{questionStep}</div>
            {afterStep}
          </ListeningTrialPlayer>
        </div>
      ) : (
        <>
          <div hidden={step !== 1} className="space-y-4">
            {audioUrl ? <audio controls src={audioUrl} className="w-full" /> : <p>Audio coming soon.</p>}
            {questionStep}
          </div>
          {afterStep}
        </>
      )}
      <div className="mt-auto">
        {message && <p role="status" className="text-small">{message}</p>}
      </div>
      <TaskBar
        label={skill === 'reading' ? 'Reading navigation' : 'Listening navigation'}
        back={back}
        next={forward}
        position={`Step ${step + 1} of ${steps.length}`}
        detail={step === 1 ? `Question ${position.index + 1} of ${questions.length}` : null}
        dockRef={trial ? setDock : undefined}
      />
    </div>
  );
}
