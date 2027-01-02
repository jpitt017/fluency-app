'use client';

import { DELETION_EPOCH_HEADER, pageDeletionGeneration } from '@/lib/b1b2/deletion-epoch.mjs';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS, moreWords } from '@/lib/curriculum/week-tasks.mjs';
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { showsPlanPoints, supportLevelForWeek, writingStartersPerParagraph, type SupportLevel } from '@/lib/curriculum/support-level.mjs';
import { useFeedbackScroll } from '@/components/b1b2/useFeedbackScroll';
import { weeklyWritingWordsLeft } from '@/lib/curriculum/week-done.mjs';
import { countWords, writingTaskStatus } from '@/lib/b1b2/text-utils.mjs';
import { filterWritingAdvice, learnerFacingText } from '@/lib/b1b2/writing-feedback-quality.mjs';
import {
  buildParagraphPlanPrompts,
  filterTaskMatchingGrammarIdeas,
  highlightModelAnswer,
  starterInsertText,
  CONTENT_CAP_SCORE,
  CONTENT_CAP_WORDS,
  draftMostlyCopiesExamples,
  writingSelfCheckCriteria,
  type ModelPhraseHighlight,
} from '@/lib/curriculum/week-writing-support.mjs';
import WritingTaskInputs from '@/components/b1b2/WritingTaskInputs';
import { scoreWord } from '@/lib/b1b2/feedback-display.mjs';
import type { WritingCallForArticles, WritingInputEmail } from '@/lib/curriculum/details';
import type {
  UsefulLanguageEntry,
  WritingFeaturedExamples,
  WritingPlanParagraph,
} from '@/lib/curriculum/week-writing-support.mjs';
import {
  bandChangeGroups,
  sameMarkingRules,
  draftTabs,
  isRevisedText,
  revisionSkipReason,
  revisionStage,
  SKIP_REASON_MAX,
  skipReasonError,
} from '@/lib/b1b2/writing-revision.mjs';
import WritingFeedbackView, {
  writingPositive,
  ChangedText,
  type WritingFeedbackData,
} from './WritingFeedbackView';
import EndScreen from '@/components/b1b2/EndScreen';
import TaskStepFlow, { type FlowStep, type RequestedStep } from '@/components/b1b2/TaskStepFlow';
import { WRITING_TEXTAREA_CLASS, useAutoGrowTextarea } from '@/components/b1b2/useAutoGrow';
import { WRITING_STEP_LABELS } from '@/lib/curriculum/learner-steps.mjs';
import type { LessonLabContext } from './LessonLabContext';
import type { SavedWriting } from '@/lib/curriculum/work-storage';
import { PROVIDER_FAILURE_CODES, PROVIDER_FAILURE_MESSAGES } from '@/lib/b1b2/provider-errors.mjs';
import { useWorkDraft, saveLabel, type ServerDraft } from './useWorkDraft';
import { HOW_YOU_DID_ESTIMATE_LABEL, LEARNER_MESSAGES, WRITING_OWN_WORDS } from '@/lib/curriculum/learner-messages.mjs';
import MoreFeedbackSection from '@/components/b1b2/MoreFeedbackSection';

// Task 34 (F5): bare task-frame endings or a missing final sentence mean the
// draft is not finished, so "Target met" would be misleading.
const UNFINISHED_LAST_PARAGRAPH_MESSAGE = 'Your last paragraph is unfinished.';
const BARE_FRAME_ENDINGS = [
  'to begin with', 'all in all', 'in my opinion', 'on the other hand', 'on the one hand',
  'in conclusion', 'to sum up', 'to summarise', 'to summarize', 'first of all',
  'for example', 'for instance', 'as a result', 'in addition',
  'for this reason', 'in contrast', 'apart from that', 'on top of that',
  'at the same time', 'as i see it', 'from my point of view', 'in my view',
  'last but not least', 'to conclude', 'overall', 'finally', 'in short',
];

