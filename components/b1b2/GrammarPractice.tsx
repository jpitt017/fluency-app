'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import type { LearnerGrammar, LearnerGrammarItem, LearnerGrammarStep } from '@/lib/curriculum/learner-grammar';
import { visibleItems } from '@/lib/curriculum/grammar-branch.mjs';
import {
  createGrammarPositionStore,
  grammarPositionItem,
  grammarPositionKey,
  parseGrammarPosition,
} from '@/lib/curriculum/grammar-practice-position.mjs';
import {
  canFinish as canFinishRule,
  finishHint,
  missedInStep,
  missingItemsByStep,
  nextTaskAfter,
  practiceCounts,
  resumeStep,
  summarySentence,
} from '@/lib/curriculum/week-practice.mjs';
import type { FixSavedAnswer, PracticeProgress, SavedAnswer } from '@/lib/curriculum/week-practice-progress';
import type { SentencePractice, SentencePracticeByItem } from '@/lib/curriculum/week-sentence-practice';
import SentenceBox from './SentenceBox';
import PersonalSentenceBox from './PersonalSentenceBox';
import PracticeItemPager from './PracticeItemPager';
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
import { useFeedbackScroll } from './useFeedbackScroll';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { usePendingChecks } from './usePendingChecks';
import { ContractionText, DiffSentence, FormBox, NextItemButton, SayItBox } from './FeedbackBits';
import { LEARNER_MESSAGES, verdictTextClass } from '@/lib/curriculum/learner-messages.mjs';
import { VerdictLabel } from './LearnerFeedback';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';
import ParticipleSession from './ParticipleSession';
import type { ParticipleItem } from '@/lib/curriculum/participle-practice.mjs';

type Marked = {
  correct: boolean;
  nearly?: boolean;
  reason: string | null;
  verdict?: 'correct' | 'nearly' | 'wrong' | 'retry';
  retry?: boolean;
  tries?: number;
  maxTries?: number;
  withHelp?: boolean;
  answer?: string;
  answerSentence?: string | null;
  correctAnswer?: string | null;
  correctSentence?: string | null;
  whyNot?: string | null;
  missingWord?: string | null;
  extraWord?: string | null;
  hint?: string | null;
  formBox?: PerfectFormBox | null;
};

const NO_ANSWERS: Record<string, SavedAnswer> = {};

function remembersItems(title: LearnerGrammarStep['title']): title is 'Practise' | 'Fix it' {
  return title === 'Practise' || title === 'Fix it';
}

