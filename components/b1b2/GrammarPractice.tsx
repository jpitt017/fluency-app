'use client';

import { itemInstruction } from '@/lib/curriculum/learner-instructions.mjs';
import { endGroups } from '@/lib/curriculum/end-screen.mjs';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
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
  UNSCORED,
  canFinish as canFinishRule,
  finishHint,
  isAnswered,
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
  SavedTick,
  type PracticeSummary,
} from './PracticeFeedback';
import { usePracticeNavigation } from './usePracticeNavigation';
import { useFeedbackScrollAfterCheck } from './useFeedbackScroll';
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, CHOOSE_FIRST_HINT, WRITE_FIRST_HINT, taskBarNextText } from '@/lib/curriculum/week-tasks.mjs';
import { usePendingChecks } from './usePendingChecks';
import OptionCards from './OptionCards';
import ReadyBox, { usePageReady } from './ReadyBox';
import TaskBar, { type TaskBarAction } from './TaskBar';
import TaskStepper from './TaskStepper';
import { DiffSentence, FormBox, SoundSymbolText } from './FeedbackBits';
import LearnItBoxes from './LearnItBoxes';
import NoticeText from './NoticeText';
import SayItPanel from './SayItPanel';
import { LEARNER_MESSAGES, verdictPanelClass } from '@/lib/curriculum/learner-messages.mjs';
import { VerdictLabel } from './LearnerFeedback';
import type { OpenAnswerNotice } from '@/lib/curriculum/open-answer.mjs';
import OpenAnswerPanel from './OpenAnswerPanel';
import type { PerfectFormBox } from '@/lib/curriculum/form-box';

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

const GAP_BOX_CLASS = 'min-h-12 min-w-40 flex-1 rounded-control border border-line-strong bg-white px-3 py-2 text-body';
/** A question is right, wrong, or done without a mark (see open-answer.mjs). */
type Results = Record<string, boolean | typeof UNSCORED>;
const NO_ANSWERS: Record<string, SavedAnswer> = {};

function remembersItems(title: LearnerGrammarStep['title']): title is 'Practise' | 'Fix it' {
  return title === 'Practise' || title === 'Fix it';
}

/** An answer without a mark, in the shape the page keeps for each question. */
function noticeAnswer(notice: OpenAnswerNotice, before?: SavedAnswer): SavedAnswer {
  return { answer: notice.answer, correct: false, reason: null, retry: true, tries: before?.tries ?? 0, notice };
}

