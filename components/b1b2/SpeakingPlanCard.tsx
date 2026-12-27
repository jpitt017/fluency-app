'use client';

import { useState, type ReactNode } from 'react';
import PlanningTimer from './PlanningTimer';
import ReadyBox from './ReadyBox';
import type { SpeakingRoute } from '@/lib/curriculum/speaking-route.mjs';
import { showsPlanPoints, speakingStarterMode, type SupportLevel } from '@/lib/curriculum/support-level.mjs';

type Props = {
  part: 'part2' | 'part3';
  goal: string;
  prompt?: string;
  phrases?: string[];
  route?: SpeakingRoute | null;
  /** Scaffolding fade (1.18): full starters, behind "Need help?", points only or prompt only. */
  supportLevel?: SupportLevel;
  /** The one plan instruction, shown above the points. */
  planCopy?: string;
  /** Plan points that get a note box under their own heading (1.22). */
  noteLabels?: string[];
  renderNote?: (label: string) => ReactNode;
  children?: ReactNode;
};

export default function SpeakingPlanCard({
  part, goal, prompt = '', phrases = [], route = null, supportLevel = 'full', planCopy = '', noteLabels = [], renderNote, children,
}: Props) {
  const [notes, setNotes] = useState('');

  if (part === 'part3') {
    return (
      <details className="rounded-lg border border-indigo-100 bg-white/90 px-3 py-1.5 text-sm">
        <summary className="min-h-8 cursor-pointer py-1 font-semibold text-indigo-900">My notes ▾</summary>
        <label className="block pb-2 text-xs text-stone-600">
          Notes for the discussion
          <ReadyBox className="mt-1 min-h-14 w-full rounded-md border border-indigo-200 p-2 text-sm">
            <textarea
              aria-label="Part 3 notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={600}
              rows={2}
              className="mt-1 max-h-20 w-full resize-y overflow-y-auto rounded-md border border-indigo-200 p-2 text-sm"
            />
          </ReadyBox>
        </label>
      </details>
    );
  }

  return (
    <section
      data-testid="speaking-plan-card"
      aria-label="Plan before Part 2"
      className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 sm:p-4"
    >
      <h3 className="text-sm font-bold text-indigo-900">Plan before your talk</h3>
      {(route?.prompt || prompt) && <p className="text-sm text-stone-800"><strong>Prompt:</strong> {route?.prompt || prompt}</p>}
      {route?.safetyNote && <p className="text-sm font-medium text-amber-900">{route.safetyNote}</p>}
      {planCopy && <p className="text-sm text-stone-700">{planCopy}</p>}
      <PlanningTimer />
      {route && showsPlanPoints(supportLevel) ? (
        <>
          <ol aria-label="Speaking plan" className="list-none space-y-1.5 pl-0 text-sm text-stone-800">
            {route.route.map((item, index) => {
              const starters = speakingStarterMode(supportLevel);
              return (
                <li key={item.step} className="rounded-lg border border-indigo-100 bg-white p-2">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="font-medium text-indigo-950">{index + 1} · {item.step}</span>
                    {starters === 'shown' && <span className="break-words text-xs text-stone-500">{item.language}</span>}
                  </p>
                  {starters === 'behind-help' && (
                    <details className="text-xs text-stone-600">
                      <summary className="min-h-8 cursor-pointer py-1 font-semibold text-indigo-800">Need help?</summary>
                      <span className="break-words">{item.language}</span>
                    </details>
                  )}
                  {renderNote && noteLabels.includes(item.step) && renderNote(item.step)}
                </li>
              );
            })}
          </ol>
          {route.languageNote && <p className="text-xs font-medium text-indigo-800">{route.languageNote}</p>}
        </>
      ) : !route ? (
        <>
          <p className="text-sm text-stone-800"><strong>Goal:</strong> {goal}.</p>
          {phrases.length > 0 && <p className="text-sm text-stone-800"><strong>Key phrases:</strong> {phrases.join(' · ')}</p>}
        </>
      ) : null}
      {children}
      {route && (
        <div className="text-sm text-stone-800">
          <strong>After you record:</strong>
          <ul aria-label="After-recording checklist" className="mt-1 space-y-0.5">
            {route.checklist.map((item) => <li key={item} className="text-xs text-stone-600">☐ {item}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
