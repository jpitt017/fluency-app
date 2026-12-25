'use client';

import { useRef, useState } from 'react';
import { FormBox, SoundSymbolText } from './FeedbackBits';
import { withoutRepeats } from '@/lib/curriculum/feedback-lines.mjs';
import { verdictTextClass } from '@/lib/curriculum/learner-messages.mjs';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { VerdictLabel } from './LearnerFeedback';
import type { OpenAnswerNotice } from '@/lib/curriculum/open-answer.mjs';
import OpenAnswerPanel from './OpenAnswerPanel';
import OptionCards from './OptionCards';
import type { ParticipleItem, ParticipleMark } from '@/lib/curriculum/participle-practice.mjs';

type MarkResponse = ParticipleMark & {
  saved: boolean;
  cardCreated: boolean;
  cardExisting: boolean;
};

const TYPE_LABELS: Record<ParticipleItem['type'], string> = {
  gap: 'Complete the sentence',
  choose: 'Choose the right form',
  fix: 'Fix the sentence',
};

function ParticipleItemCard({
  item,
  week,
  source,
  signedIn,
  canCheckSignedOut,
  sessionNewCards,
  onCardCreated,
  onFinal,
}: {
  item: ParticipleItem;
  week: number | null;
  source: 'grammar' | 'labs';
  signedIn: boolean;
  canCheckSignedOut: boolean;
  sessionNewCards: number;
  onCardCreated: () => void;
  onFinal: () => void;
}) {
  const [answer, setAnswer] = useState('');
  const [result, setResult] = useState<MarkResponse | null>(null);
  /** The last answer has no mark; it did not use a try. */
  const [notice, setNotice] = useState<OpenAnswerNotice | null>(null);
  const [hadNotice, setHadNotice] = useState<'other' | 'done' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const final = Boolean(result?.final);
  const canCheck = (signedIn || canCheckSignedOut) && !busy && !final && answer.trim().length > 0;

  async function check() {
    setError('');
    setBusy(true);
    try {
      const response = await fetch('/api/participle/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base: item.base,
          type: item.type,
          answer: answer.trim(),
          attempt: (result?.tries ?? 0) + 1,
          week,
          source,
          sessionNewCards,
          again: hadNotice !== null,
        }),
      });
      const data = (await response.json().catch(() => null)) as (MarkResponse & { notice?: OpenAnswerNotice; error?: string }) | null;
      if (!response.ok || !data) {
        setError(data?.error || 'We could not check your answer. Please try again.');
        return;
      }
      setNotice(data.notice ?? null);
      if (data.notice) {
        setHadNotice((before) => (data.notice?.done || before === 'done' ? 'done' : 'other'));
        // Done, so the session can end, but the learner may still try again.
        if (data.notice.done) onFinal();
        return;
      }
      setResult({ ...data, withHelp: data.withHelp || (data.correct && hadNotice === 'done') });
      if (data.cardCreated) onCardCreated();
      if (data.final) onFinal();
    } catch {
      setError('We could not check your answer. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  // Say each thing once: the reason can repeat the answer line.
  const notes = withoutRepeats([result?.correct ? null : result?.correctSentence], { reason: result?.reason });

  return (
    <article data-participle-item={item.id} className="space-y-2 rounded-xl bg-stone-50 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-700">{TYPE_LABELS[item.type]}</p>
      <p id={`participle-${item.id}-question`} className="font-medium">{item.prompt}</p>
      {item.type === 'choose' && item.options ? (
        <OptionCards
          name={`participle-${item.id}`}
          labelledBy={`participle-${item.id}-question`}
          options={item.options}
          value={answer}
          onChange={setAnswer}
          disabled={final || busy}
          result={result && !result.retry ? { correct: result.correct, correctAnswer: result.correctAnswer } : null}
        />
      ) : (
        <input
          value={answer}
          maxLength={500}
          aria-label="Your answer"
          disabled={final || busy}
          onChange={(event) => {
            setAnswer(event.target.value);
            setNotice(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && canCheck) void check();
          }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-300 bg-white p-2"
        />
      )}
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          disabled={!canCheck}
          onClick={() => void check()}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        {result && !result.final && (
          <span className="text-sm text-stone-600">Try {result.tries} of {result.maxTries}</span>
        )}
      </div>
      {notice && <div role="status"><OpenAnswerPanel notice={notice} /></div>}
      {result && !notice && (
        <div role="status" data-verdict={result.correct ? 'correct' : 'not-quite'} className={`space-y-1 ${verdictTextClass(result.correct ? 'correct' : 'wrong')}`}>
          {result.retry ? (
            <>
              <p><VerdictLabel verdict="wrong" retry /></p>
              {result.hint && <p className="text-sm">{result.hint}</p>}
            </>
          ) : result.correct ? (
            <>
              <p><VerdictLabel verdict="correct" withHelp={result.withHelp} /></p>
              {notes.reason && <p>{notes.reason}</p>}
              {result.formBox && <FormBox formBox={result.formBox} />}
              {result.sayItNote && <p className="text-sm"><SoundSymbolText text={result.sayItNote} /></p>}
            </>
          ) : (
            <>
              <p><VerdictLabel verdict="wrong" /></p>
              {notes.reason && <p>{notes.reason}</p>}
              {result.correctSentence && (
                <p><span className="font-semibold">Correct: </span>{result.correctSentence}</p>
              )}
              {result.formBox && <FormBox formBox={result.formBox} />}
              {result.sayItNote && <p className="text-sm"><SoundSymbolText text={result.sayItNote} /></p>}
              {result.cardCreated && <p className="text-sm">We added this verb to your Review.</p>}
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-700">{error}</p>
      )}
    </article>
  );
}

/**
 * One short participle session: a grammar "Participle check" (five items,
 * signed-in) or a Labs "Verb forms" round (up to ten, signed-out allowed).
 * Marking is server-side; this component never knows an answer before the
 * check that reveals it.
 */
export default function ParticipleSession({
  items,
  source,
  week = null,
  signedIn,
  allowSignedOut = false,
  onProgressChange,
}: {
  items: ParticipleItem[];
  source: 'grammar' | 'labs';
  week?: number | null;
  signedIn: boolean;
  allowSignedOut?: boolean;
  onProgressChange?: (count: number) => void;
}) {
  const [finalCount, setFinalCount] = useState(0);
  const [newCards, setNewCards] = useState(0);
  const countedFinal = useRef(new Set<string>());
  const finalCountRef = useRef(0);

  if (!items.length) return null;

  return (
    <div className="space-y-3">
      <p className="text-sm text-stone-600" role="status">
        {finalCount} of {items.length} done
      </p>
      {!signedIn && !allowSignedOut && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm">Sign in to check and save your answers.</p>
      )}
      {items.map((item) => (
        <ParticipleItemCard
          key={item.id}
          item={item}
          week={week}
          source={source}
          signedIn={signedIn}
          canCheckSignedOut={allowSignedOut}
          sessionNewCards={newCards}
          onCardCreated={() => setNewCards((count) => count + 1)}
          onFinal={() => {
            if (countedFinal.current.has(item.id)) return;
            countedFinal.current.add(item.id);
            finalCountRef.current += 1;
            setFinalCount(finalCountRef.current);
            onProgressChange?.(finalCountRef.current);
          }}
        />
      ))}
    </div>
  );
}
