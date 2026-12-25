'use client';

import { startTransition, useMemo, useState } from 'react';
import WritingLab, { type WritingLabProps } from './WritingLab';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { supportLevelForWeek } from '@/lib/curriculum/support-level.mjs';
import { parseRecentIds, pushRecentId } from '@/lib/curriculum/lab-topic-rotation.mjs';
import {
  buildWritingTaskIndex,
  nextWritingTaskId,
  writingTaskAvailable,
} from '@/lib/curriculum/writing-lab-rotation.mjs';
import type { ServerDraft } from './useWorkDraft';
import type { WritingLabTask } from '@/lib/curriculum/writing-lab-tasks.mjs';

const TYPES = ['informal email', 'formal email', 'review', 'article', 'essay'];
const RECENT_KEY = 'fluency-labs-writing-recent-tasks';

interface Props {
  week: number;
  learnerId: string | null;
  tasks: WritingLabTask[];
  weeklyProps: WritingLabProps | null;
  /** The explicit week link retains its weekly completion semantics. */
  countsForWeek: boolean;
  signedIn: boolean;
  defaultTaskId: string | null;
  initialLabDraft: ServerDraft;
}

export default function WritingLabTaskSelector({ week, learnerId, tasks, weeklyProps, countsForWeek, signedIn, defaultTaskId, initialLabDraft }: Props) {
  const [activeId, setActiveId] = useState(defaultTaskId ?? '');
  const key = useMemo(() => `${RECENT_KEY}:${learnerId || 'guest'}`, [learnerId]);
  // One index per task list, built during render (never per click): the type
  // picker and "Another task" then read it in constant time.
  const index = useMemo(() => buildWritingTaskIndex(tasks), [tasks]);
  const active = useMemo(() => tasks.find((task) => task.id === activeId) ?? null, [tasks, activeId]);
  // The list always names the task on screen: an extra task's type, or the week's own task.
  const type = active?.type ?? TYPES[0];
  const available = writingTaskAvailable(index, type, activeId);

  // Choosing a type shows a task of that type straight away. The empty value is
  // the week's own task, so a learner can always go back to it.
  function chooseType(nextType: string) {
    if (!nextType) startTransition(() => setActiveId(''));
    else showTaskOfType(nextType);
  }

  function readRecent() {
    // localStorage stays inside the click handler (small, never during render).
    try {
      return parseRecentIds(window.localStorage.getItem(key));
    } catch {
      return [] as string[];
    }
  }

  function showTaskOfType(nextType: string) {
    // Switching does not discard the shared Labs draft; the line under the
    // buttons says so before the learner changes anything — a modal confirm
    // blocked the main thread for as long as it was open (INP issue #186).
    const recent = activeId ? pushRecentId(readRecent(), activeId) : readRecent();
    const next = nextWritingTaskId(index, nextType, activeId, recent);
    if (!next) return;
    startTransition(() => setActiveId(next));
    try {
      window.localStorage.setItem(key, JSON.stringify(pushRecentId(recent, next)));
    } catch {
      /* storage is optional */
    }
  }

  function chooseAnother() {
    if (available) showTaskOfType(type);
  }

  // Plan cards and model/editor props are derived once per active task, so
  // switching type never rebuilds them and switching task rebuilds only this.
  const extraProps = useMemo<WritingLabProps | null>(() => (active ? {
    signedIn,
    initialDraft: initialLabDraft,
    labGrammarWeek: week,
    labTaskId: active.id,
    // Writing practice fades with the course like the weekly task (1.18).
    supportLevel: supportLevelForWeek(week),
    lessonContext: {
      mode: 'free',
      prompt: active.prompt,
      // The bank stores grammar that fits this prompt's type (H2), so an extra
      // task never borrows the current week's narrative structures.
      targetGrammar: active.grammar ?? [],
      targetVocabulary: active.targetWords,
    },
    wordRange: active.wordRange,
    planFrame: active.plan.map((step, position) => ({
      paragraph: `P${position + 1}` as 'P1' | 'P2' | 'P3' | 'P4',
      whatToSay: step.whatToSay,
      language: step.starters?.length ? step.starters.map((starter) => starter.phrase) : [step.starter],
    })),
    // Each plan card shows 1–2 sentence starters with a Use example, like the
    // week tasks (H3): the example is that paragraph of the model answer.
    usefulLanguage: active.plan.flatMap((step, position) => {
      const starters = step.starters?.length ? step.starters : [{ phrase: step.starter, example: '' }];
      return starters.map((starter) => ({ phrase: starter.phrase, paragraph: position + 1, example: starter.example }));
    }),
  } : null), [active, week, signedIn, initialLabDraft]);
  const currentProps = extraProps ?? weeklyProps;
  return (
    <div className="space-y-4">
      <p className="text-xs font-semibold text-indigo-700">{active ? `Extra task · ${active.type.charAt(0).toUpperCase()}${active.type.slice(1)}${activeId === defaultTaskId ? ` · Week ${week}` : ''}` : `Task from Week ${week}`}</p>
      {countsForWeek && !active && <p className="text-xs font-semibold text-emerald-800">This task counts for Week {week}.</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold text-stone-700">
          Choose a writing type
          <select value={active ? active.type : ''} onChange={(event) => chooseType(event.target.value)} className="mt-1 block min-h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm">
            {weeklyProps ? <option value="">Week {week} task</option> : !active && <option value="" disabled>Choose a type</option>}
            {TYPES.map((item) => <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>)}
          </select>
        </label>
        <button type="button" onClick={chooseAnother} disabled={!available} className={SECONDARY_ACTION_BUTTON_CLASS}>Another task</button>
        {!available && <span className="text-xs text-stone-600">No other task of this type is available yet.</span>}
      </div>
      {available && (
        <p className="text-xs text-stone-600">
          Your draft keeps your text if you change task.
        </p>
      )}
      {active && <p className="text-sm text-stone-600">Reader: {active.reader}. Purpose: {active.purpose}.</p>}
      {currentProps ? <WritingLab key={activeId || `week-${week}`} {...currentProps} /> : <p role="status" className="text-sm text-stone-600">This week&apos;s writing task is not available yet. Choose an extra task above.</p>}
    </div>
  );
}
