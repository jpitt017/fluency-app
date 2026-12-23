'use client';

import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { VerdictLabel } from './LearnerFeedback';
import { useEffect, useState } from 'react';
import { distinctLines } from '@/lib/curriculum/feedback-lines.mjs';
import { useRouter } from 'next/navigation';
import type { LearnerQuestion } from '@/lib/curriculum/learner-week';
import type { SavedInputAnswer, SavedInputAnswers } from '@/lib/curriculum/week-input-types';
import PracticeItemPager from './PracticeItemPager';
import { inputSummary, isInputQuestionResolved, isShortOptionSet, seededOptionRandom, shuffleInputOptions } from '@/lib/curriculum/week-input-ui.mjs';
import { DiffSentence, NextItemButton, TryLabel } from './FeedbackBits';
import { choiceFeedbackText } from '@/lib/curriculum/input-choice-feedback.mjs';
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
  onAnswered: (id: string, correct: boolean) => void;
  onChanged: (id: string) => void;
}) {
  const [answer, setAnswer] = useState(initialAnswer?.answer ?? '');
  const [marked, setMarked] = useState<Marked | null>(initialAnswer ?? null);
  const [tries, setTries] = useState(initialAnswer?.tries ?? 0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [displayOptions] = useState(() => shuffleInputOptions(question.options, seededOptionRandom(question.id)));
  const shortOptions = isShortOptionSet(displayOptions);
  const typed = question.options.length === 0;
  const resolved = isInputQuestionResolved(marked, typed);
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(marked);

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
    <div className="rounded-xl bg-stone-50 p-4">
      <fieldset>
        <legend className="font-medium">
          {index + 1}. {question.question}
        </legend>
        {shortOptions ? (
          // True / False and Yes / No: two large buttons side by side. aria-pressed
          // tells a screen reader which one is chosen; a real button keeps Enter,
          // Space and focus handling for free.
          <div className="mt-3 grid grid-cols-2 gap-3">
            {displayOptions.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={answer === option}
                disabled={busy || finishing || resolved}
                onClick={() => choose(option)}
                className={`min-h-14 rounded-xl border-2 px-3 py-3 text-base font-semibold disabled:opacity-50 ${
                  answer === option
                    ? 'border-indigo-700 bg-indigo-700 text-white'
                    : 'border-stone-300 bg-white text-stone-900'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        ) : question.options.length ? (
          <div className="mt-2 space-y-1">
            {displayOptions.map((option) => (
              <label key={option} className="flex gap-2 text-sm text-stone-700">
                <input
                  type="radio"
                  name={question.id}
                  value={option}
                  checked={answer === option}
                  disabled={busy || finishing || resolved}
                  onChange={() => choose(option)}
                />
                {option}
              </label>
            ))}
          </div>
        ) : (
          <input
            aria-label={`Answer to question ${index + 1}`}
            maxLength={500}
            value={answer}
            disabled={busy || finishing || resolved}
            onChange={(event) => choose(event.target.value)}
            className="mt-2 w-full rounded border border-stone-300 bg-white p-2"
          />
        )}
      </fieldset>
      <div className={`mt-3 ${ACTION_ROW_CLASS}`}>
        <button
          type="button"
          disabled={!signedIn || busy || finishing || resolved || !answer.trim()}
          onClick={check}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        {typed && !resolved && <TryLabel tries={tries + 1} />}
      </div>
      {marked && (
        <div ref={feedbackRef} role="status" data-verdict={marked.correct ? 'correct' : marked.verdict === 'nearly' ? 'nearly' : 'not-quite'} className={`mt-2 space-y-1 rounded-lg border p-3 text-sm ${marked.correct ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
          {!typed ? (
            <div className="space-y-1" data-testid="input-choice-feedback">
              <p><VerdictLabel verdict={marked.correct ? 'correct' : 'wrong'} /></p>
              <p><span className="font-semibold">Correct answer: </span>{marked.correctAnswer || (marked.correct ? marked.answer : '')}</p>
              <p>{choiceFeedbackText(marked)}</p>
              {!marked.correct && <NextItemButton id={question.id} />}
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
              {typed && marked.answer && <p>You wrote: {marked.answer}</p>}
              {typed ? (
                (marked.correctSentence || marked.correctAnswer) && (
                  <p>
                    <span className="font-semibold">Correct: </span>
                    <DiffSentence
                      original={marked.answer ?? ''}
                      corrected={marked.correctSentence || marked.correctAnswer || ''}
                    />
                  </p>
                )
              ) : (
                <>
                  {marked.correctAnswer && (
                    <p><span className="font-semibold">Correct answer: </span>{marked.correctAnswer}</p>
                  )}
                  {marked.correctSentence && <p><span className="font-semibold">Correct: </span>{marked.correctSentence}</p>}
                </>
              )}
              {distinctLines([marked.reason, marked.whyNot]).map((line) => <p key={line}>{line}</p>)}
              {!typed && marked.sourceLine && <p className="text-sm italic text-stone-600">“{marked.sourceLine}”</p>}
              <NextItemButton id={question.id} />
            </div>
          )}
          {marked.addedToReview && (
            <p className="mt-1 text-stone-600">I added this to your Review cards so you can practise it again.</p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-red-700">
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
}: {
  week: number;
  skill: 'reading' | 'listening';
  questions: LearnerQuestion[];
  available: boolean;
  signedIn: boolean;
  initiallyAnswered?: SavedInputAnswers;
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

  const answered = Object.keys(results).length;
  const correct = Object.values(results).filter(Boolean).length;
  const complete = questions.length > 0 && answered === questions.length;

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

  return (
    <div className="space-y-4">
      <PracticeItemPager
        label={skill === 'reading' ? 'Reading' : 'Listening'}
        unit="Question"
        previousLabel="Previous"
        nextLabel="Next"
        items={pages}
        initiallyAnswered={results}
      />
      {answered > 0 && !complete && (
        <p className="text-sm text-stone-600">
          {correct} of {answered} correct so far.
        </p>
      )}
      {complete && (
        <p role="status" className="rounded-xl bg-indigo-50 p-4 text-lg font-semibold text-indigo-950">
          {inputSummary(answered, correct, questions.length)}
        </p>
      )}
      {available && signedIn && complete && (
        <button
          type="button"
          disabled={busy}
          onClick={finish}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Saving…' : 'Finish and save'}
        </button>
      )}
      {available && !signedIn && <p className="text-sm text-stone-600">Sign in to check and save your answers.</p>}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
