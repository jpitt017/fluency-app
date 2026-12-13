'use client';

import { useMemo, useState } from 'react';
import WritingLab, { type WritingLabProps } from './WritingLab';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { nextItemId, parseRecentIds, pushRecentId } from '@/lib/curriculum/lab-topic-rotation.mjs';
import type { ServerDraft } from './useWorkDraft';
import type { WritingLabTask } from '@/lib/curriculum/writing-lab-tasks.mjs';

const TYPES = ['informal email', 'formal email', 'review', 'article', 'essay'];
const RECENT_KEY = 'fluency-labs-writing-recent-tasks';

function readRecent(key: string) {
  try { return parseRecentIds(window.localStorage.getItem(key)); } catch { return []; }
}
function writeRecent(key: string, ids: string[]) {
  try { window.localStorage.setItem(key, JSON.stringify(ids)); } catch { /* storage is optional */ }
}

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
  const [type, setType] = useState(TYPES[0]);
  const key = useMemo(() => `${RECENT_KEY}:${learnerId || 'guest'}`, [learnerId]);
  const active = tasks.find((task) => task.id === activeId) ?? null;
  const matching = tasks.filter((task) => task.type === type);
  const available = matching.some((task) => task.id !== activeId);

  function chooseAnother() {
    if (!available) return;
    // Switching does not discard the shared Labs draft. Explain this before
    // changing the task, so words written for one prompt are not mistaken for another.
    if (!window.confirm('Change task? Your existing draft will be kept. An earlier practice draft may appear in the writing box.')) return;
    const recent = activeId ? pushRecentId(readRecent(key), activeId) : readRecent(key);
    const next = nextItemId(matching, activeId, recent);
    if (!next) return;
    setActiveId(next);
    writeRecent(key, pushRecentId(recent, next));
  }

  const extraProps: WritingLabProps | null = active ? {
    signedIn,
    initialDraft: initialLabDraft,
    labGrammarWeek: week,
    labTaskId: active.id,
    lessonContext: {
      mode: 'free',
      prompt: active.prompt,
      // H2: lab prompts carry their own prompt-type grammar, not the week's narrative grammar.
      targetGrammar: active.grammarToTry?.length ? active.grammarToTry : [],
      targetVocabulary: active.targetWords,
    },
    wordRange: active.wordRange,
    planFrame: active.plan.map((step, index) => ({
      paragraph: `P${index + 1}` as 'P1' | 'P2' | 'P3' | 'P4',
      whatToSay: step.whatToSay,
      language: [step.starter],
    })),
    // H3: a "Use" example sentence per starter.
    usefulLanguage: active.plan.map((step, index) => ({ phrase: step.starter, paragraph: index + 1, example: step.example || '' })),
  } : null;
  const currentProps = extraProps ?? weeklyProps;
  return (
    <div className="space-y-4">
      <p className="text-xs font-semibold text-indigo-700">{active ? `Extra task · ${active.type.charAt(0).toUpperCase()}${active.type.slice(1)}${activeId === defaultTaskId ? ` · Week ${week}` : ''}` : `Task from Week ${week}`}</p>
      {countsForWeek && !active && <p className="text-xs font-semibold text-emerald-800">This task counts for Week {week}.</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm font-semibold text-stone-700">
          Choose a writing type
          <select value={type} onChange={(event) => setType(event.target.value)} className="mt-1 block min-h-11 rounded-lg border border-stone-300 bg-white px-3 text-sm">
            {TYPES.map((item) => <option key={item} value={item}>{item.charAt(0).toUpperCase() + item.slice(1)}</option>)}
          </select>
        </label>
        <button type="button" onClick={chooseAnother} disabled={!available} className={SECONDARY_ACTION_BUTTON_CLASS}>Another task</button>
        {!available && <span className="text-xs text-stone-600">No other task of this type is available yet.</span>}
      </div>
      {active && <p className="text-sm text-stone-600">Reader: {active.reader}. Purpose: {active.purpose}.</p>}
      {currentProps ? <WritingLab key={activeId || `week-${week}`} {...currentProps} /> : <p role="status" className="text-sm text-stone-600">This week&apos;s writing task is not available yet. Choose an extra task above.</p>}
    </div>
  );
}
