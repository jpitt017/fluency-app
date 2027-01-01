'use client';

import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { answersEquivalent } from '@/lib/b1b2/contractions.mjs';
import { computeWordDiff } from '@/lib/b1b2/diff';
import { writingCapitalisationNote } from '@/lib/curriculum/answer-feedback.mjs';
import { sameSentenceWords } from '@/lib/curriculum/week-sentence-copy.mjs';
import { LEARNER_MESSAGES, verdictLabel, verdictTextClass } from '@/lib/curriculum/learner-messages.mjs';
import { useRef, useState } from 'react';
import ReadyBox, { usePageReady } from './ReadyBox';
import { SENTENCE_TEXTAREA_PHONE_ROWS, useAutoGrowTextarea } from './useAutoGrow';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';
import type { SentencePractice, SentenceVersion } from '@/lib/curriculum/week-sentence-practice';
import type { GrammarUseItFeedback } from '@/lib/b1b2/grammar-use-it-feedback';
import type { SentenceFeedback } from '@/lib/b1b2/week-sentence-feedback';

type Guidance = { pattern: string; starters?: string[]; starter?: string };

function Correction({ answer, corrected }: { answer: string; corrected: string }) {
  const tokens = computeWordDiff(answer, corrected);
  if (!tokens.some((token) => token.type !== 'same')) return null;
  return <div className="space-y-1">
    <p className="font-semibold">Your answer → Better</p>
    <p className="leading-7">
      {tokens.map((token, index) => <span key={`${index}:${token.type}:${token.text}`}>
        {index > 0 && ' '}
        {token.type === 'removed'
          ? <del className="rounded bg-stone-200 px-0.5 text-stone-700">{token.text}</del>
          : token.type === 'added'
            ? <mark className="rounded bg-amber-200 px-0.5 text-amber-950">{token.text}</mark>
            : <span>{token.text}</span>}
      </span>)}
    </p>
  </div>;
}

