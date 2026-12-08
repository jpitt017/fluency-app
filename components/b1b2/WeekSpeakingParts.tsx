'use client';

import { useState } from 'react';
import SpeakingLab from '@/components/labs/SpeakingLab';
import ConversationalSpeakingLab from '@/components/labs/ConversationalSpeakingLab';
import SpeakingPlanCard from '@/components/b1b2/SpeakingPlanCard';
import { PART1_GOOD_ANSWER, PART1_HEADER, PART1_WARMUP_COPY, part3PlanGoal } from '@/lib/b1b2/speaking-plan.mjs';
import type { SpeakingParts } from '@/lib/curriculum/details';
import type { SavedPart3Conversation } from '@/lib/curriculum/part3-conversation';

export function OptionalPart1Questions({
  week,
  questions,
}: {
  week: number;
  questions: string[];
}) {
  if (!questions.length) return null;
  const promptText = `Answer these two short questions about yourself (about 1 minute): 1) ${questions[0]} 2) ${questions[1] ?? ''}`.trim();

  return (
    <details className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-stone-900">
        {PART1_HEADER(week)}
      </summary>
      <div className="mt-3 space-y-3 border-t border-stone-200/80 pt-3">
        <p className="text-xs text-stone-600">{PART1_WARMUP_COPY}</p>
        <ol className="list-decimal space-y-2 rounded-lg bg-white p-3 pl-7 text-sm font-medium text-stone-800">
          {questions.map((q) => (
            <li key={q} className="space-y-1">
              <span>{q}</span>
              <p className="text-xs font-normal text-stone-500">{PART1_GOOD_ANSWER}</p>
            </li>
          ))}
        </ol>
        <SpeakingLab
          lessonContext={{
            weekNumber: week,
            prompt: promptText,
            mode: 'free',
            durationSeconds: 60,
          }}
          grammarWeek={week}
          partType="questions_about_you"
          recordButtonLabel="Record Part 1 answer"
        />
      </div>
    </details>
  );
}

export function SpeakingPart3And4({
  week,
  parts,
  usefulPhrases = [],
  initialConversation,
}: {
  week: number;
  parts: SpeakingParts;
  usefulPhrases?: string[];
  initialConversation: SavedPart3Conversation;
}) {
  const followUpPrompt = `Answer these follow-up questions in a little more detail (about 2 minutes): 1) ${parts.followUpQuestions[0] ?? ''} 2) ${parts.followUpQuestions[1] ?? ''}`.trim();
  // Task 20: the Part 3 plan card sits outside the discuss-and-decide section
  // (the section's textbox count is pinned by tests) and its notes bar stays
  // on screen while the conversation is recording.
  const [planRecording, setPlanRecording] = useState(false);

  return (
    <div className="space-y-3">
      <SpeakingPlanCard
        part="part3"
        goal={part3PlanGoal(parts.discussAndDecide)}
        phrases={usefulPhrases}
        recording={planRecording}
      />

      {/* Part 3 is a required part of the speaking task: spoken, not typed, and
          not hidden behind an optional disclosure. */}
      <section
        aria-label="Part 3 discuss and decide"
        className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4"
      >
        <h3 className="text-sm font-semibold text-stone-900">
          Part 3 · Discuss and decide · about 3 minutes (required)
        </h3>
        <div className="mt-3 border-t border-indigo-100 pt-3">
          <ConversationalSpeakingLab
            weekNumber={week}
            discussAndDecide={parts.discussAndDecide}
            keyLanguage={usefulPhrases.slice(0, 4)}
            initialConversation={initialConversation}
            planCard={false}
            onRecordingChange={setPlanRecording}
          />
        </div>
      </section>

      {parts.followUpQuestions.length > 0 && (
        <details className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-stone-900">
            Part 4 · Follow-up questions · about 2 minutes (optional)
          </summary>
          <div className="mt-3 space-y-3 border-t border-stone-200/80 pt-3">
            <p className="text-xs text-stone-600">
              Optional follow-up after the conversation. Give reasons and examples for your views.
            </p>
            <ol className="list-decimal space-y-1 rounded-lg bg-white p-3 pl-7 text-sm font-medium text-stone-800">
              {parts.followUpQuestions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ol>
            <SpeakingLab
              lessonContext={{
                weekNumber: week,
                prompt: followUpPrompt,
                mode: 'free',
                durationSeconds: 120,
              }}
              grammarWeek={week}
              partType="follow_up"
              recordButtonLabel="Record Part 4 answer"
            />
          </div>
        </details>
      )}
    </div>
  );
}
