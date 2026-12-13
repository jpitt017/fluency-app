'use client';

import { startTransition, useEffect, useMemo, useState } from 'react';
import ConversationalSpeakingLab from '@/components/labs/ConversationalSpeakingLab';
import type { SavedPart3Conversation } from '@/lib/curriculum/part3-conversation';
import type { LabDiscussionSet } from '@/lib/curriculum/discuss-decide.mjs';
import {
  LAB_DISCUSSION_RECENT_KEY,
  nextItemId,
  parseRecentIds,
  pushRecentId,
} from '@/lib/curriculum/lab-topic-rotation.mjs';

interface LabPart3DiscussionSelectorProps {
  discussions: LabDiscussionSet[];
  defaultDiscussionId: string | null;
  conversationsByWeek: Record<number, SavedPart3Conversation>;
  turnsUsedByWeek: Record<number, number>;
  learnerId?: string | null;
  keyLanguageByWeek?: Record<number, string[]>;
}

function storageKey(learnerId: string | null | undefined) {
  return `${LAB_DISCUSSION_RECENT_KEY}:${learnerId || 'guest'}`;
}

function safeReadRecent(key: string) {
  try {
    return parseRecentIds(window.localStorage.getItem(key));
  } catch {
    return [];
  }
}

function safeWriteRecent(key: string, ids: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Private browsing and storage quotas must not block speaking practice.
  }
}

const EMPTY_CONVERSATION: SavedPart3Conversation = {
  turns: [],
  turnsUsed: 0,
  finished: false,
};

/**
 * Labs-only Part 3 rotation. Each selected set uses its own opening line,
 * options and week number. Weeks 1–4 restore their authored, unchanged history;
 * for weeks 5–32 the previous Lab used generic frames, so only their per-week
 * cap is carried forward and old turns are not shown under a new situation.
 * The week-page component does not receive this selector and remains unchanged.
 */
export default function LabPart3DiscussionSelector({
  discussions,
  defaultDiscussionId,
  conversationsByWeek,
  turnsUsedByWeek,
  learnerId,
  keyLanguageByWeek = {},
}: LabPart3DiscussionSelectorProps) {
  const initialId = discussions.some((set) => set.id === defaultDiscussionId)
    ? defaultDiscussionId as string
    : discussions[0]?.id ?? '';
  const [activeId, setActiveId] = useState(initialId);
  const key = useMemo(() => storageKey(learnerId), [learnerId]);
  const activeDiscussion = discussions.find((set) => set.id === activeId) ?? discussions[0] ?? null;
  const savedConversation = activeDiscussion ? conversationsByWeek[activeDiscussion.week] : null;
  const conversationForActive = !activeDiscussion
    ? EMPTY_CONVERSATION
    : activeDiscussion.week <= 4
      ? {
          ...(savedConversation ?? EMPTY_CONVERSATION),
          turnsUsed: Math.max(savedConversation?.turnsUsed ?? 0, turnsUsedByWeek[activeDiscussion.week] ?? 0),
        }
      : {
          turns: [],
          turnsUsed: turnsUsedByWeek[activeDiscussion.week] ?? 0,
          finished: false,
        };

  useEffect(() => {
    const recent = safeReadRecent(key);
    safeWriteRecent(key, initialId ? pushRecentId(recent, initialId) : recent);
  }, [initialId, key]);

  function chooseAnotherDiscussion() {
    if (!activeDiscussion) return;
    // One small read and one small write, both inside the handler (never render).
    const recentWithCurrent = pushRecentId(safeReadRecent(key), activeDiscussion.id);
    const nextId = nextItemId(discussions, activeDiscussion.id, recentWithCurrent);
    if (!nextId) return;
    // Swapping the conversation is interruptible work, so the tap itself stays
    // under the INP budget (hotfix, issue #186).
    startTransition(() => setActiveId(nextId));
    safeWriteRecent(key, pushRecentId(recentWithCurrent, nextId));
  }

  if (!activeDiscussion) {
    return <p role="status" className="text-sm text-stone-600">No discussions are available yet.</p>;
  }

  return (
    <ConversationalSpeakingLab
      key={activeDiscussion.id}
      weekNumber={activeDiscussion.week}
      discussAndDecide={activeDiscussion}
      keyLanguage={keyLanguageByWeek[activeDiscussion.week] ?? []}
      initialConversation={conversationForActive}
      onAnotherDiscussion={chooseAnotherDiscussion}
      anotherDiscussionDisabled={discussions.length < 2}
      historyHidden={activeDiscussion.week > 4 && (turnsUsedByWeek[activeDiscussion.week] ?? 0) > 0}
    />
  );
}