function feedbackLineKey(value: string): string {
  return value.toLocaleLowerCase('en-GB').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function shouldShowStillToFix(grammar: GrammarUseItFeedback): boolean {
  const stillToFix = typeof grammar.stillToFix === 'string' ? grammar.stillToFix.trim() : '';
  if (!stillToFix) return false;
  const visiblePoints = [grammar.target, ...grammar.otherPoints].map(feedbackLineKey).filter(Boolean);
  const stillKey = feedbackLineKey(stillToFix);
  if (visiblePoints.includes(stillKey)) return false;
  const joinedVisible = feedbackLineKey([grammar.target, ...grammar.otherPoints].join(' '));
  return !joinedVisible || stillKey !== joinedVisible;
}

function Feedback({ version, rewrite }: { version: SentenceVersion; rewrite: boolean }) {
  const feedback = version.feedback;
  const corrected = typeof feedback.corrected === 'string' ? feedback.corrected : '';
  const hasCorrection = Boolean(corrected.trim()) && !answersEquivalent(version.answer, corrected);
  const note = ('note' in feedback ? feedback.note : null) ?? writingCapitalisationNote(version.answer);

  if ('target' in feedback) {
    const grammar = feedback as GrammarUseItFeedback;
    const verdict = grammar.verdict ?? (version.onTarget ? 'correct' : 'nearly');
    return <div data-verdict={verdict} className={`space-y-1 rounded-lg border border-stone-200 bg-white p-3 text-sm ${verdictTextClass(verdict)}`}>
      <p className="font-semibold">{verdictLabel(verdict)}</p>
      <p><strong>{grammar.mainPointKind === 'meaning' ? 'Meaning: ' : "This week's grammar: "}</strong>{grammar.target}</p>
      {grammar.otherPoints.length > 0 && <ul className="list-disc pl-5">
        {grammar.otherPoints.slice(0, 2).map((point, index) => <li key={`${index}:${point}`}>{point}</li>)}
      </ul>}
      {grammar.also && <p>{grammar.also}</p>}
      {rewrite && <>
        <p><strong>What improved: </strong>{grammar.improved}</p>
        {shouldShowStillToFix(grammar) && <p><strong>Still to fix: </strong>{grammar.stillToFix}</p>}
      </>}
      {hasCorrection
        ? <Correction answer={version.answer} corrected={corrected} />
        : verdict === 'correct' && <p>Your sentence is correct.</p>}
      {grammar.example && <p><strong>One good answer: </strong>{grammar.example}</p>}
      {note && <p className="text-sm text-stone-600">{note}</p>}
    </div>;
  }

  const sentence = feedback as SentenceFeedback;
  const verdict = sentence.verdict ?? (version.onTarget ? 'correct' : 'nearly');
  const correct = verdict === 'correct';
  return <div data-verdict={verdict} className={`space-y-1 rounded-lg border border-stone-200 bg-white p-3 text-sm ${verdictTextClass(verdict)}`}>
    <p className="font-semibold">{verdictLabel(verdict)}</p>
    {correct ? <p>Your sentence is correct.</p> : <>
      {sentence.good && <p>{sentence.good}</p>}
      {hasCorrection && <Correction answer={version.answer} corrected={corrected} />}
      {sentence.tip && <p>{sentence.tip}</p>}
      {sentence.example && <p><strong>One good answer: </strong>{sentence.example}</p>}
    </>}
    {note && <p className="text-sm text-stone-600">{note}</p>}
  </div>;
}

/** The personal writing items: examples and checks are revealed deliberately. */
export default function PersonalSentenceBox({
  week, id, prompt, kind, guidance, signedIn, initial, initialAnswer, onChecked,
}: {
  week: number;
  id: string;
  prompt: string;
  kind: 'grammar-use-it' | 'vocabulary-sentence';
  guidance: Guidance;
  signedIn: boolean;
  initial?: SentencePractice;
  /** A pre-feature answer remains available, but does not spend the new checks. */
  initialAnswer?: string;
  onChecked?: (onTarget: boolean, answer: string) => void;
}) {
  const [saved, setSaved] = useState<SentencePractice>(initial ?? { first: null, second: null, draft: null });
  const [editing, setEditing] = useState(!initial?.first || Boolean(initial.draft && !initial.second));
  const [answer, setAnswer] = useState(initial?.draft ?? initial?.first?.answer ?? initialAnswer ?? '');
  const [examples, setExamples] = useState<string[]>([]);
  const [showStarters, setShowStarters] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exampleBusy, setExampleBusy] = useState(false);
  const [error, setError] = useState('');
  const [exampleError, setExampleError] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [addedToReview, setAddedToReview] = useState(false);
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(saved, Boolean(saved.first));
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const ready = usePageReady();
  // "Use it" asks for 2–3 sentences: four lines on a phone, growing as the
  // learner writes. The authored `rows` still applies on a wider screen.
  useAutoGrowTextarea(inputRef, answer, {
    minRows: kind === 'grammar-use-it' ? SENTENCE_TEXTAREA_PHONE_ROWS : 3,
  });
  const inputId = `sentence-${id}`;
  const maxExamples = kind === 'vocabulary-sentence' ? 2 : 1;
  const version = saved.first ? 2 : 1;

  function focusBox() {
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function insertStarter(starter: string) {
    const position = inputRef.current?.selectionStart ?? answer.length;
    const before = answer.slice(0, position);
    const after = answer.slice(position);
    const separator = before && !/\s$/.test(before) ? ' ' : '';
    // Insert rather than replace so a learner's existing draft is never lost.
    setAnswer(`${before}${separator}${starter}${after}`);
    setCopyMessage('');
    focusBox();
  }

  async function showExample() {
    setExampleBusy(true);
    setExampleError('');
    try {
      const params = new URLSearchParams({ week: String(week), id, number: String(examples.length + 1) });
      const response = await fetch(`/api/week/sentence/example?${params}`);
      const data = await response.json() as { example?: string; error?: string };
      // A closed week stays closed, so "try again" would be the wrong advice.
      if (response.status === 403 && data.error) {
        setExampleError(data.error);
        return;
      }
      if (!response.ok || typeof data.example !== 'string') throw new Error('Example unavailable');
      setExamples((previous) => [...previous, data.example!]);
    } catch {
      setExampleError('We could not show the example. Please try again.');
    } finally {
      setExampleBusy(false);
    }
  }

  async function check() {
    setError('');
    setCopyMessage('');
    // The server checks this too, before it counts the check.
    if (saved.first && sameSentenceWords(saved.first.answer, answer)) {
      setCopyMessage(LEARNER_MESSAGES.answerNotChanged);
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/week/sentence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, id, answer, version }),
      });
      const data = await response.json() as {
        error?: string; copiedExample?: boolean; message?: string;
        first?: SentenceVersion; second?: SentenceVersion | null;
        onTarget?: boolean; addedToReview?: boolean;
      };
      // The route explains what a learner can act on: the sentence count the
      // task asks for, an unfinished starter, a check already used, or a draft
      // that copies the example. Only a reply with no explanation of its own —
      // a transport failure or an unexpected outage — falls back to the
      // generic save message.
      const explanation = typeof data.error === 'string' ? data.error.trim() : '';
      if (!response.ok) {
        if (!explanation) console.error('[sentence] check failed:', response.status);
        setError(explanation || LEARNER_MESSAGES.saveFailed);
        return;
      }
      if (data.copiedExample) {
        setCopyMessage(data.message || 'Try to use your own ideas for this task.');
        return;
      }
      if (!data.first || typeof data.onTarget !== 'boolean') {
        console.error('[sentence] check returned an unexpected body:', JSON.stringify(data).slice(0, 200));
        setError(explanation || LEARNER_MESSAGES.saveFailed);
        return;
      }
      requestFeedbackScroll();
      setSaved({ first: data.first, second: data.second ?? null, draft: null });
      setAddedToReview(Boolean(data.addedToReview));
      setEditing(false);
      onChecked?.(data.onTarget, answer);
    } catch {
      setError(LEARNER_MESSAGES.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  function improve() {
    setAnswer(saved.draft ?? saved.first?.answer ?? '');
    setEditing(true);
    setError('');
    setAddedToReview(false);
    focusBox();
  }

  return <div className="space-y-3 rounded-xl bg-stone-50 p-4">
    <p id={`${inputId}-prompt`} className="font-medium">{prompt}</p>
    <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm">
      <strong>Pattern: </strong>{guidance.pattern}
    </div>
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={showExample} disabled={exampleBusy || examples.length >= maxExamples}
        className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800 disabled:opacity-50">
        {exampleBusy ? 'Loading…' : 'Show an example'}
      </button>
      {editing && <button type="button" onClick={() => kind === 'vocabulary-sentence' && guidance.starter
        ? insertStarter(guidance.starter) : setShowStarters((value) => !value)}
        aria-expanded={kind === 'grammar-use-it' ? showStarters : undefined}
        className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-800">
        Help me start
      </button>}
    </div>
    {examples.map((example, index) => <p key={`${index}:${example}`} className="rounded-lg bg-white p-3 text-sm">
      <strong>Example {index + 1}: </strong>{example}
    </p>)}
    {exampleError && <p role="alert" className="text-sm text-red-700">{exampleError}</p>}
    {showStarters && editing && guidance.starters && <div className="space-y-2 text-sm">
      <p>Choose a start, then add your own ideas:</p>
      <div className="flex flex-wrap gap-2">
        {guidance.starters.map((starter) => <button type="button" key={starter} onClick={() => insertStarter(starter)}
          className="min-h-11 rounded-lg border border-stone-300 bg-white px-3 py-2 text-left text-indigo-800">{starter}</button>)}
      </div>
    </div>}

    {saved.first && <section ref={saved.second ? undefined : feedbackRef} aria-label="Your first version" className="space-y-2">
      <p className="text-sm"><strong>Your first version: </strong>{saved.first.answer}</p>
      <Feedback version={saved.first} rewrite={false} />
    </section>}
    {saved.second && <section ref={feedbackRef} aria-label="Your second version" className="space-y-2">
      <p className="text-sm"><strong>Your second version: </strong>{saved.second.answer}</p>
      <Feedback version={saved.second} rewrite={kind === 'grammar-use-it'} />
    </section>}
    {addedToReview && <p className="text-sm text-stone-600">I added this to your Review cards so you can practise it again.</p>}

    {editing && !saved.second && <>
      <label htmlFor={inputId} className="block text-sm font-medium">
        {saved.first ? 'Write your improved version' : 'Your answer'}
      </label>
      <ReadyBox value={answer} className="min-h-24 w-full rounded-lg border border-stone-300 bg-white p-2 text-base leading-6 sm:text-sm">
        <textarea id={inputId} ref={inputRef} value={answer} rows={kind === 'grammar-use-it' ? 3 : 2}
          maxLength={kind === 'grammar-use-it' ? 600 : 500} disabled={busy}
          aria-describedby={`${inputId}-prompt ${inputId}-help`}
          onChange={(event) => { setAnswer(event.target.value); setCopyMessage(''); }}
          className="w-full rounded-lg border border-stone-300 bg-white p-2 text-base leading-6 sm:text-sm" placeholder="Write your answer here." />
      </ReadyBox>
      <p id={`${inputId}-help`} className="text-sm text-stone-600">
        Write your response and press Check. The app will give you feedback.{' '}
        {kind === 'vocabulary-sentence' ? 'Write about your own life.' : ''}
      </p>
      <button type="button" disabled={!ready || !signedIn || busy || !answer.trim()} onClick={check}
        className={ACTION_BUTTON_CLASS}>
        {busy ? 'Checking…' : 'Check'}
      </button>
    </>}
    {saved.first && !saved.second && !editing && <button type="button" onClick={improve}
      className={ACTION_BUTTON_CLASS}>
      {kind === 'grammar-use-it' ? 'Improve it' : LEARNER_MESSAGES.tryAgain}
    </button>}
    {saved.second && <p className="text-sm text-stone-600">You have checked this item twice.</p>}
    {copyMessage && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{copyMessage}</p>}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
