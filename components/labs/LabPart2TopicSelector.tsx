'use client';

import { useEffect, useMemo, useState } from 'react';
import SpeakingLab from '@/components/labs/SpeakingLab';
import type { LabSpeakingTopic } from '@/lib/curriculum/lab-topics.mjs';
import {
  LAB_TOPIC_RECENT_KEY,
  nextItemId,
  parseRecentIds,
  pushRecentId,
} from '@/lib/curriculum/lab-topic-rotation.mjs';

interface LabPart2TopicSelectorProps {
  topics: LabSpeakingTopic[];
  defaultTopicId: string | null;
  learnerId?: string | null;
  unlockedModel?: string | null;
}

function storageKey(learnerId: string | null | undefined) {
  return `${LAB_TOPIC_RECENT_KEY}:${learnerId || 'guest'}`;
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

/**
 * Labs-only Part 2 selector. The page still server-renders the current week's
 * task first; localStorage is read after hydration and only affects the next
 * "Another topic" selection. Week-page SpeakingLab instances never receive
 * these props and keep their existing task/recording flow.
 */
export default function LabPart2TopicSelector({
  topics,
  defaultTopicId,
  learnerId,
  unlockedModel = null,
}: LabPart2TopicSelectorProps) {
  const initialId = topics.some((topic) => topic.id === defaultTopicId)
    ? defaultTopicId as string
    : topics[0]?.id ?? '';
  const [activeId, setActiveId] = useState(initialId);
  const key = useMemo(() => storageKey(learnerId), [learnerId]);
  const activeTopic = topics.find((topic) => topic.id === activeId) ?? topics[0] ?? null;

  useEffect(() => {
    const recent = safeReadRecent(key);
    safeWriteRecent(key, initialId ? pushRecentId(recent, initialId) : recent);
  }, [initialId, key]);

  function chooseAnotherTopic() {
    if (!activeTopic) return;
    const recentWithCurrent = pushRecentId(safeReadRecent(key), activeTopic.id);
    const nextId = nextItemId(topics, activeTopic.id, recentWithCurrent);
    if (!nextId) return;
    setActiveId(nextId);
    safeWriteRecent(key, pushRecentId(recentWithCurrent, nextId));
  }

  if (!activeTopic) {
    return <p role="status" className="text-sm text-stone-600">No speaking topics are available yet.</p>;
  }

  return (
    <SpeakingLab
      key={activeTopic.id}
      lessonContext={{
        prompt: activeTopic.prompt,
        targetGrammar: activeTopic.grammarFocus ? [activeTopic.grammarFocus] : [],
        targetVocabulary: activeTopic.phrases,
        mode: 'free',
      }}
      grammarWeek={activeTopic.week}
      pronunciationFocus={activeTopic.pronunciationTip}
      unlockedModel={unlockedModel}
      labTopic={activeTopic}
      onAnotherTopic={chooseAnotherTopic}
      anotherTopicDisabled={topics.length < 2}
    />
  );
}
