'use client';

import { highlightChanges, improvementSteps, writingFeedbackDisplay } from '@/lib/b1b2/writing-revision.mjs';

/** What the writing check returns for one draft (see /api/writing/correct). */
export interface WritingCorrectionItem {
  original: string;
  corrected_sentence: string;
  explanation: string;
  error_category?: string;
}

export interface WritingAreaItem {
  score: number;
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
  corrected?: string;
  b2Upgrades?: WritingUpgrade[];
  b2Text?: string;
  closingNote?: string | null;
  feedback?: string;
  developmentPoint?: WritingDevelopmentPoint | null;
  corrections?: WritingCorrectionItem[];
  areas?: {
    content: WritingAreaItem;
    communicative_achievement: WritingAreaItem;
    organisation: WritingAreaItem;
    language: WritingAreaItem;
  };
  wordCount?: number;
  contentCappedUnder100?: boolean;
  wordCountTip?: string | null;
}

type Segment = { type: 'same' | 'added' | 'removed'; text: string };

/** Learner text with the changes highlighted (added words only, in the new text). */
export function ChangedText({ before, after, className = '' }: { before: string; after: string; className?: string }) {
  const segments = highlightChanges(before, after) as Segment[];
  return (
    <p className={`whitespace-pre-line leading-7 text-stone-900 ${className}`} data-testid="changed-text">
      {segments
        .filter((segment) => segment.type !== 'removed')
        .map((segment, index) => (segment.type === 'added' ? (
          <mark
            key={index}
            data-change="added"
            className="rounded bg-amber-100 px-0.5 font-semibold text-stone-950 underline decoration-amber-600 decoration-2 underline-offset-2"
          >
            {segment.text}{' '}
          </mark>
        ) : (
          <span key={index}>{segment.text} </span>
        )))}
    </p>
  );
}

/** One upgrade's B2 sentence, with the new language highlighted. */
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

/** "Improve your writing": the same maximum three points shown in detail below. */
export function ImproveWritingPanel({
  corrections,
  developmentPoint = null,
}: {
  corrections: WritingCorrectionItem[];
  developmentPoint?: WritingDevelopmentPoint | null;
}) {
  const languageLimit = developmentPoint ? 2 : 3;
  const steps = improvementSteps(
    corrections.filter((item) => item.error_category !== 'spelling'),
    languageLimit,
  );
  if (!developmentPoint && steps.length === 0) return null;
  return (
    <section aria-label="Improve your writing" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4">
      <h3 className="text-sm font-semibold text-indigo-950">Improve your writing</h3>
      <p className="text-sm text-stone-700">Fix these first in your next draft.</p>
      <ol className="list-decimal space-y-2 pl-5 text-sm text-stone-800">
        {developmentPoint && (
          <li>
            <span className="font-medium">{developmentPoint.label}: {developmentPoint.advice}</span>{' '}
            <span className="text-stone-600">{developmentPoint.reason}</span>
          </li>
        )}
        {steps.map((step) => (
          <li key={step.id}>
            <span className="font-medium">{step.action}.</span> <span className="text-stone-600">{step.reason}</span>
          </li>
        ))}
      </ol>
    </section>
  );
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
}: {
  data: WritingFeedbackData;
  /** The learner's text for this draft, used to highlight changes. */
  draftText: string;
  onSpeak?: (text: string) => void;
}) {
  const developmentPoint = data.developmentPoint ?? null;
  const mainPoints = (data.corrections ?? [])
    .filter((item) => item.error_category !== 'spelling')
    .slice(0, developmentPoint ? 2 : 3);
  const upgrades = data.b2Upgrades ?? [];
  const corrected = data.corrected ?? '';
  const display = writingFeedbackDisplay({
    draftText,
    corrected,
    corrections: data.corrections,
    upgrades: data.b2Upgrades,
    b2Text: data.b2Text ?? '',
    developmentPoint,
  });
  return (
    <div className="space-y-4" data-testid="writing-feedback">
      {display.showNoCorrections && (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          No corrections needed — your text is already above B2.
        </p>
      )}
      {(developmentPoint || mainPoints.length > 0) && (
        <section aria-label="Main points" className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">Main points (up to 3)</p>
          <ul className="space-y-2">
            {developmentPoint && (
              <li data-testid="writing-development-point" className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-3 text-sm">
                <p className="font-semibold text-indigo-950">
                  {developmentPoint.label}
                </p>
                <p className="mt-1 text-stone-800">
                  <strong>Do this:</strong> {developmentPoint.advice}
                </p>
                <p className="mt-1 text-stone-600">{developmentPoint.reason}</p>
              </li>
            )}
            {mainPoints.map((item, index) => (
              <li key={`${index}:${item.original}`} className="rounded-lg border border-stone-200 bg-white p-3 text-sm">
                <p className="text-stone-600">
                  <strong>Your words:</strong> {item.original}
                </p>
                <p className="mt-1 font-medium text-emerald-900">
                  <strong>Better:</strong> {item.corrected_sentence}
                </p>
                <p className="mt-1 text-stone-700">{item.explanation}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.closingNote && (
        <p data-testid="closing-note" className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-700">
          {data.closingNote}
        </p>
      )}

      {display.showCorrected && (
        <section aria-label="Corrected" className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Corrected</span>
            {onSpeak && (
              <button type="button" onClick={() => onSpeak(corrected)} className="text-sm text-indigo-700">
                Listen
              </button>
            )}
          </div>
          <div className="rounded-lg border border-stone-200 bg-white p-3">
            <ChangedText before={draftText} after={corrected} />
          </div>
          {display.showHighlightCaption && <p className="text-xs text-stone-500">Highlighted words are the changes.</p>}
        </section>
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
    </div>
  );
}