function ProgressBar({ current, total, title, headingRef }: {
  current: number; total: number; title: string; headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const percent = Math.round((current / total) * 100);
  return (
    <div className="space-y-1">
      <h3 ref={headingRef} tabIndex={-1} data-practice-step-heading className="text-sm font-medium text-stone-700">
        Step {current} of {total}: {title}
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

function Item({
  item,
  week,
  signedIn,
  saved,
  personal,
  largeOptions = false,
  finishing = false,
  onMarked,
  onCheckingChange,
}: {
  item: LearnerGrammarItem;
  week: number;
  signedIn: boolean;
  /** The saved answer from the server, when there is one. */
  saved?: SavedAnswer;
  personal?: SentencePractice;
  largeOptions?: boolean;
  finishing?: boolean;
  onMarked: (id: string, saved: SavedAnswer) => void;
  onCheckingChange?: (id: string, checking: boolean) => void;
}) {
  const [answer, setAnswer] = useState<string[]>(() => {
    const blanks = Array(Math.max(1, item.blankCount)).fill('');
    if (!saved) return blanks;
    // A multi-blank answer is stored as one string joined by an ellipsis, the
    // same way a multiple-choice option writes it ("Have ... lived").
    if (item.blankCount > 1) {
      const parts = saved.answer.split(/\s*\.{3}\s*/);
      return blanks.map((value, index) => parts[index] ?? value);
    }
    return [saved.answer];
  });
  const [marked, setMarked] = useState<Marked | null>(() => {
    if (!saved) return null;
    // Fixed answers retain saved feedback; gap-fill Complete items restore a
    // pending first-try retry without revealing the key. AI-marked Rewrite/Use it
    // boxes have their own two-try flow in SentenceBox and PersonalSentenceBox.
    if (saved.retry) return { ...saved, verdict: 'retry', retry: true };
    if (saved.correct) return { ...saved, verdict: 'correct' };
    return { ...saved, verdict: 'wrong' };
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();

  // After Check, scroll the feedback/verdict into view so a phone learner sees
  // it without scrolling. Do not jump when it is already visible.
  useEffect(() => {
    if (marked) scrollFeedbackIntoView(feedbackRef);
  }, [marked, scrollFeedbackIntoView]);

  // Personal Use it writing has its own guidance and two saved versions.
  // Fix it rewrites keep their existing sentence box and marking.
  if (item.step === 'Use it' && item.useItSupport) {
    return <PersonalSentenceBox
      week={week} id={item.id} prompt={item.prompt} kind="grammar-use-it" guidance={item.useItSupport}
      signedIn={signedIn} initial={personal} initialAnswer={saved?.answer}
      onChecked={(onTarget, answer) => onMarked(item.id, { answer, correct: onTarget, reason: null })}
    />;
  }
  if (item.needsAi) {
    return (
      <SentenceBox
        week={week}
        id={item.id}
        prompt={item.prompt}
        signedIn={signedIn}
        rows={item.step === 'Use it' ? 3 : 2}
        initialAnswer={saved?.answer}
        initialTries={saved?.tries ?? 0}
        freezeWhileChecking={largeOptions}
        sayIt={item.sayIt}
        onChecked={(onTarget, answer, feedback) => {
          setSavedAt(true);
          onMarked(item.id, {
            answer,
            correct: onTarget,
            reason: feedback?.reason ?? null,
            tries: feedback?.tries,
            withHelp: feedback?.withHelp,
            correctAnswer: feedback?.corrected ?? null,
            correctSentence: feedback?.corrected ?? null,
            answerSentence: feedback?.answer ?? null,
            whyNot: feedback?.whyNot ?? null,
          });
        }}
      />
    );
  }

  const isChoice = item.options.length > 0;
  const shownAnswer = marked?.answer ?? saved?.answer ?? (item.blankCount > 1 ? answer.join(' ... ') : answer[0]);

  async function check() {
    setError('');
    setBusy(true);
    onCheckingChange?.(item.id, true);
    setSavedAt(false);
    try {
      const value = item.blankCount > 1 && !isChoice ? answer : answer[0];
      const response = await fetch('/api/week/grammar/mark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, id: item.id, answer: value }),
      });
      const data = (await response.json()) as Marked & { error?: string };
      if (!response.ok) {
        console.error('[grammar] check failed:', data.error ?? response.status);
        setError(LEARNER_MESSAGES.saveFailed);
        return;
      }
      setMarked(data);
      setSavedAt(true);
      onMarked(item.id, {
        answer: Array.isArray(value) ? value.join(' ... ') : value,
        correct: data.correct,
        reason: data.reason,
        tries: data.tries,
        retry: data.retry,
        withHelp: data.withHelp,
        correctAnswer: data.correctAnswer,
        correctSentence: data.correctSentence,
        answerSentence: data.answerSentence,
        whyNot: data.whyNot,
        hint: data.hint,
      });
    } catch (err) {
      console.error('[grammar] check failed:', err);
      setError(LEARNER_MESSAGES.saveFailed);
    } finally {
      setBusy(false);
      onCheckingChange?.(item.id, false);
    }
  }

  const correctText = marked?.correctSentence || marked?.correctAnswer || null;
  const typed = !isChoice;
  // A checked fixed-choice item is final — the first Check ends the item.
  // Only typed gap-fill and fix-it repairs keep the two-try flow.
  const resolved = Boolean(marked && !marked.retry);

  return (
    <div id={`practice-item-${item.id}`} tabIndex={-1} className="scroll-mt-20 space-y-2 rounded-xl bg-stone-50 p-4">
      <p id={`${item.id}-prompt`} className="font-medium">
        <ContractionText text={item.prompt} sayIt={item.sayIt} />
      </p>
      {isChoice ? (
        <div
          role={largeOptions ? 'radiogroup' : undefined}
          aria-labelledby={largeOptions ? `${item.id}-prompt` : undefined}
          className={largeOptions ? 'space-y-2' : 'space-y-1'}
        >
          {item.options.map((option) => (
            <label key={option} className={largeOptions
              ? `flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 text-base focus-within:ring-2 focus-within:ring-indigo-600 ${answer[0] === option ? 'border-indigo-600 bg-indigo-50' : 'border-stone-300 bg-white'}`
              : 'flex items-center gap-2 text-sm'}>
              <input
                type="radio"
                name={`${item.id}-options`}
                checked={answer[0] === option}
                disabled={busy || resolved}
                onChange={() => {
                  setAnswer([option]);
                  setMarked(null);
                  setSavedAt(false);
                }}
              />
              <ContractionText text={option} sayIt={item.sayIt} />
            </label>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {answer.map((value, index) => (
            <input
              key={index}
              value={value}
              maxLength={500}
              aria-label={item.blankCount > 1 ? `Blank ${index + 1}` : 'Your answer'}
              aria-describedby={largeOptions ? `${item.id}-prompt` : undefined}
              disabled={(largeOptions && busy) || resolved}
              onChange={(event) => {
                const next = [...answer];
                next[index] = event.target.value;
                setAnswer(next);
                setMarked(null);
                setSavedAt(false);
              }}
              className="min-w-40 flex-1 rounded-lg border border-stone-300 bg-white p-2"
            />
          ))}
        </div>
      )}
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          disabled={!signedIn || busy || finishing || resolved || answer.every((part) => !part.trim())}
          onClick={check}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        <SavedTick saved={savedAt} error={error || undefined} saving={busy} />
      </div>
      {marked && (
        <div
          ref={feedbackRef}
          role="status"
          aria-live="polite"
          data-verdict={marked.correct ? 'correct' : marked.nearly ? 'nearly' : 'not-quite'}
          className={verdictTextClass(marked.correct ? 'correct' : marked.nearly ? 'nearly' : 'wrong')}
        >
          {marked.retry ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="retry" retry /></p>
              {marked.hint && <p className="text-sm">{marked.hint}</p>}
            </div>
          ) : marked.correct ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="correct" withHelp={marked.withHelp} /></p>
              {marked.reason && <p>{marked.reason}</p>}
              {typed && correctText && <p>Full sentence: {correctText}</p>}
              {marked.formBox && <FormBox formBox={marked.formBox} />}
            </div>
          ) : (
            <div className="space-y-1">
              <p>
                <VerdictLabel verdict={marked.nearly ? 'nearly' : 'wrong'} />{' '}
                {marked.missingWord && <>You missed one word: <strong>{marked.missingWord}</strong>.</>}
                {marked.extraWord && <>You added one word: <strong>{marked.extraWord}</strong>.</>}
              </p>
              {typed && shownAnswer && <p>You wrote: {marked.answerSentence || shownAnswer}</p>}
              {correctText && (
                <p>
                  <span className="font-semibold">Correct: </span>
                  <DiffSentence original={marked.answerSentence || shownAnswer || ''} corrected={correctText} />
                </p>
              )}
              {marked.reason && <p>{marked.reason}</p>}
              {marked.whyNot && <p>{marked.whyNot}</p>}
              {marked.formBox && <FormBox formBox={marked.formBox} />}
              <NextItemButton id={item.id} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function GrammarPractice({
  grammar,
  week,
  signedIn,
  userId,
  progress,
  sentencePractice,
  hasVocabulary,
  participleItems,
}: {
  grammar: LearnerGrammar;
  week: number;
  signedIn: boolean;
  /** Used only to keep browser navigation positions separate between learners. */
  userId: string | null;
  /** What the server has saved for this learner, so a reload restores their marks. */
  progress?: PracticeProgress | null;
  sentencePractice?: SentencePracticeByItem;
  hasVocabulary?: boolean;
  participleItems?: ParticipleItem[] | null;
}) {
  const router = useRouter();
  const steps = grammar.steps;
  const [participleCount, setParticipleCount] = useState(0);
  const [showVerbForms, setShowVerbForms] = useState(false);
  const hasVerbForms = Boolean(participleItems?.length);
  const restored = useMemo<Record<string, boolean>>(() => {
    const results: Record<string, boolean> = {};
    for (const [id, saved] of Object.entries(progress?.answers ?? {})) {
      if (!saved.retry) results[id] = saved.correct;
    }
    return results;
  }, [progress]);
  // Without a browser position (first visit, another device, or blocked
  // storage), retain the server's first-unanswered-step fallback.
  const initialAnswers = progress?.answers ?? NO_ANSWERS;
  const fallbackIndex = Math.min(progress?.step ?? resumeStep(steps, restored), Math.max(0, steps.length - 1));
  const positionStore = useMemo(() => createGrammarPositionStore(grammarPositionKey(week, userId)), [week, userId]);
  const position = parseGrammarPosition(useSyncExternalStore(
    positionStore.subscribe, positionStore.getSnapshot, positionStore.getServerSnapshot,
  ));
  const rememberedIndex = position ? steps.findIndex((step) => step.title === position.step) : -1;
  const index = rememberedIndex >= 0 ? rememberedIndex : fallbackIndex;
  const [results, setResults] = useState<Record<string, boolean>>(restored);
  // Preserve checked answers when a learner goes back to an earlier step.
  const [savedAnswers, setSavedAnswers] = useState<Record<string, SavedAnswer>>(initialAnswers);
  const [fixAnswers, setFixAnswers] = useState<Record<string, FixSavedAnswer>>(progress?.fixAnswers ?? {});
  const [fixOpen, setFixOpen] = useState(false);
  const [summary, setSummary] = useState(progress?.summary ?? null);
  const { sectionRef, stepHeadingRef, focusStep } = usePracticeNavigation();
  const examplesRef = useRef<HTMLParagraphElement>(null);
  const { checking, setChecking } = usePendingChecks();
  const [busy, setBusy] = useState(false);
  const [finishError, setFinishError] = useState('');
  const [stepLastItem, setStepLastItem] = useState<Record<number, boolean>>({});
  const [missedNote, setMissedNote] = useState<{ stepIndex: number; items: { id: string; number: number }[] } | null>(null);
  const current: LearnerGrammarStep = steps[Math.min(index, steps.length - 1)];

  const handleStepPositionChange = useCallback((stepIndex: number, isLast: boolean) => {
    setStepLastItem((prev) => (prev[stepIndex] === isLast ? prev : { ...prev, [stepIndex]: isLast }));
  }, []);

  // If saved answers initially open a paged step, record the visible item even
  // before the learner moves. Otherwise checking that item and reloading would
  // advance to the next unanswered one instead of restoring the position.
  // Read the store again inside the effect: hydration may just have discovered
  // a browser position that was not available to the server render.
  useEffect(() => {
    const initialStep = steps[fallbackIndex];
    if (!initialStep || !remembersItems(initialStep.title)) return;
    const existing = parseGrammarPosition(positionStore.getSnapshot());
    if (existing && steps.some((step) => step.title === existing.step)) return;
    const shown = visibleItems(initialStep, steps, restored) as LearnerGrammarItem[];
    const itemId = grammarPositionItem(initialStep.items, shown, initialAnswers, undefined);
    if (!itemId) return;
    positionStore.update((latest) => {
      if (latest && steps.some((step) => step.title === latest.step)) return latest;
      return { step: initialStep.title, items: { [initialStep.title]: itemId } };
    });
  }, [fallbackIndex, initialAnswers, positionStore, restored, steps]);

  const allItems = useMemo(
    () => steps.flatMap((step) => step.items),
    [steps],
  );
  // The plan's optional/counted flags, matching week-practice-plan.ts.
  const planned = useMemo(
    () =>
      allItems.map((item) => ({
        id: item.id,
        optional: item.needsAi || item.target === 'Extra',
        counted: !item.needsAi && item.target !== 'Extra',
      })),
    [allItems],
  );
  const stepPlans = useMemo(
    () =>
      steps.map((step) => ({
        title: step.title,
        items: step.items.map((item) => ({
          id: item.id,
          optional: item.needsAi || item.target === 'Extra',
        })),
      })),
    [steps],
  );
  const liveCounts = useMemo(() => practiceCounts(planned, results), [planned, results]);
  const missingSteps = useMemo(() => missingItemsByStep(stepPlans, results), [stepPlans, results]);
  const remainingCount = useMemo(
    () => missingSteps.reduce((sum, group) => sum + group.items.length, 0),
    [missingSteps],
  );
  const mistakeItems = useMemo<FixMistakeItem[]>(() => {
    const list: FixMistakeItem[] = [];
    for (const step of steps) {
      for (const item of step.items) {
        if (item.needsAi || item.target === 'Extra') continue;
        if (results[item.id] !== false) continue;
        if (item.options.length > 0) {
          list.push({
            id: item.id,
            kind: 'choice',
            stepTitle: step.title,
            prompt: item.prompt,
            options: item.options,
          });
        } else if (item.blankCount > 1) {
          list.push({
            id: item.id,
            kind: 'multi-gap',
            stepTitle: step.title,
            prompt: item.prompt,
            blanks: item.blankCount,
          });
        } else {
          list.push({
            id: item.id,
            kind: 'text',
            stepTitle: step.title,
            prompt: item.prompt,
          });
        }
      }
    }
    return list;
  }, [steps, results]);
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
      sentence: summarySentence({ ...liveCounts, skill: 'grammar', reviewReady }),
    };
  }, [summary, liveCounts]);

  const currentShown = useMemo(
    () => visibleItems(current, steps, results) as LearnerGrammarItem[],
    [current, steps, results],
  );
  const currentPaged = current.title === 'Practise' || current.title === 'Fix it' || current.title === 'Remember';
  const showNextStepButton = !currentPaged || stepLastItem[index] === true;
  const lastStep = index === steps.length - 1;
  const next = nextTaskAfter('grammar', { hasVocabulary });

  async function finish() {
    setBusy(true);
    setFinishError('');
    try {
      const response = await fetch('/api/week/practice/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ week, skill: 'grammar' }),
      });
      const data = (await response.json()) as {
        error?: string;
        summary?: PracticeSummary;
      };
      if (!response.ok || !data.summary) {
        console.error('[grammar] finish failed:', data.error ?? response.status);
        setFinishError(LEARNER_MESSAGES.saveFailed);
        return;
      }
      setSummary({ ...data.summary, next: hasVocabulary ? 'vocabulary' : 'reading' });
      router.refresh();
    } catch (err) {
      console.error('[grammar] finish failed:', err);
      setFinishError(LEARNER_MESSAGES.saveFailed);
    } finally {
      setBusy(false);
      focusStep();
    }
  }

  function goToNextTask() {
    focusNextTask(next.href.replace('#', ''));
  }

  function changeStep(nextIndex: number, target?: RefObject<HTMLElement | null>) {
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIndex));
    const nextStep = steps[clamped];
    if (!nextStep) return;
    setMissedNote(null);
    positionStore.update((previous) => {
      const items = { ...previous?.items };
      if (remembersItems(nextStep.title)) {
        const shown = visibleItems(nextStep, steps, results) as LearnerGrammarItem[];
        const itemId = grammarPositionItem(nextStep.items, shown, initialAnswers, items[nextStep.title]);
        if (itemId) items[nextStep.title] = itemId;
      }
      return { step: nextStep.title, items };
    });
    focusStep(target);
  }

  function jumpToItem(stepIndex: number, itemId: string) {
    setMissedNote(null);
    const targetStep = steps[stepIndex];
    if (!targetStep) return;
    const isPaged = targetStep.title === 'Practise' || targetStep.title === 'Fix it' || targetStep.title === 'Remember';
    positionStore.update((previous) => ({
      step: targetStep.title,
      items: isPaged ? { ...previous?.items, [targetStep.title]: itemId } : { ...previous?.items },
    }));
    if (stepIndex !== index) focusStep();
    requestAnimationFrame(() => {
      if (isPaged) {
        window.dispatchEvent(new CustomEvent('practice:select-item', { detail: { id: itemId, focus: true } }));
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
    const requiredForStep = currentShown.map((item) => ({
      id: item.id,
      optional: item.needsAi || item.target === 'Extra',
    }));
    const missed = missedInStep(requiredForStep, results);
    if (missed.length) {
      setMissedNote({ stepIndex: index, items: missed });
      return;
    }
    changeStep(index + 1);
  }

  const stepMenuItems = useMemo<{ title: string; complete: boolean }[]>(() => {
    const menu: { title: string; complete: boolean }[] = steps.map((step) => {
      const required = step.items.filter((item) => !item.needsAi && item.target !== 'Extra');
      const complete = required.length > 0 && required.every((item) => typeof results[item.id] === 'boolean');
      return { title: step.title, complete };
    });
    if (hasVerbForms) menu.push({ title: 'Verb forms', complete: participleCount === participleItems!.length });
    return menu;
  }, [steps, results, hasVerbForms, participleCount, participleItems]);

  return (
    <section data-testid="grammar-practice" ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }} className="scroll-mt-20 space-y-4">
      <PracticeStepMenu
        label="Grammar steps"
        steps={stepMenuItems}
        currentStep={showVerbForms ? steps.length : index}
        onSelectStep={(stepIdx) => {
          if (hasVerbForms && stepIdx === steps.length) setShowVerbForms(true);
          else { setShowVerbForms(false); changeStep(stepIdx); }
        }}
      />
      <ProgressBar current={showVerbForms ? steps.length + 1 : current.number} total={steps.length + Number(hasVerbForms)} title={showVerbForms ? 'Verb forms' : current.title} headingRef={stepHeadingRef} />
      <p className="text-sm text-stone-600">{showVerbForms ? 'Practise past participles in short sentences. Mistakes come back in your Review.' : current.instruction}</p>
      {finishError && <p role="alert" className="text-sm text-red-700">{finishError}</p>}
      {displayedSummary && (
        <div className="space-y-3">
          <FinishSummary
            title="Grammar practice finished"
            skill="grammar"
            summary={displayedSummary}
            nextLabel={next.label}
            nextHref={next.href}
            mistakesCount={mistakeItems.length}
            unfixedCount={unfixedCount}
            onOpenFix={() => setFixOpen((open) => !open)}
            onRevisit={() => changeStep(0, examplesRef)}
            onNext={goToNextTask}
          />
          {missingSteps.length > 0 && (
            <MissingQuestionsList
              skill="grammar"
              missingSteps={missingSteps}
              remaining={remainingCount}
              onGoToMissing={(stepIdx, itemId) => jumpToItem(stepIdx, itemId)}
            />
          )}
          {fixOpen && mistakeItems.length > 0 && (
            <FixMistakesPanel
              week={week}
              skill="grammar"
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
      {current.title === 'See it' && (
        <div className="space-y-3">
          <p ref={examplesRef} id="grammar-examples" tabIndex={-1} className="scroll-mt-20 whitespace-pre-line rounded-xl bg-indigo-50 p-4 text-sm leading-7">{grammar.notice}</p>
          <SayItBox entries={grammar.sayIt} />
        </div>
      )}
      {current.title === 'Use it' && grammar.useItModel && (
        <div className="rounded-xl bg-indigo-50 p-4 text-sm leading-7">
          <p className="font-semibold">An example by an imaginary learner</p>
          <p>{grammar.useItModel}</p>
        </div>
      )}
      {!signedIn && !showVerbForms && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm">Sign in to check and save your answers.</p>
      )}
      {hasVerbForms && <section aria-label="Verb forms" hidden={!showVerbForms} className="space-y-3"><ParticipleSession items={participleItems!} source="grammar" week={week} signedIn={signedIn} onProgressChange={setParticipleCount} /></section>}
      {steps.map((step, stepIndex) => {
        // The same adaptive rules and restored results decide which questions
        // exist before the pager counts or displays them.
        const shown = visibleItems(step, steps, results) as LearnerGrammarItem[];
        const paged = step.title === 'Practise' || step.title === 'Fix it' || step.title === 'Remember';
        const pages = (paged ? step.items : shown).map((item) => ({
          id: item.id,
          content: <Item
            key={item.id}
            item={item}
            week={week}
            signedIn={signedIn}
            saved={savedAnswers[item.id]}
            personal={sentencePractice?.[item.id]}
            largeOptions={paged}
            finishing={!item.needsAi && item.target !== 'Extra' && busy}
            onCheckingChange={!item.needsAi && item.target !== 'Extra' ? setChecking : undefined}
            onMarked={(id, saved) => {
              setResults((prev) => {
                const next = { ...prev };
                if (saved.retry) delete next[id];
                else next[id] = saved.correct;
                return next;
              });
              setSavedAnswers((prev) => ({ ...prev, [id]: saved }));
              if (!saved.retry) {
                setMissedNote((prev) => (prev && prev.stepIndex === stepIndex
                  ? (() => {
                      const remaining = prev.items.filter((entry) => entry.id !== id);
                      return remaining.length ? { ...prev, items: remaining } : null;
                    })()
                  : prev));
              }
              if (!saved.retry && !item.needsAi && item.target !== 'Extra') {
                setSummary((prev) => prev ? { ...prev, scoreNeedsRefresh: true } : prev);
              }
            }}
          />,
        }));
        // Keep each step mounted while another is open: unchecked drafts,
        // pending checks and feedback survive step navigation as well.
        if (paged) {
          const rememberedTitle = remembersItems(step.title) ? step.title : null;
          const selectedItemId = rememberedTitle
            ? grammarPositionItem(step.items, shown, initialAnswers, position?.items[rememberedTitle])
            : undefined;
          return <div
            key={step.number}
            hidden={showVerbForms || stepIndex !== index}
            data-practice-step={step.title}
            data-practice-step-open={!showVerbForms && stepIndex === index ? 'true' : 'false'}
          >
            <PracticeItemPager
              label={`Grammar ${step.title}`}
              items={pages}
              visibleIds={new Set(shown.map((item) => item.id))}
              initiallyAnswered={initialAnswers}
              selectedItemId={selectedItemId}
              onPositionChange={({ isLast }) => handleStepPositionChange(stepIndex, isLast)}
              onSelectItem={rememberedTitle ? (id) => positionStore.update((previous) => ({
                step: rememberedTitle,
                items: { ...previous?.items, [rememberedTitle]: id },
              })) : undefined}
            />
          </div>;
        }
        return <div
          key={step.number}
          hidden={showVerbForms || stepIndex !== index}
          data-practice-step={step.title}
          data-practice-step-open={!showVerbForms && stepIndex === index ? 'true' : 'false'}
          className="space-y-3"
        >{pages.map((page) => page.content)}</div>;
      })}
      {!showVerbForms && missedNote && missedNote.stepIndex === index && (
        <MissedQuestionsNote
          missed={missedNote.items}
          onGoToItem={(itemId) => jumpToItem(index, itemId)}
          onContinueAnyway={() => changeStep(index + 1)}
        />
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={!showVerbForms && index === 0}
          onClick={() => { if (showVerbForms) setShowVerbForms(false); else changeStep(index - 1); }}
          className="min-h-11 rounded-lg border border-stone-300 px-4 py-2 text-sm font-semibold disabled:opacity-40"
        >
          Previous step
        </button>
        {!showVerbForms && lastStep ? (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              disabled={!signedIn || busy || checking || !canFinishRule(planned, results)}
              onClick={finish}
              className={ACTION_BUTTON_CLASS}
            >
              {busy ? 'Saving…' : 'Finish grammar'}
            </button>
            {checking ? (
              <span role="status" className="text-sm text-stone-600">Checking your answers. Please wait to finish.</span>
            ) : signedIn && !summary && finishHint(planned, results) && (
              <span className="text-sm text-stone-600">{finishHint(planned, results)}</span>
            )}
          </div>
        ) : !showVerbForms && showNextStepButton ? (
          <button
            type="button"
            onClick={tryAdvanceStep}
            className={SECONDARY_ACTION_BUTTON_CLASS}
          >
            Next step →
          </button>
        ) : null}
      </div>
    </section>
  );
}