function Item({
  item,
  week,
  signedIn,
  saved,
  personal,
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
    if (!saved || saved.notice) return null;
    // Fixed answers retain saved feedback; typed items restore a
    // pending first-try retry without revealing the key. AI-marked Rewrite/Use it
    // boxes have their own two-try flow in SentenceBox and PersonalSentenceBox.
    if (saved.retry) return { ...saved, verdict: 'retry', retry: true };
    if (saved.correct) return { ...saved, verdict: 'correct' };
    return { ...saved, verdict: 'wrong' };
  });
  const [notice, setNotice] = useState<OpenAnswerNotice | null>(saved?.notice ?? null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState(false);
  const { feedbackRef, requestFeedbackScroll } = useFeedbackScrollAfterCheck(notice ?? marked);
  const ready = usePageReady();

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
        initialNotice={saved?.notice}
        freezeWhileChecking
        onNotice={(notice) => onMarked(item.id, noticeAnswer(notice, saved))}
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
      const data = (await response.json()) as Marked & { notice?: OpenAnswerNotice; error?: string };
      if (!response.ok) {
        console.error('[grammar] check failed:', data.error ?? response.status);
        // "Too quickly" is about waiting, not about saving.
        setError(response.status === 429 && data.error ? data.error : LEARNER_MESSAGES.saveFailed);
        return;
      }
      requestFeedbackScroll();
      setNotice(data.notice ?? null);
      if (data.notice) {
        setSavedAt(true);
        onMarked(item.id, noticeAnswer(data.notice, saved));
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
  const empty = answer.every((part) => !part.trim());
  const needsAnswer = signedIn && empty && !resolved;

  return (
    <div id={`practice-item-${item.id}`} data-answer-item tabIndex={-1} className="scroll-mt-20 space-y-4">
      <p id={`${item.id}-prompt`} className="text-body font-semibold">
        {item.prompt}
      </p>
      {isChoice ? (
        <OptionCards
          name={`${item.id}-options`}
          options={item.options}
          value={answer[0]}
          labelledBy={`${item.id}-prompt`}
          disabled={busy || resolved}
          result={marked && !marked.retry ? marked : null}
          onChange={(option) => {
            setAnswer([option]);
            setMarked(null);
            setSavedAt(false);
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {answer.map((value, index) => (
            <ReadyBox key={index} value={value} className={GAP_BOX_CLASS}>
              <input
                value={value}
                maxLength={500}
                aria-label={item.blankCount > 1 ? `Blank ${index + 1}` : 'Your answer'}
                aria-describedby={`${item.id}-prompt`}
                disabled={busy || resolved}
                onChange={(event) => {
                  const next = [...answer];
                  next[index] = event.target.value;
                  setAnswer(next);
                  setMarked(null);
                  setNotice(null);
                  setSavedAt(false);
                }}
                className={GAP_BOX_CLASS}
              />
            </ReadyBox>
          ))}
        </div>
      )}
      <div className={ACTION_ROW_CLASS}>
        <button
          type="button"
          disabled={!ready || !signedIn || busy || finishing || resolved || empty}
          aria-describedby={needsAnswer ? `${item.id}-hint` : undefined}
          onClick={check}
          className={ACTION_BUTTON_CLASS}
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
        {needsAnswer && <span id={`${item.id}-hint`} className="text-small text-ink-soft">{isChoice ? CHOOSE_FIRST_HINT : WRITE_FIRST_HINT}</span>}
        <SavedTick saved={savedAt} error={error || undefined} saving={busy} />
      </div>
      {notice && (
        <div ref={feedbackRef} role="status" className="scroll-mt-20">
          <OpenAnswerPanel notice={notice} />
        </div>
      )}
      {marked && !notice && (
        <div
          ref={feedbackRef}
          role="status"
          aria-live="polite"
          data-verdict={marked.correct ? 'correct' : marked.nearly ? 'nearly' : 'not-quite'}
          className={`scroll-mt-20 ${verdictPanelClass(marked.correct ? 'correct' : marked.nearly ? 'nearly' : 'wrong')}`}
        >
          {marked.retry ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="retry" retry /></p>
              {marked.hint && <p className="text-sm">{marked.hint}</p>}
            </div>
          ) : marked.correct ? (
            <div className="space-y-1">
              <p><VerdictLabel verdict="correct" withHelp={marked.withHelp} /></p>
              {typed && correctText && <p>Full sentence: {correctText}</p>}
              {marked.reason && <p>{marked.reason}</p>}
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
              {marked.reason && <p><strong>Rule: </strong>{marked.reason}</p>}
              {marked.whyNot && <p><SoundSymbolText text={marked.whyNot} /></p>}
              {marked.formBox && <FormBox formBox={marked.formBox} />}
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
}) {
  const router = useRouter();
  const steps = grammar.steps;
  const restored = useMemo<Results>(() => {
    const results: Results = {};
    for (const [id, saved] of Object.entries(progress?.answers ?? {})) {
      if (saved.notice?.done) results[id] = UNSCORED;
      else if (!saved.retry) results[id] = saved.correct;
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
  const [results, setResults] = useState<Results>(restored);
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
  const [stepPositions, setStepPositions] = useState<Record<number, string>>({});
  const [missedNote, setMissedNote] = useState<{ stepIndex: number; items: { id: string; number: number }[] } | null>(null);
  const current: LearnerGrammarStep = steps[Math.min(index, steps.length - 1)];

  // Which question each step shows, so the task bar can move from there.
  const handleStepPositionChange = useCallback((stepIndex: number, id: string) => {
    setStepPositions((prev) => (prev[stepIndex] === id ? prev : { ...prev, [stepIndex]: id }));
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
    const itemId = grammarPositionItem(initialStep.items, shown, restored, undefined);
    if (!itemId) return;
    positionStore.update((latest) => {
      if (latest && steps.some((step) => step.title === latest.step)) return latest;
      return { step: initialStep.title, items: { [initialStep.title]: itemId } };
    });
  }, [fallbackIndex, positionStore, restored, steps]);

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
  const lastStep = index === steps.length - 1;
  const next = nextTaskAfter('grammar', week, { hasVocabulary });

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

  function changeStep(nextIndex: number, target?: RefObject<HTMLElement | null>) {
    const clamped = Math.max(0, Math.min(steps.length - 1, nextIndex));
    const nextStep = steps[clamped];
    if (!nextStep) return;
    setMissedNote(null);
    positionStore.update((previous) => {
      const items = { ...previous?.items };
      if (remembersItems(nextStep.title)) {
        const shown = visibleItems(nextStep, steps, results) as LearnerGrammarItem[];
        const itemId = grammarPositionItem(nextStep.items, shown, restored, items[nextStep.title]);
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
    positionStore.update((previous) => ({
      step: targetStep.title,
      items: remembersItems(targetStep.title)
        ? { ...previous?.items, [targetStep.title]: itemId }
        : { ...previous?.items },
    }));
    if (stepIndex !== index) focusStep();
    requestAnimationFrame(() => showItem(itemId));
  }

  function showItem(id: string) {
    setMissedNote(null);
    window.dispatchEvent(new CustomEvent('practice:select-item', { detail: { id, focus: true } }));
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

  const stepMenuItems = useMemo(() => steps.map((step) => {
    const required = step.items.filter((item) => !item.needsAi && item.target !== 'Extra');
    return { title: step.title, complete: required.length > 0 && required.every((item) => isAnswered(results[item.id])) };
  }), [steps, results]);

  const itemIndex = Math.max(0, currentShown.findIndex((item) => item.id === stepPositions[index]));
  const currentItem = currentShown[itemIndex];
  const onLastItem = itemIndex >= currentShown.length - 1;
  const answered = Boolean(currentItem) && isAnswered(results[currentItem.id]);
  const mayFinish = signedIn && !busy && !checking && canFinishRule(planned, results);
  // A finished section offers the next task, unless Finish still has work to do:
  // a newer score, or mistakes that did not reach Review.
  const finished = Boolean(summary && !summary.scoreNeedsRefresh && summary.reviewMistakes >= summary.wrong);
  const nextTaskAction: TaskBarAction = { text: taskBarNextText(next.label), label: next.label, href: next.href, primary: true };

  function barActions(): { back: TaskBarAction; next: TaskBarAction } {
    const back: TaskBarAction = itemIndex > 0
      ? { text: 'Back', label: 'Back to the previous item', onClick: () => showItem(currentShown[itemIndex - 1].id) }
      : index > 0
        ? { text: 'Back', label: `Back to ${steps[index - 1].title}`, onClick: () => changeStep(index - 1) }
        : { text: 'Back', label: `Back to Week ${week}`, href: `/week/${week}` };
    if (!onLastItem) {
      return { back, next: { text: 'Next', label: 'Next item', onClick: () => showItem(currentShown[itemIndex + 1].id), primary: answered } };
    }
    if (!lastStep) {
      return { back, next: { text: 'Next', label: `Next step: ${steps[index + 1].title}`, onClick: tryAdvanceStep, primary: answered || !currentShown.length } };
    }
    if (finished) return { back, next: nextTaskAction };
    return { back, next: { text: busy ? 'Saving…' : 'Finish', label: busy ? undefined : 'Finish grammar', onClick: finish, disabled: !mayFinish, primary: true } };
  }

  const bar = barActions();
  const finishNote: ReactNode = !lastStep || !onLastItem ? null
    : checking ? 'Checking your answers. Please wait to finish.'
      : signedIn && !summary ? finishHint(planned, results) : null;

  return (
    <section data-testid="grammar-practice" ref={(node) => { sectionRef.current = node?.closest<HTMLElement>('section[id]') ?? node; }} className="flex flex-1 scroll-mt-20 flex-col gap-4">
      <TaskStepper
        label="Grammar steps"
        steps={stepMenuItems}
        current={index}
        headingRef={stepHeadingRef}
        onSelect={(stepIdx) => changeStep(stepIdx)}
      />
      <p className="text-small text-ink-soft">{itemInstruction(current.instruction, currentItem)}</p>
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
            groups={endGroups(stepPlans.flatMap((plan) => plan.items.map((item) => ({ label: plan.title, correct: results[item.id] }))))}
            onOpenFix={() => setFixOpen((open) => !open)}
            onFinishAgain={finish}
            finishDisabled={busy || checking}
            onRevisit={() => changeStep(0, examplesRef)}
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
        <NoticeText text={grammar.notice} forms={grammar.noticeForms} textRef={examplesRef} />
      )}
      {current.title === 'Use it' && grammar.useItModel && (
        <div className="rounded-control bg-info-soft p-4 text-body">
          <p className="font-semibold">An example by an imaginary learner</p>
          <p>{grammar.useItModel}</p>
        </div>
      )}
      {!signedIn && (
        <p className="rounded-control bg-warning-soft p-3 text-small">Sign in to check and save your answers.</p>
      )}
      {steps.map((step, stepIndex) => {
        // The same adaptive rules and restored results decide which questions
        // exist before the pager counts or displays them.
        const shown = visibleItems(step, steps, results) as LearnerGrammarItem[];
        const pages = step.items.map((item) => ({
          id: item.id,
          content: <Item
            key={item.id}
            item={item}
            week={week}
            signedIn={signedIn}
            saved={savedAnswers[item.id]}
            personal={sentencePractice?.[item.id]}
            finishing={!item.needsAi && item.target !== 'Extra' && busy}
            onCheckingChange={!item.needsAi && item.target !== 'Extra' ? setChecking : undefined}
            onMarked={(id, saved) => {
              setResults((prev) => {
                const next = { ...prev };
                if (saved.notice?.done) next[id] = UNSCORED;
                // A question that is done stays done while the learner tries again.
                else if (saved.retry) { if (next[id] !== UNSCORED) delete next[id]; }
                else next[id] = saved.correct;
                return next;
              });
              setSavedAnswers((prev) => ({ ...prev, [id]: saved }));
              if (!saved.retry || saved.notice?.done) {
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
        const rememberedTitle = remembersItems(step.title) ? step.title : null;
        const selectedItemId = rememberedTitle
          ? grammarPositionItem(step.items, shown, restored, position?.items[rememberedTitle])
          : undefined;
        const open = stepIndex === index;
        return <div
          key={step.number}
          hidden={!open}
          data-practice-step={step.title}
          data-practice-step-open={open ? 'true' : 'false'}
        >
          <PracticeItemPager
            label={`Grammar ${step.title}`}
            items={pages}
            visibleIds={new Set(shown.map((item) => item.id))}
            initiallyAnswered={restored}
            selectedItemId={selectedItemId}
            marks={results}
            navigation={false}
            onPositionChange={({ id }) => handleStepPositionChange(stepIndex, id)}
            onSelectItem={rememberedTitle ? (id) => positionStore.update((previous) => ({
              step: rememberedTitle,
              items: { ...previous?.items, [rememberedTitle]: id },
            })) : undefined}
          />
        </div>;
      })}
      {current.title === 'Learn it' && (
        <>
          <LearnItBoxes forms={grammar.learnIt} />
          <SayItPanel entries={grammar.sayIt} checks={grammar.sayItChecks} week={week} signedIn={signedIn} />
        </>
      )}
      {missedNote && missedNote.stepIndex === index && (
        <MissedQuestionsNote
          missed={missedNote.items}
          onGoToItem={(itemId) => jumpToItem(index, itemId)}
          onContinueAnyway={() => changeStep(index + 1)}
        />
      )}
      <div className="mt-auto space-y-2">
        {finishNote && <p role="status" className="text-right text-small text-ink-soft">{finishNote}</p>}
      </div>
      <TaskBar
        label="Grammar navigation"
        back={bar.back}
        next={bar.next}
        position={`Step ${index + 1} of ${steps.length}`}
        detail={currentShown.length > 1 ? `${itemIndex + 1} of ${currentShown.length} questions` : null}
      />
    </section>
  );
}
