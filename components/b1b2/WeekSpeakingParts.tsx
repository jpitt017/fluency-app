'use client';

import SpeakingLab from '@/components/labs/SpeakingLab';
import ConversationalSpeakingLab from '@/components/labs/ConversationalSpeakingLab';
import { PART1_GOOD_ANSWER, PART1_HEADER, PART1_WARMUP_COPY } from '@/lib/b1b2/speaking-plan.mjs';
import type { SpeakingParts } from '@/lib/curriculum/details';
import { supportLevelForWeek } from '@/lib/curriculum/support-level.mjs';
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
    <section aria-label="Part 1 optional warm-up" className="rounded-xl border border-stone-200 bg-stone-50/70 p-4">
      <h3 className="text-sm font-semibold text-stone-900">{PART1_HEADER(week)}</h3>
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
          hidePromptText
        />
      </div>
    </section>
  );
}

/** Shown before Part 4 in Weeks 1–4 (Grammar Plan, 22 Dec 2026). */
export const PART4_USEFUL_PHRASES = [
  'I think… because…',
  'For me, the main thing is…',
  'It depends on…',
  'I agree, but…',
];

const PART3_KEY_PHRASES = [
  'I think...',
  "That's a good point, but...",
  'So, shall we go with...?',
];

export function SpeakingPart3And4({
  week,
  parts,
  initialConversation,
}: {
  week: number;
  parts: SpeakingParts;
  /** Kept for API compat; Part 3 uses fixed discussion phrases (D9). */
  usefulPhrases?: string[];
  initialConversation: SavedPart3Conversation;
}) {
  const followUpPrompt = `Answer these follow-up questions in a little more detail (about 2 minutes): ${parts.followUpQuestions.map((q, i) => `${i + 1}) ${q}`).join(' ')}`.trim();
  const showPart4Phrases = supportLevelForWeek(week) === 'full';
  // D9: Part 3 uses discussion phrases, never the Part 2 route/notice phrases.
  const part3KeyLanguage = PART3_KEY_PHRASES;

  return (
    <div className="space-y-3">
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
            keyLanguage={part3KeyLanguage}
            initialConversation={initialConversation}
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
            {showPart4Phrases && (
              <p data-testid="part4-useful-phrases" className="text-sm text-stone-800">
                <strong>Useful phrases:</strong> {PART4_USEFUL_PHRASES.join(' · ')}
              </p>
            )}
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
