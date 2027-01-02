'use client';

import ReportFeedback from '@/components/b1b2/ReportFeedback';
import MoreFeedbackSection from '@/components/b1b2/MoreFeedbackSection';
import { highlightChanges, NOT_SURE_MESSAGE, writingFeedbackDisplay } from '@/lib/b1b2/writing-revision.mjs';
import { learnerFacingText, orderedStrengths, praisablePhrases, specificWritingNextStep } from '@/lib/b1b2/writing-feedback-quality.mjs';
import { WRITING_FEEDBACK_INSTRUCTION } from '@/lib/curriculum/learner-instructions.mjs';
import { deterministicVerifiedPositive } from '@/lib/b1b2/speaking-quality.mjs';
import { keyPhrasesForWeek } from '@/lib/curriculum/pronunciation-focus.mjs';

/** What the writing check returns for one draft (see /api/writing/correct). */
export interface WritingCorrectionItem {
  original: string;
  corrected_sentence: string;
  explanation: string;
  error_category?: string;
}

export interface WritingAreaItem {
  /** Null: the AI gave no mark for this area. */
  score: number | null;
  strength: string;
  improvement: string;
}

export interface WritingUpgrade {
  original: string;
  b2: string;
  reason: string;
  kind?: string;
  newLanguage?: string;
}

export interface WritingDevelopmentPoint {
  area: 'content' | 'organisation';
  label: string;
  advice: string;
  reason: string;
}

export interface WritingFeedbackData {
  submissionId?: string | null;
  corrected?: string;
  correctedAvailable?: boolean;
  possibleMistake?: boolean;
  taskTips?: string[];
  b2Upgrades?: WritingUpgrade[];
  b2Text?: string;
  closingNote?: string | null;
  feedback?: string;
  developmentPoint?: WritingDevelopmentPoint | null;
  /** Up to three fixes for "Fix these in Draft 2". */
  corrections?: WritingCorrectionItem[];
  /** Every fix in Better: one error for each pair (missing in old feedback). */
  allCorrections?: Array<Omit<WritingCorrectionItem, 'explanation'> & { explanation?: string }>;
  /** Draft 2 only: what was fixed since Draft 1. */
  draftProgress?: { fixed: number; total: number; message: string } | null;
  areas?: {
    content: WritingAreaItem;
    communicative_achievement: WritingAreaItem;
    organisation: WritingAreaItem;
    language: WritingAreaItem;
  };
  /** The marking rules behind these marks. Old feedback has none. */
  marksVersion?: number;
  wordCount?: number;
  contentCappedUnder100?: boolean;
  wordCountTip?: string | null;
  contentCapChangedScore?: boolean;
  targetWordFeedback?: {
    usedCount: number;
    total: number;
    used: string[];
    missing: string[];
    swaps: string[];
    message: string;
  } | null;
}

type Segment = { type: 'same' | 'added' | 'removed'; text: string };

/** Learner text with the changes highlighted (added words only, in the new text). */
export function ChangedText({ before, after, className = '' }: { before: string; after: string; className?: string }) {
  const segments = (highlightChanges(before, after) as Segment[]).filter((segment) => segment.type !== 'removed');
  return (
    <p className={`whitespace-pre-line leading-7 text-stone-900 ${className}`} data-testid="changed-text">
      {segments.map((segment, index) => {
        const isBreak = /^\n+$/.test(segment.text);
        const next = segments[index + 1];
        const nextIsBreak = next ? /^\n+$/.test(next.text) : true;
        const suffix = (!isBreak && !nextIsBreak) ? ' ' : '';
        if (isBreak) return <span key={index}>{segment.text}</span>;
        if (segment.type === 'added') {
          return (
            <mark
              key={index}
              data-change="added"
              className="rounded bg-amber-100 px-0.5 font-semibold text-stone-950 underline decoration-amber-600 decoration-2 underline-offset-2"
            >
              {segment.text}{suffix}
            </mark>
          );
        }
        return <span key={index}>{segment.text}{suffix}</span>;
      })}
    </p>
  );
}