function isUnfinishedLastParagraph(text: string) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return false;
  const paragraphs = trimmed.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const last = paragraphs[paragraphs.length - 1] || trimmed;
  const lastStripped = last.toLowerCase().replace(/[\s,:;\"'()\[\]]+$/g, '').trim();
  if (BARE_FRAME_ENDINGS.some((frame) => lastStripped === frame)) return true;
  // A letter/email sign-off ("Thanks,\nName") is complete, not unfinished.
  const lastLines = last.split(/\n/).map((l) => l.trim()).filter(Boolean);
  if (lastLines.length <= 2) {
    const closingLine = (lastLines[0] || '').toLowerCase().replace(/[^a-z\s]/g, '').trim();
    const signOffs = ['thanks', 'thank you', 'best regards', 'kind regards', 'regards', 'best wishes', 'all the best', 'yours sincerely', 'yours faithfully', 'love', 'cheers', 'see you soon', 'take care', 'write soon', 'best', 'sincerely'];
    if (signOffs.some((s) => closingLine === s)) return false;
  }
  // No sentence-ending punctuation = not a finished final sentence.
  if (!/[.!?]["'()\[\]]?\s*$/.test(last)) return true;
  return false;
}

export interface WritingScaffold {
  prompt?: string;
  targetKeywords?: string[];
}

export interface WritingLabProps {
  prompt?: string;
  targetKeywords?: string[];
  /** Extra lab practice uses a week for grammar, but never counts as a weekly task. */
  labGrammarWeek?: number;
  labTaskId?: string;
  scaffold?: WritingScaffold;
  onSpeak?: (text: string) => void;
  lessonContext?: LessonLabContext;
  compactLesson?: boolean;
  unlockedModel?: string | null;
  /** Corrected personal sentences from this exact week's grammar practice. */
  grammarIdeas?: string[];
  planFrame?: Array<WritingPlanParagraph | string>;
  requiredPoints?: string[];
  usefulLanguage?: UsefulLanguageEntry[];
  featuredExamples?: WritingFeaturedExamples;
  linkers?: string[];
  /** The week's productive featured words ("Words to use"). */
  featuredWords?: string[];
  /** Guided B2 words ("Try (B2)"). */
  stretchWords?: string[];
  /** Scaffolding fade (1.18). Defaults to the week's level; free practice keeps full support. */
  supportLevel?: SupportLevel;
  wordRange?: [number, number];
  inputEmail?: WritingInputEmail | null;
  callForArticles?: WritingCallForArticles | null;
  /** What the learner must not write, such as real passwords. */
  safetyNote?: string | null;
  /** The week's own questions, shown before Draft 2. */
  revisionQuestions?: string[];
  /** The learner's saved draft for this task, loaded on the server. */
  initialDraft?: ServerDraft;
  /** Whether a session exists; a draft is only stored on the server when it does. */
  signedIn?: boolean;
  /** How many submitted versions this account already has for the task. */
  savedCount?: number;
  /** The /week/[n] task: one step at a time, with the task bar. Not the free Lab. */
  weekTask?: { next: { href: string; label: string }; footer?: ReactNode };
  /** Latest checked weekly sequence, loaded only for this account and task. */
  savedDrafts?: SavedWriting[];
}

/** Weeks 5–8 keep the starter behind "Need help?"; Weeks 1–4 show it. */
function StartersDisclosure({ behindHelp, children }: { behindHelp: boolean; children: ReactNode }) {
  if (!behindHelp) return <>{children}</>;
  return (
    <details className="text-xs">
      <summary className="min-h-8 cursor-pointer py-1 font-semibold text-indigo-800">Need help?</summary>
      {children}
    </details>
  );
}

/** Whether a check was saved and counted for the week (a retry is allowed otherwise). */
function draftCounts(result: WritingFeedbackResponse): boolean {
  return result.weekRecorded !== false && result.saved !== false && !result.savingFailed;
}

/** One checked draft, kept so Draft 1 and Draft 2 can be compared. */
interface CheckedDraft {
  text: string;
  result: WritingFeedbackResponse;
}

interface WritingFeedbackResponse extends WritingFeedbackData {
  notes?: string[];
  passed?: boolean;
  submissionId?: string | null;
  saved?: boolean;
  savingFailed?: boolean;
  modelAnswer?: string | null;
  weekRecorded?: boolean | null;
}

/** Saved feedback may predate the current schema; restore only safe fields. */
function checkedDraftFromSaved(row: SavedWriting): CheckedDraft {
  const feedback = row.feedback;
  const value = (v: unknown) => typeof v === 'string' ? v : '';
  const records = (v: unknown): Record<string, unknown>[] => Array.isArray(v)
    ? v.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
    : [];
  const corrections = records(row.corrections)
    .filter((item) => value(item.original) && value(item.corrected_sentence) && value(item.explanation))
    .map((item) => ({
      original: value(item.original), corrected_sentence: value(item.corrected_sentence),
      explanation: learnerFacingText(value(item.explanation)), error_category: value(item.error_category),
    }));
  const b2Upgrades = records(feedback.b2Upgrades)
    .filter((item) => value(item.original) && value(item.b2) && value(item.reason))
    .map((item) => ({ original: value(item.original), b2: value(item.b2), reason: value(item.reason) }));
  const rawAreas = feedback.areas && typeof feedback.areas === 'object'
    ? feedback.areas as Record<string, unknown> : {};
  const area = (key: string) => {
    const raw = rawAreas[key];
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    return (typeof item.score === 'number' || item.score === null) && typeof item.strength === 'string'
      ? { score: item.score, strength: item.strength, improvement: value(item.improvement) } : null;
  };
  const content = area('content');
  const communicative = area('communicative_achievement');
  const organisation = area('organisation');
  const language = area('language');
  const rawDevelopment = feedback.developmentPoint && typeof feedback.developmentPoint === 'object'
    ? feedback.developmentPoint as Record<string, unknown> : null;
  const developmentPoint = rawDevelopment
    && (rawDevelopment.area === 'content' || rawDevelopment.area === 'organisation')
    && value(rawDevelopment.label) && value(rawDevelopment.advice) && value(rawDevelopment.reason)
    ? {
        area: rawDevelopment.area as 'content' | 'organisation',
        label: value(rawDevelopment.label),
        advice: learnerFacingText(value(rawDevelopment.advice)),
        reason: learnerFacingText(value(rawDevelopment.reason)),
      }
    : null;
  const rawProgress = feedback.draftProgress && typeof feedback.draftProgress === 'object'
    ? feedback.draftProgress as Record<string, unknown> : null;
  const progress = rawProgress && value(rawProgress.message)
    && typeof rawProgress.fixed === 'number' && typeof rawProgress.total === 'number'
    ? { fixed: rawProgress.fixed, total: rawProgress.total, message: value(rawProgress.message) } : null;
  return {
    text: row.body,
    result: {
      submissionId: row.id, saved: true, savingFailed: false,
      corrected: value(feedback.corrected), correctedAvailable: feedback.correctedAvailable !== false, possibleMistake: feedback.possibleMistake === true,
      feedback: value(feedback.summary),
      b2Text: value(feedback.b2Text), closingNote: value(feedback.closingNote) || null,
      corrections, b2Upgrades: Array.isArray(feedback.b2Upgrades) ? b2Upgrades : undefined,
      allCorrections: Array.isArray(feedback.allCorrections)
        ? records(feedback.allCorrections)
          .filter((item) => value(item.original) && value(item.corrected_sentence))
          .map((item) => ({
            original: value(item.original), corrected_sentence: value(item.corrected_sentence),
            explanation: value(item.explanation), error_category: value(item.error_category),
          }))
        : undefined,
      draftProgress: progress,
      developmentPoint,
      taskTips: Array.isArray(feedback.taskTips) ? feedback.taskTips.filter((item): item is string => typeof item === 'string').slice(0, 2) : [],
      notes: Array.isArray(feedback.notes) ? feedback.notes.filter((item): item is string => typeof item === 'string') : [],
      areas: content && communicative && organisation && language
        ? { content, communicative_achievement: communicative, organisation, language } : undefined,
      marksVersion: typeof feedback.marksVersion === 'number' ? feedback.marksVersion : undefined,
      wordCount: row.wordCount,
      contentCappedUnder100: feedback.contentCappedUnder100 === true,
      wordCountTip: value(feedback.wordCountTip) || null,
      contentCapChangedScore: feedback.contentCapChangedScore === true,
    },
  };
}

const NOTICING_OPTIONS = [
  { id: 'task', label: 'It answers every part of the task.' },
  { id: 'paragraphs', label: 'It groups ideas into clear paragraphs.' },
  { id: 'linking', label: 'It uses linking words to connect ideas.' },
  { id: 'vocabulary', label: 'It uses more precise words.' },
] as const;

const WRITING_AREAS_META = [
  {
    key: 'content' as const,
    label: 'Did you answer the task?',
  },
  {
    key: 'communicative_achievement' as const,
    label: 'Right style for the reader?',
  },
  {
    key: 'organisation' as const,
    label: 'Easy to follow?',
  },
  {
    key: 'language' as const,
    label: 'Grammar and words',
  },
];

type ModelSegment =
  | { kind: 'plain'; text: string }
  | { kind: 'highlight'; text: string; highlight: ModelPhraseHighlight; index: number };

function segmentModelText(text: string, highlights: ModelPhraseHighlight[]): ModelSegment[] {
  if (!text || !highlights.length) return [{ kind: 'plain', text }];
  const valid = highlights
    .map((highlight, index) => ({ highlight, index, pos: text.indexOf(highlight.substring) }))
    .filter((item) => item.pos >= 0 && item.highlight.substring.length > 0)
    .sort((a, b) => a.pos - b.pos);
  if (!valid.length) return [{ kind: 'plain', text }];

  const segments: ModelSegment[] = [];
  let cursor = 0;
  for (const item of valid) {
    const pos = text.indexOf(item.highlight.substring, cursor);
    if (pos < 0) continue;
    if (pos > cursor) segments.push({ kind: 'plain', text: text.slice(cursor, pos) });
    segments.push({
      kind: 'highlight',
      text: item.highlight.substring,
      highlight: item.highlight,
      index: item.index,
    });
    cursor = pos + item.highlight.substring.length;
  }
  if (cursor < text.length) segments.push({ kind: 'plain', text: text.slice(cursor) });
  return segments;
}

// Stable defaults: without them every render would build new arrays and the
// memoised derivations below could never skip a re-render.
const NO_STRINGS: string[] = [];
const NO_PLAN_FRAME: Array<WritingPlanParagraph | string> = [];
const NO_LANGUAGE: UsefulLanguageEntry[] = [];
const NO_FEATURED: WritingFeaturedExamples = {};
const NO_DRAFTS: SavedWriting[] = [];

function WritingLab(props: WritingLabProps) {
  const weekForDraft = props.lessonContext?.weekNumber ?? null;
  const draft = useWorkDraft({
    focus: weekForDraft ? 'week' : 'labs',
    weekNumber: weekForDraft,
    signedIn: props.signedIn ?? false,
    initialDraft: props.initialDraft ?? null,
  });
  // Restore the browser backup before exposing any editing controls. Otherwise
  // a learner can type into server-rendered HTML before hydration and have that
  // input replaced by the restored draft. It also lets a newer working draft
  // take precedence over a completed pair without a hydration mismatch.
  if (!draft.restored) {
    return <p role="status" className="text-sm text-stone-600">Loading your writing…</p>;
  }
  return <WritingLabContent {...props} draft={draft} />;
}

// The lab is memoised so a selector re-render (changing the writing type)
// never re-renders the plan cards, model answer or editor: its props only
// change when the learner actually switches task.
export default memo(WritingLab);

function WritingLabContent({
  prompt,
  targetKeywords,
  scaffold,
  onSpeak,
  lessonContext,
  compactLesson = false,
  labGrammarWeek,
  labTaskId,
  unlockedModel = null,
  grammarIdeas = NO_STRINGS,
  planFrame = NO_PLAN_FRAME,
  requiredPoints = NO_STRINGS,
  usefulLanguage = NO_LANGUAGE,
  featuredExamples = NO_FEATURED,
  linkers = NO_STRINGS,
  featuredWords,
  stretchWords = NO_STRINGS,
  supportLevel,
  wordRange,
  inputEmail = null,
  callForArticles = null,
  safetyNote = null,
  revisionQuestions = NO_STRINGS,
  savedCount = 0,
  savedDrafts = NO_DRAFTS,
  weekTask,
  draft,
}: WritingLabProps & { draft: ReturnType<typeof useWorkDraft> }) {
  const activePrompt =
    lessonContext?.prompt ??
    prompt ??
    scaffold?.prompt ??
    'Write a short B1 → B2 response using clear linkers and everyday vocabulary.';
  const activeKeywords = useMemo(
    () => (
      lessonContext?.targetVocabulary ??
      targetKeywords ??
      scaffold?.targetKeywords ??
      []
    ).slice(0, 4),
    [lessonContext?.targetVocabulary, targetKeywords, scaffold?.targetKeywords],
  );

  const weekNum = lessonContext?.weekNumber ?? null;
  // The target is the task's own curriculum range; without one, none is shown.
  const [minWords, maxWords] = wordRange ?? [0, Infinity];
  const aimText = wordRange ? ` (aim for ${minWords}–${maxWords} words)` : '';

  // The words live in the learner's account; the hook also keeps an offline backup.
  const text = draft.text;
  const setText = draft.setText;
  const planNotes = draft.planNotes;
  const setPlanNotes = draft.setPlanNotes;
  const [revisedFrom, setRevisedFrom] = useState<string | null>(null);
  const [improving, setImproving] = useState(false);
  const [revisionMessage, setRevisionMessage] = useState<'copied' | 'kept'>('copied');
  const [drafts, setDrafts] = useState<CheckedDraft[]>(() => {
    const restored = savedDrafts.map(checkedDraftFromSaved);
    // A newer working draft must not disappear behind a completed task.
    if (restored.length >= 2 && text.trim() && restored.every((item) => isRevisedText(item.text, text))) return [];
    return restored;
  });
  const [activeDraft, setActiveDraft] = useState(() => Math.max(0, drafts.length - 1));
  const [skipOpen, setSkipOpen] = useState(false);
  const [skipReason, setSkipReason] = useState('');
  const [skipMessage, setSkipMessage] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<{ reason: string } | null>(() => {
    const reason = revisionSkipReason(savedDrafts[0]);
    return reason ? { reason } : null;
  });
  const [noticing, setNoticing] = useState<string[]>([]);
  const [selfChecked, setSelfChecked] = useState<string[]>([]);
  const result = drafts[activeDraft]?.result ?? null;
  const checkedWordsLeft = weeklyWritingWordsLeft(drafts[activeDraft]?.text ?? '', minWords);
  // A checked weekly text that is too short: saved, with feedback, not counted.
  const tooShortText = result?.weekRecorded === false && !result.savingFailed && result.saved !== false && checkedWordsLeft > 0
    ? `This does not count for Week ${lessonContext?.weekNumber} yet. Write ${moreWords(checkedWordsLeft)}, then check it again.`
    : null;
  const feedbackRef = useRef<HTMLDivElement>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();
  // After Check, scroll the writing feedback into view so a phone learner sees
  // it without scrolling. Do not jump when it is already visible.
  useEffect(() => {
    if (result) scrollFeedbackIntoView(feedbackRef);
  }, [result, scrollFeedbackIntoView]);
  // A check only closes a step once it has counted. A check that did not count
  // (week not recorded, or save failed) stays on screen, and the next check
  // replaces it, so the learner can always try again.
  const countedDrafts = drafts.filter((draft) => draftCounts(draft.result));
  const stage = revisionStage(countedDrafts, Boolean(skipped));
  const bothSaved = countedDrafts.length >= 2 && countedDrafts.every(({ result: checked }) =>
    Boolean(checked.submissionId) && checked.saved !== false,
  );
  const [activeModelIdx, setActiveModelIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Feedback is down: whether the text is safe is read from the save state below.
  const [feedbackDown, setFeedbackDown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [requestedStep, setRequestedStep] = useState<RequestedStep | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  // The free Lab has no steps, so its box is already open: move the focus as soon
  // as the new text is in it. In a week task the step flow does this.
  const stepped = Boolean(weekTask);
  useEffect(() => {
    if (!stepped) requestedStep?.focus?.();
  }, [stepped, requestedStep]);
  // Eight lines on a phone, and it grows as the learner writes; a desktop keeps
  // the box it has always had.
  useAutoGrowTextarea(textareaRef, text, { minRows: 8 });

  const isWeeklyTask = Boolean(weekNum);
  const wordCount = countWords(text);
  // The weekly text counts from half of the minimum. Once a text has counted,
  // a shorter second draft changes nothing.
  const wordsToCount = isWeeklyTask && countedDrafts.length === 0 && !unlockedModel ? weeklyWritingWordsLeft(text, minWords) : 0;
  const wordStatus = writingTaskStatus(text, 20, wordRange ? minWords : 60);

  const level: SupportLevel = supportLevel ?? (weekNum ? supportLevelForWeek(weekNum) : 'full');
  const paragraphPrompts = useMemo(() => {
    if (!showsPlanPoints(level)) return [];
    const perParagraph = writingStartersPerParagraph(level);
    return buildParagraphPlanPrompts(planFrame, usefulLanguage, weekNum).map((item) => ({
      ...item,
      entries: item.entries.slice(0, perParagraph),
      starters: item.starters.slice(0, perParagraph),
    }));
  }, [planFrame, usefulLanguage, weekNum, level]);
  const selfCheckCriteria = useMemo(() => writingSelfCheckCriteria({
    requiredPoints,
    planFrame,
    linkers,
    targetGrammar: lessonContext?.targetGrammar ?? [],
    targetWords: activeKeywords,
  }), [requiredPoints, planFrame, linkers, lessonContext?.targetGrammar, activeKeywords]);
  // Writing screen rules (19 Dec): the example appears in grey only once the
  // learner taps the starter, and Use never inserts it.
  const [openExamples, setOpenExamples] = useState<Record<string, boolean>>({});
  const wordLists = useMemo(() => {
    if (!featuredWords) return [{ title: 'Words to use', words: activeKeywords }];
    return [
      { title: 'Words to use', words: featuredWords },
      { title: 'Try (B2)', words: stretchWords },
      { title: 'Linkers', words: linkers },
    ];
  }, [featuredWords, stretchWords, linkers, activeKeywords]);
  const featuredExampleFor = (keyword: string) => {
    const found = Object.entries(featuredExamples).find(([target]) => target.toLowerCase() === keyword.toLowerCase());
    return found?.[1] ?? [];
  };
  const matchingGrammarIdeas = useMemo(
    () => filterTaskMatchingGrammarIdeas(grammarIdeas, weekNum, activeKeywords),
    [grammarIdeas, weekNum, activeKeywords],
  );

  const unlockedModelText = result?.modelAnswer || unlockedModel || null;
  // Free Practice has no authored weekly model. Its checked B2/corrected version
  // is still a useful comparison text, so the noticing step is available in
  // Labs as well as every weekly task.
  // A finished week task keeps the text it was compared with, for reading.
  const comparedResult = stage === 'revise' ? result
    : weekTask && (stage === 'complete' || stage === 'skipped') ? countedDrafts[0]?.result : null;
  const modelText = unlockedModelText || comparedResult?.b2Text || comparedResult?.corrected || null;
  const modelUsesLearnerIdeas = Boolean(modelText && !unlockedModelText);
  const noticingComplete = noticing.length === 2;
  const modelHighlights = useMemo(
    () => (modelText ? highlightModelAnswer(modelText, weekNum, linkers) : []),
    [modelText, weekNum, linkers],
  );
  const modelSegments = useMemo(
    () => (modelText ? segmentModelText(modelText, modelHighlights) : []),
    [modelText, modelHighlights],
  );
  const activeModelHighlight =
    activeModelIdx !== null ? modelHighlights[activeModelIdx] ?? null : null;

  function insertStarter(template: string, startNewParagraph = false) {
    if (!canUseFrame) return;
    const snippet = starterInsertText(template);
    if (!snippet) return;
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const before = text.slice(0, start);
    const spacer = !before || /\s$/.test(before) ? '' : startNewParagraph && start === text.length ? '\n\n' : ' ';
    const insertion = before + spacer + snippet;
    setText(insertion + text.slice(end));
    setRequestedStep({
      key: improving ? 'draft2' : 'draft1',
      focus: () => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(insertion.length, insertion.length);
      },
    });
  }

  function toggleNoticing(id: string) {
    setNoticing((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 2) return current;
      return [...current, id];
    });
  }

  function handleImproveIt() {
    if (stage !== 'revise' || improving || !countedDrafts[0] || !noticingComplete) return;
    const firstDraft = countedDrafts[0];
    // The box is editable after a check. Never silently replace newer work.
    const replace = !text.trim() || !isRevisedText(firstDraft.text, text)
      || window.confirm('Replace the text in the box with your saved Draft 1?');
    if (replace) setText(firstDraft.text);
    setRevisionMessage(replace ? 'copied' : 'kept');
    setError(null);
    setRevisedFrom(firstDraft.result.submissionId || 'revised-draft');
    setActiveDraft(0);
    setSelfChecked([]);
    setImproving(true);
    // The week task opens its next step: the reminders, then the box.
    if (weekTask) {
      setRequestedStep({ key: selfCheckCriteria.length > 0 ? 'selfCheck' : 'draft2' });
      return;
    }
    window.requestAnimationFrame(() => {
      textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      textareaRef.current?.focus({ preventScroll: true });
    });
  }

  async function handleSkip() {
    const problem = skipReasonError(skipReason);
    if (problem) {
      setSkipMessage(problem);
      return;
    }
    const submissionId = countedDrafts[0]?.result.submissionId;
    if (!submissionId) {
      setSkipMessage('We could not find your first draft to save this to. Please try again later.');
      return;
    }
    setSkipMessage('Saving…');
    try {
      const response = await fetch('/api/writing/revision-skip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ submissionId, reason: skipReason.trim() }),
      });
      if (!response.ok) {
        const refused = response.status === 403 ? (await response.json().catch(() => null)) as { message?: string } | null : null;
        setSkipMessage(refused?.message ?? LEARNER_MESSAGES.saveFailed);
        return;
      }
      setSkipped({ reason: skipReason.trim() });
      setSkipOpen(false);
      setImproving(false);
      setSkipMessage(null);
    } catch (caught) {
      console.error('[writing] skip failed:', caught);
      setSkipMessage(LEARNER_MESSAGES.saveFailed);
    }
  }

  async function handleCheckWriting() {
    if (!text.trim()) return;
    if (stage === 'complete' || stage === 'skipped') return;
    if (draftMostlyCopiesExamples(text, usefulLanguage)) {
      setError(WRITING_OWN_WORDS);
      return;
    }
    if (stage === 'revise' && !isRevisedText(countedDrafts[0]?.text ?? '', text)) {
      setError('Draft 2 is the same as Draft 1. Change one thing, then check again.');
      return;
    }
    setLoading(true);
    setError(null);
    setFeedbackDown(false);
    let submitted = false;
    try {
      // The check clears the account's working draft after saving the version.
      // Let earlier autosaves finish first so they cannot recreate a stale draft.
      await draft.beginSubmission();
      const target = lessonContext;
      const pageEpoch = pageDeletionGeneration();
      const response = await fetch('/api/writing/correct', {
        method: 'POST',
        // The server-loaded page epoch, so the saved version is fenced by the
        // generation the server knows now, not a cookie from before a deletion.
        headers: { 'Content-Type': 'application/json', ...(pageEpoch ? { [DELETION_EPOCH_HEADER]: pageEpoch } : {}) },
        body: JSON.stringify({
          text,
          prompt: `${activePrompt}${target?.targetGrammar?.length ? ` Target grammar: ${target.targetGrammar.join(', ')}.` : ''}`,
          targetKeywords: activeKeywords,
          weekNumber: labGrammarWeek ?? lessonContext?.weekNumber,
          ...(labTaskId ? { labTaskId } : {}),
          // A free Labs draft has no week; say so, so the server keeps it as a Labs row.
          ...(lessonContext?.weekNumber ? {} : { source: 'labs' }),
          ...(revisedFrom ? { revisedFrom } : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | (WritingFeedbackResponse & { error?: string; code?: string })
        | null;
      if (!response.ok || !data) {
        console.error('[writing] check failed:', data?.error ?? response.status);
        setError(data?.error || 'We could not check your work. Please try again.');
        setFeedbackDown(data?.code === PROVIDER_FAILURE_CODES.unsaved);
        return;
      }
      const checked: CheckedDraft = { text, result: data };
      if (countedDrafts.length === 0) {
        // First step (or a retry of a first draft that did not count).
        setDrafts([checked]);
        setActiveDraft(0);
        setNoticing([]);
        setSelfChecked([]);
      } else {
        // Draft 2 (or a retry of it), kept next to the counted Draft 1.
        setDrafts([countedDrafts[0], checked]);
        setActiveDraft(1);
        // Draft 2 stays in the week's list, so open its feedback.
        if (weekTask) setRequestedStep({ key: 'feedback' });
      }
      if (draftCounts(data)) setImproving(false);
      // The submitted version is now a saved row on the account; the working
      // draft can be cleared locally. A failed server save is surfaced below
      // rather than hidden, so "Saved ✓" is never shown for lost work.
      if (data.submissionId && data.saved !== false && !data.savingFailed) {
        draft.markSubmitted();
        submitted = true;
      }
      if (data.savingFailed || data.saved === false) {
        setError(`Your feedback is ready, but ${LEARNER_MESSAGES.saveFailed}`);
      }
      lessonContext?.onComplete?.({ text, passed: data.passed });
    } catch (caught) {
      console.error('[writing] check failed:', caught);
      setError('We could not check your work. Please try again.');
    } finally {
      draft.endSubmission(submitted);
      setLoading(false);
    }
  }

  // Writing stays editable until both drafts are checked (or the second draft
  // is skipped); the steps below only decide what is on screen.
  const editable = stage !== 'complete' && stage !== 'skipped';

  // The week task shows one step at a time and the free Lab shows them stacked;
  // both read the same blocks, in the same order. Nothing here decides what is
  // saved or counted: a step is finished from the drafts already on the
  // account.
  const canUseFrame = !loading && (countedDrafts.length === 0 || (stage === 'revise' && improving));
  // In the week task, a finished step stays in the list for reading only: once
  // Draft 1 counts, the plan notes and Draft 1 cannot be changed or sent again.
  const draftOneFinished = Boolean(weekTask) && countedDrafts.length > 0;
  const planBlock = (
    <>
      {paragraphPrompts.length > 0 && (
        <section aria-label="Plan your four paragraphs" className="space-y-2">
          <h3 className="text-sm font-semibold text-stone-900">
            Plan your four paragraphs
          </h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {paragraphPrompts.map((item, idx) => (
              <div
                key={item.paragraph}
                className="min-w-0 space-y-1.5 rounded-lg border border-stone-200 bg-stone-50/80 p-2.5"
              >
                <p className="text-sm font-medium text-stone-800">
                  <strong>{item.label}</strong>
                </p>
                {item.description && <p className="text-sm text-stone-700">{item.description}</p>}
                {draftOneFinished ? planNotes[idx]?.trim() && (
                  <p className="text-sm text-stone-800"><span className="font-semibold">Your notes:</span> {planNotes[idx]}</p>
                ) : <input
                  type="text"
                  value={planNotes[idx] ?? ''}
                  disabled={loading}
                  onChange={(event) => {
                    const value = event.target.value;
                    setPlanNotes((current) => Object.assign([...current], { [idx]: value }));
                  }}
                  maxLength={160}
                  placeholder="A few words…"
                  aria-label={`${item.label} notes`}
                  className="min-h-10 w-full rounded-lg border border-stone-300 bg-white px-3 text-base sm:text-sm"
                />}
                {item.entries.length > 0 && (
                  <StartersDisclosure behindHelp={level === 'help'}>
                  <div
                    role="group"
                    aria-label={`Paragraph ${item.paragraph} useful phrases`}
                    className="space-y-1.5"
                  >
                    {item.entries.map((entry) =>
                      entry.example ? (
                        <div
                          key={entry.phrase}
                          className="min-w-0 rounded-md border border-indigo-200 bg-white p-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              aria-expanded={Boolean(openExamples[`${item.paragraph}:${entry.phrase}`])}
                              onClick={() => setOpenExamples((current) => {
                                const id = `${item.paragraph}:${entry.phrase}`;
                                return { ...current, [id]: !current[id] };
                              })}
                              className="min-h-11 min-w-0 break-words text-left text-xs font-medium text-indigo-900 underline decoration-dotted underline-offset-2"
                            >
                              {entry.phrase}
                            </button>
                            {starterInsertText(entry.phrase) && (canUseFrame || !draftOneFinished) && <button
                              type="button"
                              onClick={() => insertStarter(entry.phrase, item.paragraph > 1)}
                              disabled={!canUseFrame}
                              aria-label={`Use ${entry.phrase}`}
                              // D1: inserting a phrase is a helper, not the step's one primary.
                              className={`${SECONDARY_ACTION_BUTTON_CLASS} shrink-0`}
                            >
                              Use
                            </button>}
                          </div>
                          <p
                            data-testid="writing-frame-example"
                            hidden={!openExamples[`${item.paragraph}:${entry.phrase}`]}
                            className="mt-1 break-words text-xs leading-5 text-stone-500"
                          >
                            {entry.example}
                          </p>
                        </div>
                      ) : !starterInsertText(entry.phrase) || (draftOneFinished && !canUseFrame) ? <p key={entry.phrase}>{entry.phrase}</p> : (
                        // Legacy string form: keep the original one-tap starter.
                        <button
                          key={entry.phrase}
                          type="button"
                          onClick={() => insertStarter(entry.phrase, item.paragraph > 1)}
                          disabled={!canUseFrame}
                          className={SECONDARY_ACTION_BUTTON_CLASS}
                        >
                          + {entry.phrase}
                        </button>
                      ),
                    )}
                  </div>
                  </StartersDisclosure>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

    </>
  );

  const ownWordsAlert = error === WRITING_OWN_WORDS && (
    <p role="alert" className="text-sm font-medium text-amber-900">{WRITING_OWN_WORDS}</p>
  );

  const draftOneBlock = (
    <>
      {paragraphPrompts.length > 0 && <h3 className="text-sm font-semibold text-stone-900">Write{wordRange ? ` (${minWords}–${maxWords} words)` : ''}</h3>}
      <textarea
        ref={textareaRef}
        rows={7}
        value={text}
        disabled={loading}
        onChange={(event) => {
          setText(event.target.value);
          if (error === WRITING_OWN_WORDS) setError(null);
        }}
        data-testid="writing-box"
        placeholder={
          compactLesson
            ? 'Write your sentences here…'
            : `Write your B1 → B2 response here${aimText}…`
        }
        className={WRITING_TEXTAREA_CLASS}
      />
      {ownWordsAlert}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
          <span className="font-semibold text-stone-800" aria-live="polite">
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>
          <span aria-hidden="true">·</span>
          {wordRange && <span className="font-medium">
            Target: {minWords}–{maxWords} words
          </span>}
          {wordRange && wordCount >= minWords && wordCount <= maxWords && !isUnfinishedLastParagraph(text) && (
            <span className="font-semibold text-emerald-700">
              Target met ({minWords}–{maxWords} words)
            </span>
          )}
          {wordRange && wordCount >= minWords && wordCount <= maxWords && isUnfinishedLastParagraph(text) && (
            <span className="font-semibold text-amber-800">
              {UNFINISHED_LAST_PARAGRAPH_MESSAGE}
            </span>
          )}
          {wordRange && wordCount > maxWords && (
            <span className="font-semibold text-amber-800">
              Try to keep to {minWords}–{maxWords} words.
            </span>
          )}
          {wordCount > 0 && wordsToCount > 0 && (
            <span className="font-semibold text-amber-800">
              Write {moreWords(wordsToCount)} to finish this task.
            </span>
          )}
          {wordCount > 0 && !wordsToCount && wordCount < CONTENT_CAP_WORDS && (
            <span className="text-stone-600">
              Write at least {CONTENT_CAP_WORDS} words to get a better mark for Content.
            </span>
          )}
          {!wordStatus.meetsMinimum && text.trim() && wordCount >= CONTENT_CAP_WORDS && (
            <span className="text-stone-600">{wordStatus.message}</span>
          )}
          {text.trim() && saveLabel(draft.state, draft.savedAt) && (
            <span
              data-testid="draft-save-status"
              aria-live="polite"
              className={draft.state === 'saved'
                ? 'font-medium text-emerald-700'
                : 'font-medium text-amber-800'}
            >
              {saveLabel(draft.state, draft.savedAt)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCheckWriting}
          disabled={loading || !text.trim() || (stage === 'revise' && !improving)}
          className={`${ACTION_BUTTON_CLASS} transition disabled:cursor-not-allowed`}
        >
          {loading ? 'Checking…' : stage === 'revise' ? 'Check and save Draft 2' : 'Check and save Draft 1'}
        </button>
      </div>
      {/* The week page shows one step at a time, so the feedback is not on this screen. */}
      {weekTask && tooShortText && !loading && <p role="status" className="text-sm font-semibold text-amber-800">Your feedback is ready, but this does not count for Week {lessonContext?.weekNumber} yet.</p>}
    </>
  );

  // Draft 1 stays readable once the learner is on Draft 2, but the box they
  // type in is a single element: the step it lives in is the one that applies.
  const draftOneSavedBlock = (
    <p
      data-testid="draft-1-saved"
      className="whitespace-pre-line rounded-xl border border-stone-200 bg-white p-3.5 text-sm leading-7 text-stone-800"
    >
      {countedDrafts[0]?.text ?? drafts[0]?.text ?? text}
    </p>
  );

  // Words typed for a second draft that was then skipped are never lost.
  const unsentText = stage === 'skipped' && text.trim() && isRevisedText(countedDrafts[0]?.text ?? '', text) ? text : null;
  const draftOneReadingBlock = (
    <>
      {draftOneSavedBlock}
      {unsentText && (
        <section aria-label="Text you did not send" className="space-y-2">
          <h3 className="text-sm font-semibold text-stone-900">Text you did not send</h3>
          <p className="whitespace-pre-line rounded-xl border border-stone-200 bg-white p-3.5 text-sm leading-7 text-stone-800">{unsentText}</p>
        </section>
      )}
    </>
  );
  const draftTwoSavedBlock = (
    <p
      data-testid="draft-2-saved"
      className="whitespace-pre-line rounded-xl border border-stone-200 bg-white p-3.5 text-sm leading-7 text-stone-800"
    >
      {countedDrafts[1]?.text}
    </p>
  );

  const draftTwoBlock = (
    <>
      {improving && (
        <div role="status" className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-950">
          {revisionMessage === 'copied' ? (
            <p>Your Draft 1 is in the box. Change it, then press Check and save Draft 2.</p>
          ) : (
            <p>Your text is still in the box. Change it, then press Check and save Draft 2.</p>
          )}
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={7}
        value={text}
        disabled={loading}
        onChange={(event) => {
          setText(event.target.value);
          if (error === WRITING_OWN_WORDS) setError(null);
        }}
        data-testid="writing-box"
        placeholder={
          compactLesson
            ? 'Write your sentences here…'
            : `Write your B1 → B2 response here${aimText}…`
        }
        className={WRITING_TEXTAREA_CLASS}
      />
      {ownWordsAlert}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600">
          <span className="font-semibold text-stone-800" aria-live="polite">
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>
          <span aria-hidden="true">·</span>
          {wordRange && <span className="font-medium">
            Target: {minWords}–{maxWords} words
          </span>}
          {wordRange && wordCount >= minWords && wordCount <= maxWords && !isUnfinishedLastParagraph(text) && (
            <span className="font-semibold text-emerald-700">
              Target met ({minWords}–{maxWords} words)
            </span>
          )}
          {wordRange && wordCount >= minWords && wordCount <= maxWords && isUnfinishedLastParagraph(text) && (
            <span className="font-semibold text-amber-800">
              {UNFINISHED_LAST_PARAGRAPH_MESSAGE}
            </span>
          )}
          {wordRange && wordCount > maxWords && (
            <span className="font-semibold text-amber-800">
              Try to keep to {minWords}–{maxWords} words.
            </span>
          )}
          {wordCount > 0 && wordCount < CONTENT_CAP_WORDS && (
            <span className="text-stone-600">
              Write at least {CONTENT_CAP_WORDS} words to get a better mark for Content.
            </span>
          )}
          {!wordStatus.meetsMinimum && text.trim() && wordCount >= CONTENT_CAP_WORDS && (
            <span className="text-stone-600">{wordStatus.message}</span>
          )}
          {text.trim() && saveLabel(draft.state, draft.savedAt) && (
            <span
              data-testid="draft-save-status"
              aria-live="polite"
              className={draft.state === 'saved'
                ? 'font-medium text-emerald-700'
                : 'font-medium text-amber-800'}
            >
              {saveLabel(draft.state, draft.savedAt)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleCheckWriting}
          disabled={loading || !text.trim() || (stage === 'revise' && !improving)}
          className={`${ACTION_BUTTON_CLASS} transition disabled:cursor-not-allowed`}
        >
          {loading ? 'Checking…' : stage === 'revise' ? 'Check and save Draft 2' : 'Check and save Draft 1'}
        </button>
      </div>
    </>
  );

  const selfCheckBlock = (
    <>
      {stage === 'revise' && improving && (
        <section aria-label="Draft 2 self-check" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
          <div>
            <h3 className="text-sm font-semibold text-indigo-950">Self-check before Draft 2</h3>
            <p className="text-xs text-stone-600">Tick what you checked. These reminders never block your submission.</p>
            {!!inputEmail?.notes.length && (
              <ul className="list-disc pl-5 text-sm text-stone-700">
                {inputEmail.notes.map((note) => <li key={note}>{note.replace(/^\d+[.)]\s*/, '')}</li>)}
              </ul>
            )}
            {revisionQuestions.length > 0 && (
              <ul aria-label="Questions before Draft 2" className="mt-1 list-disc pl-5 text-sm text-stone-800">
                {revisionQuestions.map((question) => <li key={question}>{question}</li>)}
              </ul>
            )}
          </div>
          {selfCheckCriteria.map((criterion) => {
            const checked = selfChecked.includes(criterion.id);
            return (
              <div key={criterion.id} className="rounded-lg border border-indigo-100 bg-white px-3 py-2">
                <label className="flex min-h-8 items-start gap-2 text-sm font-medium text-stone-800">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={loading}
                    onChange={() => setSelfChecked((current) => current.includes(criterion.id)
                      ? current.filter((item) => item !== criterion.id)
                      : [...current, criterion.id])}
                    className="mt-0.5 h-4 w-4 rounded border-stone-300 text-indigo-700"
                  />
                  <span>{criterion.label}</span>
                </label>
                {!checked && <p className="mt-1 text-xs text-amber-800">{criterion.reminder}</p>}
              </div>
            );
          })}
        </section>
      )}

    </>
  );

  const modelBlock = (
    <>
  {/* 3d. After first check: show modelAnswer with key phrases highlighted + one-line B1 reason on tap, then "Improve it" */}
  {modelText && (
    <section
      aria-label="Model answer"
      className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4"
    >
      <div>
        <h3 className="text-sm font-semibold text-emerald-950">Model answer</h3>
        {modelUsesLearnerIdeas && (
          <p className="text-sm text-stone-600">This example keeps your ideas and shows a clearer version.</p>
        )}
        {modelHighlights.length > 0 && (
          <p className="text-sm text-stone-600">
            Tap a highlighted phrase to see why it works, then improve your own draft.
          </p>
        )}
      </div>
      <p data-testid="model-answer-text" className="whitespace-pre-line rounded-lg border border-emerald-100 bg-white p-3.5 text-sm leading-7 text-stone-900">
        {modelSegments.map((seg, i) =>
          seg.kind === 'plain' ? (
            <span key={i}>{seg.text}</span>
          ) : (
            <button
              key={i}
              type="button"
              onClick={() =>
                setActiveModelIdx((prev) => (prev === seg.index ? null : seg.index))
              }
              aria-expanded={activeModelIdx === seg.index}
              className={`inline rounded px-1 py-0.5 text-left font-medium underline decoration-emerald-600 decoration-2 underline-offset-2 transition ${
                activeModelIdx === seg.index
                  ? 'bg-emerald-200 text-emerald-950'
                  : 'bg-amber-100 text-stone-900 hover:bg-amber-200'
              }`}
            >
              {seg.text}
            </button>
          ),
        )}
      </p>

      {activeModelHighlight && (
        <div
          role="region"
          aria-label="Model phrase reason"
          className="rounded-lg border border-emerald-200 bg-white p-3 text-sm text-stone-800"
        >
          <p className="font-semibold text-emerald-900">
            {activeModelHighlight.label}: &ldquo;{activeModelHighlight.substring}&rdquo;
          </p>
          <p className="mt-1 text-stone-700">{activeModelHighlight.explanation}</p>
        </div>
      )}

      {stage === 'revise' && !improving && (
        <section aria-label="Compare with the model" className="space-y-2 rounded-lg border border-emerald-200 bg-white p-3">
          <div>
            <h4 className="text-sm font-semibold text-emerald-950">
              Compare with the model: find 2 things it does that yours doesn&apos;t
            </h4>
            <p className="text-xs text-stone-600">Choose exactly two before you write Draft 2.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {NOTICING_OPTIONS.map((option) => {
              const selected = noticing.includes(option.id);
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleNoticing(option.id)}
                  disabled={!selected && noticingComplete}
                  className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-medium transition ${
                    selected
                      ? 'border-emerald-600 bg-emerald-100 text-emerald-950'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-emerald-400 disabled:cursor-not-allowed disabled:opacity-50'
                  }`}
                >
                  {selected ? '✓ ' : ''}{option.label}
                </button>
              );
            })}
          </div>
          <p aria-live="polite" className="text-xs font-medium text-stone-600">
            {noticingComplete ? '2 selected — now improve your draft.' : `${noticing.length} of 2 selected`}
          </p>
        </section>
      )}

      {stage === 'revise' && !improving && (
        <div>
          <button
            type="button"
            onClick={handleImproveIt}
            disabled={!noticingComplete}
            className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Improve it
          </button>
        </div>
      )}
    </section>
  )}

    </>
  );

  const feedbackBlock = (
    <>
      {result && (
        <div
          ref={feedbackRef}
          role="status"
          className="space-y-4 rounded-xl border border-stone-200 bg-stone-50 p-4 text-sm"
        >
          {drafts.length === 2 && (
            <div role="tablist" aria-label="Your drafts" className="flex gap-2">
              {draftTabs(drafts).map((tab, index) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeDraft === index}
                  onClick={() => setActiveDraft(index)}
                  className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ${
                    activeDraft === index
                      ? 'bg-indigo-700 text-white'
                      : 'border border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {result.weekRecorded === true && draftCounts(result) && (
            <p className="font-semibold text-emerald-800">
              This counts for Week {lessonContext?.weekNumber}.
            </p>
          )}
          {result.weekRecorded === false && !result.savingFailed && result.saved !== false && (
            <p role="alert" className="font-semibold text-rose-700">
              {tooShortText ?? `We could not count this for Week ${lessonContext?.weekNumber}. Please try again.`}
            </p>
          )}
          {typeof result.passed === 'boolean' && (
            <p className={result.passed ? 'font-semibold text-emerald-700' : 'font-semibold text-amber-700'}>
              {result.passed
                ? "Well done! You can now do this week's goal."
                : 'Review your feedback and try again'}
            </p>
          )}

          {stage === 'skipped' && (
            <p className="rounded-lg border border-stone-200 bg-white px-3 py-2 text-stone-800" data-testid="revision-skipped">
              Second draft skipped. Counted as <strong>with help</strong>. Your reason: {skipped?.reason}
            </p>
          )}

          {result.wordCountTip && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {result.wordCountTip}
            </p>
          )}

          {(() => {
            // A2/A4: scores and comparison go under "More feedback" (inside WritingFeedbackView).
            const cambridgeName: Record<string, string> = {
              content: 'Content',
              communicative_achievement: 'Communicative achievement',
              organisation: 'Organisation',
              language: 'Language',
            };
            const moreScores = result.areas && Object.values(result.areas).some((item) => item.score !== null) ? (
              <section aria-label="How you did (estimate)" className="space-y-2.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-stone-600">
                  {HOW_YOU_DID_ESTIMATE_LABEL}
                </span>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {WRITING_AREAS_META.map((meta) => {
                    const item = result.areas?.[meta.key];
                    if (!item) return null;
                    return (
                      <div
                        key={meta.key}
                        className="space-y-1.5 rounded-lg border border-stone-200 bg-white p-3"
                      >
                        <p className="font-semibold text-stone-900">
                          {meta.label}{' '}
                          <span className="font-normal text-stone-500">({cambridgeName[meta.key]})</span>
                          {': '}
                          <span className="text-indigo-800">{item.score === null ? 'Not marked' : `${item.score}/5 — ${scoreWord(item.score)}`}</span>
                        </p>
                        {meta.key === 'content' && result.contentCapChangedScore && (result.wordCount ?? wordCount) < CONTENT_CAP_WORDS && (
                          <p className="text-sm font-medium text-amber-800">
                            Under {CONTENT_CAP_WORDS} words: Content is capped at {CONTENT_CAP_SCORE} / 5.
                          </p>
                        )}
                        {null /* F2/F6: Good shown once at top level; per-area praise removed to avoid invented/unverified praise. */}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null;

            const moreComparison = (drafts.length === 2 && activeDraft === 1) ? (() => {
              const groups = sameMarkingRules(drafts[0].result, drafts[1].result)
                ? bandChangeGroups(drafts[0].result.areas, drafts[1].result.areas) : [];
              // A3: hide comparison when there is nothing useful to show.
              const hasBandComparison = groups.length > 0;
              const hasTextChange = drafts[0].text.trim() !== drafts[1].text.trim();
              if (!hasBandComparison && !hasTextChange) return null;
              return (
                <div className="rounded-lg border border-indigo-200 bg-white p-3" data-testid="band-changes">
                  <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800">
                    Compared with Draft 1 (estimate)
                  </p>
                  {hasBandComparison ? groups.map((group) => (
                    <p key={group.direction} className="mt-1 text-stone-800">
                      {group.direction}: {group.changes.map((change) => change.text).join(', ')}
                    </p>
                  )) : null}
                  {hasTextChange && (
                    <>
                      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-stone-600">
                        What you changed since Draft 1
                      </p>
                      <ChangedText before={drafts[0].text} after={drafts[1].text} className="mt-1" />
                    </>
                  )}
                </div>
              );
            })() : null;

            // F6: drop repeated "Feedback" paragraph (the corrections + specific next steps already cover it).
            const moreSummary = null;

            // In the week task the button waits for the Compare step, which is
            // where the bar's Next leads; a dead button here would not say why.
            const nextAction = stage === 'revise' && activeDraft === 0 && !improving && (noticingComplete || !weekTask) ? (
              <div>
                <button
                  type="button"
                  onClick={handleImproveIt}
                  disabled={!noticingComplete}
                  className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Write Draft 2
                </button>
              </div>
            ) : undefined;

            return (result.corrected || result.b2Text || (result.b2Upgrades?.length ?? 0) > 0
              || (Array.isArray(result.corrections) && Array.isArray(result.b2Upgrades))) ? (
              <WritingFeedbackView
                data={result}
                draftText={drafts[activeDraft]?.text ?? ''}
                onSpeak={onSpeak}
                nextAction={nextAction}
                moreScores={moreScores}
                moreComparison={moreComparison}
                moreSummary={moreSummary}
                weekNumber={weekNum}
              />
            ) : (
              <>
                {nextAction}
                {(moreScores || moreComparison || moreSummary) ? (
                  <MoreFeedbackSection>
                    {moreScores}
                    {moreComparison}
                    {moreSummary}
                  </MoreFeedbackSection>
                ) : null}
              </>
            );
          })()}

          {stage === 'revise' && activeDraft === 0 && (
            <section aria-label="Skip the second draft" className="space-y-2 rounded-lg border border-stone-200 bg-white p-3">
              {!skipOpen ? (
                <button
                  type="button"
                  onClick={() => setSkipOpen(true)}
                  disabled={loading}
                  className="inline-flex min-h-11 items-center text-sm font-semibold text-stone-700 underline disabled:opacity-50"
                >
                  Skip the second draft
                </button>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="skip-reason" className="block text-sm font-medium text-stone-800">
                    Why are you skipping it? (counts as &ldquo;with help&rdquo;)
                  </label>
                  <textarea
                    id="skip-reason"
                    rows={2}
                    maxLength={SKIP_REASON_MAX}
                    disabled={loading}
                    value={skipReason}
                    onChange={(event) => setSkipReason(event.target.value)}
                    className="w-full rounded-lg border border-stone-300 p-2 text-sm"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSkip}
                      disabled={loading}
                      className="min-h-11 rounded-xl bg-stone-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      Save reason and finish
                    </button>
                    {skipMessage && <span className="text-sm text-stone-700">{skipMessage}</span>}
                  </div>
                </div>
              )}
            </section>
          )}

          {Array.isArray(result.notes) && result.notes.some((note) => filterWritingAdvice(note, { prompt: activePrompt, learnerText: drafts[activeDraft]?.text ?? text })) && (
            <ul className="list-disc space-y-1 pl-5 text-stone-700">
              {result.notes.map((note, index) => {
                const safe = filterWritingAdvice(note, { prompt: activePrompt, learnerText: drafts[activeDraft]?.text ?? text });
                return safe ? <li key={index}>{safe}</li> : null;
              })}
            </ul>
          )}
        </div>
      )}
    </>
  );

  // The week task lists its final steps from the start, so "Step 1 of 6" stays
  // "of 6": a step that is not open yet is `later`, a finished one stays for
  // reading, and a skipped Draft 2 is `skipped`. The free Lab has no list, so it
  // shows only the blocks that apply now.
  const writingSteps: FlowStep[] = [];
  const later = (key: 'feedback' | 'compare' | 'draft2' | 'finish'): FlowStep => (
    { key, label: WRITING_STEP_LABELS[key], later: true, done: false, content: null }
  );
  if ((editable || weekTask) && paragraphPrompts.length > 0) {
    writingSteps.push({
      key: 'plan',
      label: WRITING_STEP_LABELS.plan,
      nextPrimary: true,
      // The plan is done once the learner has started writing: a returning learner with a saved draft should not be sent back
      // to the plan, and the plan stays one tap away in its collapsed row.
      done:
        text.trim().length > 0
        || countedDrafts.length > 0,
      content: planBlock,
    });
  }
  if (editable || weekTask) {
    writingSteps.push({
      key: 'draft1',
      label: WRITING_STEP_LABELS.draft1,
      done: countedDrafts.length > 0,
      opensNext: true,
      content: draftOneFinished ? draftOneReadingBlock : improving ? draftOneSavedBlock : draftOneBlock,
    });
  }
  if (result) {
    writingSteps.push({
      key: 'feedback',
      label: WRITING_STEP_LABELS.feedback,
      // Reading feedback saves nothing, so it is finished when the learner
      // moves past it (this browser) rather than by a database row.
      // A finished task has no more to do here, on any device.
      done: !editable,
      nextPrimary: stage !== 'revise' || Boolean(modelText),
      content: feedbackBlock,
    });
  } else if (weekTask) {
    writingSteps.push(later('feedback'));
  }
  if (modelText || (weekTask && !editable)) {
    writingSteps.push({
      key: 'compare',
      label: WRITING_STEP_LABELS.compare,
      // Selecting the two noticing points does not finish this step: the
      // learner still needs to choose Improve it. Mark it done only when that
      // action opens the self-check and Draft 2 steps.
      done: improving || stage === 'complete',
      nextPrimary: stage !== 'revise',
      content: modelText ? modelBlock : <p className="text-sm text-stone-700">The model answer is not available right now.</p>,
    });
  } else if (weekTask) {
    writingSteps.push(later('compare'));
  }
  if (editable && improving && selfCheckCriteria.length > 0) {
    writingSteps.push({
      key: 'selfCheck',
      label: WRITING_STEP_LABELS.selfCheck,
      // The reminders never block a submission, so this step never becomes the
      // step a reload lands on.
      optional: true,
      done: selfChecked.length > 0,
      nextPrimary: true,
      content: selfCheckBlock,
    });
  }
  if (editable && improving) {
    writingSteps.push({
      key: 'draft2',
      label: WRITING_STEP_LABELS.draft2,
      done: countedDrafts.length >= 2,
      content: draftTwoBlock,
    });
  } else if (weekTask && stage === 'complete') {
    writingSteps.push({ key: 'draft2', label: WRITING_STEP_LABELS.draft2, done: true, content: draftTwoSavedBlock });
  } else if (weekTask && stage === 'skipped') {
    writingSteps.push({ key: 'draft2', label: WRITING_STEP_LABELS.draft2, skipped: true, done: false, content: null });
  } else if (weekTask) {
    writingSteps.push(later('draft2'));
  }

  if (weekTask && (stage === 'complete' || stage === 'skipped') && result) {
    const last = countedDrafts.at(-1);
    const fix = result.corrections?.[0];
    writingSteps.push({
      key: 'finish',
      label: WRITING_STEP_LABELS.finish,
      done: false,
      nextPrimary: true,
      content: (
        <EndScreen
          title="Writing finished"
          score={stage === 'complete'
            ? `You wrote two drafts for Week ${weekNum}.`
            : `You wrote one draft for Week ${weekNum}. It counts as “with help”.`}
          well={writingPositive(result, last?.text ?? '', weekNum) || null}
          review={fix && <>Write “{fix.corrected_sentence}”</>}
          next={weekTask.next}
        />
      ),
    });
  } else if (weekTask) {
    writingSteps.push(later('finish'));
  }

  const taskBlock = (
    <>
      {compactLesson ? (
        <p className="text-sm leading-6 text-stone-700">
          <span className="font-semibold text-stone-900">Task:</span> {activePrompt}
        </p>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">
              Writing
              {lessonContext?.mode === 'drill'
                ? ' · Guided task'
                : isWeeklyTask
                  ? ` · Week ${lessonContext?.weekNumber} task · Counts for Week ${lessonContext?.weekNumber}`
                  : ' · Free practice · doesn’t count for the week'}
            </span>
            <p data-testid="writing-lab-prompt" className="mt-1 text-sm font-medium text-stone-800">{activePrompt}</p>
            {safetyNote && <p className="mt-1 text-sm font-medium text-amber-900">{safetyNote}</p>}
          </div>
          {onSpeak && (
            <button
              type="button"
              onClick={() => onSpeak(activePrompt)}
              className="shrink-0 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700"
            >
              Listen
            </button>
          )}
        </div>
      )}

      {!compactLesson && (lessonContext?.targetGrammar?.length ?? 0) > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
            Grammar to try
          </p>
          <ul className="space-y-1">
            {lessonContext?.targetGrammar?.map((item) => (
              <li
                key={item}
                className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-3 py-1.5 text-sm text-indigo-950"
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}

      {wordLists.filter((list) => list.words.length > 0).map((list) => (
        <div key={list.title} className="space-y-1.5" data-testid="writing-word-list">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">
            {list.title}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {list.words.map((keyword) => {
              const examples = featuredExampleFor(keyword);
              return (
                <span
                  key={keyword}
                  className="rounded-lg border border-stone-200 bg-stone-100 px-2.5 py-1 text-sm font-medium text-stone-800"
                >
                  <span className="block">{keyword}</span>
                  {examples.length > 0 && (
                    <span className="block text-xs font-normal text-stone-600">{examples.join(' · ')}</span>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      ))}

      <WritingTaskInputs inputEmail={inputEmail} callForArticles={callForArticles} />

      {/* Matching grammar-practice sentences, folded away */}
      {matchingGrammarIdeas.length > 0 && (
        <details className="rounded-xl border border-stone-200 bg-stone-50 p-3.5">
          <summary className="cursor-pointer text-sm font-semibold text-stone-800">
            Your grammar-practice sentences ({matchingGrammarIdeas.length})
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">
            {matchingGrammarIdeas.map((idea, index) => (
              <li key={`${index}:${idea}`}>{idea}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
  const noticeBlock = (
    <>
      {stage === 'complete' && (
        <p role="status" data-testid="revision-complete" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900">
          {bothSaved ? (
            <>Done ✓ Both drafts are saved — see them in <a href="/portfolio" className="underline">My work</a></>
          ) : (
            <>Both drafts were checked. {LEARNER_MESSAGES.saveFailed}</>
          )}
        </p>
      )}
      {/* One message about My work: the "both drafts" line above already says it. */}
      {savedCount > 0 && !(stage === 'complete' && bothSaved) && (
        <p className="text-xs font-medium text-emerald-800" data-testid="writing-saved-coach">
          {savedCount === 1
            ? 'Your last piece for this task is saved on your account. Read it in My work.'
            : `You have ${savedCount} saved pieces for this task. Read them in My work.`}{' '}
          <a href="/portfolio" className="underline">My work</a>
        </p>
      )}
      {error && error !== WRITING_OWN_WORDS && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {feedbackDown && draft.textSaved ? PROVIDER_FAILURE_MESSAGES.savedText : error}
        </p>
      )}
    </>
  );

  if (weekTask) {
    return (
      <TaskStepFlow
        flow={`week-${weekNum}-writing`}
        ariaLabel={`Writing steps for Week ${weekNum}`}
        label="Writing"
        week={weekNum ?? 1}
        next={weekTask.next}
        steps={writingSteps}
        requestedStep={requestedStep}
        // The task is open on the first step and one tap away on the others.
        intro={({ first }) => (
          <>
            {noticeBlock}
            {first && editable ? taskBlock : (
              <details className="rounded-control border border-line p-3">
                <summary className="min-h-11 cursor-pointer py-2 text-small font-semibold text-primary">Show the task and useful words</summary>
                <div className="mt-2 space-y-4">{taskBlock}</div>
              </details>
            )}
          </>
        )}
        footer={weekTask.footer}
      />
    );
  }

  return (
    <div className={compactLesson ? 'space-y-3' : 'space-y-4'}>
      {taskBlock}
      {noticeBlock}
      {writingSteps.map((step) => (
        <div key={step.key} className="space-y-3">
          {step.content}
        </div>
      ))}
    </div>
  );
}