/** One upgrade's B2 sentence, with the new language highlighted. */
function changedSpan(before: string, after: string): { before: string; after: string } {
  const b = String(before ?? '').trim();
  const a = String(after ?? '').trim();
  if (!b || !a || b === a) return { before: b, after: a };
  let i = 0;
  while (i < b.length && i < a.length && b[i].toLowerCase() === a[i].toLowerCase()) i++;
  let j = 0;
  while (j < b.length - i && j < a.length - i && b[b.length - 1 - j].toLowerCase() === a[a.length - 1 - j].toLowerCase()) j++;
  let bStart = i;
  let bEnd = b.length - j;
  let aStart = i;
  let aEnd = a.length - j;
  while (bStart > 0 && /\S/.test(b[bStart - 1])) bStart--;
  while (bEnd < b.length && /\S/.test(b[bEnd])) bEnd++;
  while (aStart > 0 && /\S/.test(a[aStart - 1])) aStart--;
  while (aEnd < a.length && /\S/.test(a[aEnd])) aEnd++;
  const bs = b.slice(bStart, bEnd).trim();
  const as = a.slice(aStart, aEnd).trim();
  // If the span is almost the whole thing, keep the whole thing (more readable).
  if (!bs && !as) return { before: b, after: a };
  if (bs.length > b.length * 0.85 && as.length > a.length * 0.85) return { before: b, after: a };
  return { before: bs || b, after: as || a };
}

function b2FocusLabel(kind?: string): string | null {
  if (kind === 'linker') return 'Cohesion';
  if (kind === 'vocabulary') return 'Precise vocabulary';
  return null;
}

function UpgradeSentence({ upgrade }: { upgrade: WritingUpgrade }) {
  const segments = highlightChanges(upgrade.original, upgrade.b2) as Segment[];
  return (
    <p className="mt-1 font-medium text-emerald-950">
      {segments
        .filter((segment) => segment.type !== 'removed')
        .map((segment, index) => (segment.type === 'added' ? (
          <mark key={index} data-change="new-language" className="rounded bg-emerald-100 px-0.5 font-bold">
            {segment.text}{' '}
          </mark>
        ) : (
          <span key={index}>{segment.text} </span>
        )))}
    </p>
  );
}

/** A1 ① one specific, honest positive from the answer. F2: must quote words that exist in the learner's text. */
export function writingPositive(data: WritingFeedbackData, draftText: string, weekNumber: number | null): string {
  // The week's own linkers and structures come first (Task 44).
  const candidates = orderedStrengths(data.areas);
  for (const c of candidates) {
    const s = String(c ?? "").trim();
    if (!s) continue;
    if (/^(good effort|well done|great job|nice work|good work|excellent|good|very good)[!. ]*$/i.test(s)) continue;
    // F2: verify quoted words exist in learner text (normalised).
    const quotes = [
      ...[...s.matchAll(/[“"]([^”"]+)[”"]/g)].map((m) => m[1]),
      ...[...s.matchAll(/[‘']([^’']{2,})[’']/g)].map((m) => m[1]),
    ];
    const unique = [...new Set(quotes.map((q) => q.trim()).filter(Boolean))];
    if (unique.length === 0) continue;
    const src = String(draftText ?? '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ');
    const ok = unique.every((q) => src.includes(String(q).toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim()));
    if (ok) return s;
  }
  // F2 fallback: deterministic verified positive (key phrase the learner actually used).
  const phrases = praisablePhrases(draftText, weekNumber ? keyPhrasesForWeek(weekNumber) : [], data.allCorrections ?? data.corrections);
  const deterministic = deterministicVerifiedPositive(draftText, {
    keyPhrases: phrases,
    corrections: data.allCorrections ?? data.corrections ?? [],
  });
  if (deterministic) return deterministic;
  // Last resort: truthful, non-grammar-specific acknowledgement (never false grammar praise).
  const said = String(draftText ?? '').trim();
  if (said.length >= 10) return 'You answered the task and got your message across.';
  return '';
}

/**
 * The feedback for one draft: estimated bands, up to 3 main points
 * (Your words → Better + reason), the closing note, Corrected, Make it B2 and
 * Your text at B2.
 */
export default function WritingFeedbackView({
  data,
  draftText,
  onSpeak,
  nextAction,
  moreScores,
  moreComparison,
  moreSummary,
  weekNumber = null,
}: {
  data: WritingFeedbackData;
  /** The learner's text for this draft, used to highlight changes. */
  draftText: string;
  onSpeak?: (text: string) => void;
  /** A1: main next action (e.g. "Write Draft 2"), shown after fixes. */
  nextAction?: React.ReactNode;
  /** A2: scores ("How you did"), rendered inside More feedback. */
  moreScores?: React.ReactNode;
  /** A2: comparison with previous try, rendered inside More feedback. */
  moreComparison?: React.ReactNode;
  /** A2: summary feedback text, rendered inside More feedback. */
  moreSummary?: React.ReactNode;
  /** Week number for deterministic verified-praise fallback (F2). */
  weekNumber?: number | null;
}) {
  const rawDevelopmentPoint = data.developmentPoint ?? null;
  const developmentPoint = rawDevelopmentPoint
    && specificWritingNextStep(rawDevelopmentPoint.advice, { learnerText: draftText })
    ? rawDevelopmentPoint
    : null;
  // The server ranks them; spelling is always last (older feedback too).
  const mainPoints = [...(data.corrections ?? [])]
    .sort((a, b) => Number(a.error_category === 'spelling') - Number(b.error_category === 'spelling'))
    .slice(0, developmentPoint?.area === 'content' ? 2 : 3);
  const showDevelopmentPoint = Boolean(developmentPoint)
    && (developmentPoint?.area === 'content' || mainPoints.length < 3);
  const upgrades = data.b2Upgrades ?? [];
  const corrected = data.corrected ?? '';
  const display = writingFeedbackDisplay({
    draftText,
    corrected,
    correctedAvailable: data.correctedAvailable,
    possibleMistake: data.possibleMistake === true,
    corrections: data.corrections,
    upgrades: data.b2Upgrades,
    b2Text: data.b2Text ?? '',
  });
  const positive = writingPositive(data, draftText, weekNumber);
  const hasMore =
    (data.taskTips ?? []).length > 0 ||
    Boolean(data.targetWordFeedback?.message) ||
    Boolean(moreScores) ||
    Boolean(moreComparison) ||
    Boolean(moreSummary) ||
    Boolean(data.closingNote) ||
    upgrades.length > 0 ||
    (display.showB2Text && Boolean(data.b2Text));

  return (
    <div className="space-y-4" data-testid="writing-feedback">
      {data.draftProgress?.message && (
        <p data-testid="draft-progress" className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-950">
          {data.draftProgress.message}
        </p>
      )}

      {/* A1 ① one specific, honest positive */}
      {positive && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
          <strong>Good:</strong> {positive}
        </p>
      )}

      {/* A1 ② Fix these in Draft 2 (up to 3, changed words only) */}
      {(showDevelopmentPoint || mainPoints.length > 0) && (
        <section aria-label="Fix these first" className="space-y-2">
          <h3 className="text-sm font-semibold text-stone-900">Fix these in Draft 2</h3>
          <p className="text-xs text-stone-600">{WRITING_FEEDBACK_INSTRUCTION}</p>
          <ol className="space-y-2">
            {mainPoints.map((item, index) => {
              const span = changedSpan(item.original, item.corrected_sentence);
              return (
              <li key={`${index}:${item.original}`} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <p className="text-stone-600">
                  <strong>Your words:</strong> {span.before}
                </p>
                <p className="mt-1 font-medium text-emerald-900">
                  <span aria-hidden="true">→ </span><strong>Better:</strong> {span.after}
                </p>
                <p className="mt-1 text-stone-700">{learnerFacingText(item.explanation)}</p>
              </li>
              );
            })}
            {showDevelopmentPoint && developmentPoint && (
              <li data-testid="writing-development-point" className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-sm">
                <p className="font-semibold text-indigo-950">
                  {developmentPoint.label}
                </p>
                <p className="mt-1 text-stone-800">
                  <strong>Do this:</strong> {learnerFacingText(developmentPoint.advice)}
                </p>
                <p className="mt-1 text-stone-600">{learnerFacingText(developmentPoint.reason)}</p>
              </li>
            )}
          </ol>
        </section>
      )}

      {/* A1 ③ main next action */}
      {nextAction}

      {/* A1: Your words → Better (corrected) */}
      {display.showCorrected && (
        <section aria-label="Corrected" className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Your words → Better</span>
            {onSpeak && (
              <button type="button" onClick={() => onSpeak(corrected)} className="text-sm text-indigo-700">
                Listen
              </button>
            )}
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-3">
            <ChangedText before={draftText} after={corrected} />
          </div>
          <p className="text-xs text-stone-600">We corrected the clearest mistakes. Your teacher may find more.</p>
          <ReportFeedback kind="writing" feedbackId={data.submissionId} edits={(data.corrections ?? []).map(item => ({ before: item.original, after: item.corrected_sentence }))} />
          {display.showHighlightCaption && <p className="text-xs text-stone-500">Highlighted words are the changes.</p>}
        </section>
      )}

      {/* Task 48a: nothing to correct → the learner's text, unchanged */}
      {(display.showNoCorrections || display.showNotSure) && (
        <section aria-label="Corrected" className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Your words → Better</span>
            {onSpeak && (
              <button type="button" onClick={() => onSpeak(draftText)} className="text-sm text-indigo-700">
                Listen
              </button>
            )}
          </div>
          {display.showNotSure
            ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">{NOT_SURE_MESSAGE}</p>
            : <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">No corrections needed</p>}
          <p className="whitespace-pre-line rounded-lg border border-stone-200 bg-white p-3">{draftText.trim()}</p>
        </section>
      )}

      {/* A2: everything else under one collapsed "More feedback" control */}
      {hasMore && <MoreFeedbackSection>
        {(data.taskTips ?? []).length > 0 && (
          <section aria-label="Tips for this task" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
            <h3 className="font-semibold">Tips for this task</h3>
            <ul className="mt-1 list-disc space-y-1 pl-5">{data.taskTips?.slice(0, 2).map((tip) => <li key={tip}>{tip}</li>)}</ul>
          </section>
        )}

        {data.targetWordFeedback?.message && (
          <section aria-label="Target words" className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-800">
            <p className="font-semibold text-stone-900">Target words</p>
            <p className="mt-1">{data.targetWordFeedback.message}</p>
          </section>
        )}

        {moreScores}

        {moreComparison}

        {moreSummary}

        {data.closingNote && (
          <p data-testid="closing-note" className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700">
            {data.closingNote}
          </p>
        )}

        {upgrades.length > 0 && (
          <section aria-label="Make it B2" className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Make it B2</p>
            <ul className="space-y-2">
              {upgrades.map((upgrade, index) => (
                <li key={`${index}:${upgrade.original}`} className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-sm">
                  {b2FocusLabel(upgrade.kind) && (
                    <span className="mb-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900">
                      {b2FocusLabel(upgrade.kind)}
                    </span>
                  )}
                  <p className="text-stone-600">
                    <strong>Your words:</strong> {upgrade.original}
                  </p>
                  <p><strong className="text-stone-700">B2 version:</strong></p>
                  <UpgradeSentence upgrade={upgrade} />
                  <p className="mt-1 text-stone-700">{upgrade.reason}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {display.showB2Text && data.b2Text && (
          <section aria-label="Your text at B2" className="space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-stone-600">Your text at B2</span>
            <p className="whitespace-pre-line rounded-lg border border-stone-200 bg-white p-3 text-stone-800">{data.b2Text}</p>
          </section>
        )}
      </MoreFeedbackSection>}
    </div>
  );
}
