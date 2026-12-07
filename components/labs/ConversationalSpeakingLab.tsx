'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import SpeakingFeedbackDetails, { RecordButton } from '@/components/b1b2/SpeakingFeedbackDetails';
import SpeakingRecording from '@/components/b1b2/SpeakingRecording';
import { playAudioOrSpeak } from '@/lib/b1b2/speech';
import { DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { PART3_MAX_TURNS_PER_WEEK } from '@/lib/b1b2/speaking-part3.mjs';
import type { DiscussAndDecidePart } from '@/lib/curriculum/details';
import type { ShortSpeakingFeedback } from '@/lib/b1b2/speaking-feedback.mjs';
import type { SavedPart3Conversation } from '@/lib/curriculum/part3-conversation';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** Set on the learner's recorded turns: the saved, server-authorised playback route. */
  turnId?: string;
  href?: string;
}

interface ConversationalSpeakingLabProps {
  sessionTitle?: string;
  keyLanguage?: string[];
  weekNumber?: number;
  discussAndDecide?: DiscussAndDecidePart | null;
  initialConversation?: SavedPart3Conversation;
}

interface TurnResponse {
  turnId?: string;
  turnIndex?: number;
  href?: string;
  transcript?: string;
  reply?: string;
  turnsRemaining?: number;
  error?: string;
}

interface DiscussEvalResponse extends ShortSpeakingFeedback {
  attemptId?: string | null;
  discussionSaved?: boolean | null;
  error?: string;
}

/**
 * The spoken "Discuss and decide" part: the partner opens, the learner answers
 * out loud turn by turn (each answer is saved to their account, transcribed and
 * answered), and finishing the discussion gets the full speaking feedback. The
 * typed chat is gone on purpose — Part 3 is a speaking task.
 */
export default function ConversationalSpeakingLab({
  sessionTitle,
  keyLanguage = [],
  weekNumber,
  discussAndDecide = null,
  initialConversation,
}: ConversationalSpeakingLabProps) {
  const initialGreeting =
    discussAndDecide?.openingLine ||
    "Good to meet you! Let's talk through the options together and agree on the best choice. Which one would you start with?";

  const [messages, setMessages] = useState<Message[]>(() => [
    { role: 'assistant', content: initialGreeting },
    ...(initialConversation?.turns ?? []).flatMap((turn): Message[] => [
      { role: 'user', content: turn.transcript, turnId: turn.turnId, href: turn.href },
      ...(turn.reply ? [{ role: 'assistant' as const, content: turn.reply }] : []),
    ]),
  ]);
  const [turnsUsed, setTurnsUsed] = useState(initialConversation?.turnsUsed ?? 0);
  const [finished, setFinished] = useState(initialConversation?.finished ?? false);
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<DiscussEvalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userTurns = messages.filter((m) => m.role === 'user');
  const turnsRemaining = Math.max(0, PART3_MAX_TURNS_PER_WEEK - turnsUsed);

  async function handleTurn(blob: Blob, generation: string) {
    if (sending || turnsRemaining <= 0) return;
    setSending(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('audio', blob, 'part3-turn.webm');
      if (weekNumber) form.set('weekNumber', String(weekNumber));
      form.set('messages', JSON.stringify(messages.map(({ role, content }) => ({ role, content }))));
      if (discussAndDecide) {
        form.set('discuss', JSON.stringify({
          topic: discussAndDecide.topic,
          options: discussAndDecide.options,
          decisionTask: discussAndDecide.decisionTask,
        }));
      } else if (sessionTitle) {
        form.set('scenario', sessionTitle);
      }
      form.set('targetPhrase', keyLanguage.join(', '));
      const res = await fetch('/api/speaking/part3/turn', {
        method: 'POST',
        headers: { [DELETION_EPOCH_HEADER]: generation },
        body: form,
      });
      const data = (await res.json().catch(() => null)) as TurnResponse | null;
      if (!res.ok || !data || typeof data.transcript !== 'string') {
        console.error('[part3] turn failed:', data?.error ?? res.status);
        setError(data?.error || 'Something went wrong. Please try again, or message your teacher.');
        return;
      }
      const next: Message[] = [
        ...messages,
        { role: 'user', content: data.transcript, turnId: data.turnId, href: data.href },
        { role: 'assistant', content: data.reply || '' },
      ];
      setMessages(next);
      setTurnsUsed(data.turnIndex ?? turnsUsed + 1);
      setEvalResult(null);
      if (finished) {
        setFinished(false);
        router.refresh();
      }
      if (data.reply) void playAudioOrSpeak(null, data.reply);
    } catch (err: unknown) {
      console.error('[part3] turn failed:', err);
      setError('Something went wrong. Please try again, or message your teacher.');
    } finally {
      setSending(false);
    }
  }

  async function handleEvaluateDiscussion() {
    if (userTurns.length === 0 || evaluating) return;
    setEvaluating(true);
    setError(null);
    try {
      const transcript = userTurns.map((m) => m.content).join(' ');
      const promptText = discussAndDecide
        ? `${discussAndDecide.topic} (${discussAndDecide.options.join(', ')}). ${discussAndDecide.decisionTask}`
        : sessionTitle || 'Discuss and decide with a speaking partner';
      const res = await fetch('/api/speaking/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          prompt: promptText,
          targetPhrase: keyLanguage.join(', '),
          weekNumber,
          partType: 'discuss_and_decide',
          part3TurnId: userTurns.at(-1)?.turnId,
          optionsList: discussAndDecide?.options ?? [],
          decisionTask: discussAndDecide?.decisionTask ?? '',
        }),
      });
      const data = (await res.json().catch(() => null)) as DiscussEvalResponse | null;
      if (!res.ok || !data) {
        console.error('[part3] evaluation failed:', data?.error ?? res.status);
        setError(data?.error || 'We could not check your work. Please try again.');
        return;
      }
      setEvalResult(data);
      if (weekNumber && (!data.attemptId || data.discussionSaved !== true)) {
        setFinished(false);
        setError('Your feedback is ready, but the finished discussion was not saved. Refresh the page and try again.');
      } else {
        setFinished(true);
        router.refresh();
      }
    } catch (err: unknown) {
      console.error('[part3] evaluation failed:', err);
      setError('We could not check your work. Please try again.');
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-stone-900">
            {discussAndDecide ? 'Discuss and decide' : 'Role-play practice'}
          </h2>
          <p className="mt-0.5 text-xs text-stone-500">
            {discussAndDecide
              ? 'Talk about the five options with your AI partner, react to their ideas, and agree on a choice together (~3 minutes). Speak your answers out loud.'
              : 'Have a spoken conversation with the AI coach. It asks you questions, and you answer out loud.'}
          </p>
        </div>
        {keyLanguage.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {keyLanguage.map((item) => (
              <span
                key={item}
                className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
              >
                {item}
              </span>
            ))}
          </div>
        )}
      </div>

      {discussAndDecide && (
        <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-sm">
          <p className="font-semibold text-stone-900">{discussAndDecide.topic}</p>
          <ul className="flex flex-wrap gap-2" aria-label="Five options to discuss">
            {discussAndDecide.options.map((opt, idx) => (
              <li
                key={opt}
                className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-950"
              >
                {idx + 1}. {opt}
              </li>
            ))}
          </ul>
          <p className="text-xs font-semibold text-indigo-900">
            Decision goal: {discussAndDecide.decisionTask}
          </p>
        </div>
      )}

      <div className="h-72 space-y-3 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-4">
        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[80%] rounded-xl p-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'rounded-br-none bg-indigo-700 text-white'
                  : 'rounded-bl-none border border-stone-200 bg-white text-stone-800 shadow-2xs'
              }`}
            >
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wider opacity-75">
                {msg.role === 'user' ? 'You' : 'Partner'}
              </p>
              <p>{msg.content}</p>
              {msg.role === 'user' && msg.href && (
                <div className="mt-2 rounded-lg bg-indigo-800/60 p-1.5">
                  <SpeakingRecording recordingUrl={msg.href} label={`Your recorded answer ${i > 0 ? `(${userTurns.indexOf(msg) + 1})` : ''}`} />
                </div>
              )}
              {msg.role === 'assistant' && (
                <button
                  type="button"
                  onClick={() => void playAudioOrSpeak(null, msg.content)}
                  className="mt-1.5 rounded-lg border border-stone-200 bg-stone-50 px-2 py-1 text-[11px] font-semibold text-stone-600 hover:bg-stone-100"
                >
                  Listen again
                </button>
              )}
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            <div className="animate-pulse rounded-xl border border-stone-200 bg-white p-3 text-xs text-stone-500">
              Partner is listening and replying…
            </div>
          </div>
        )}
      </div>

      {finished && (
        <p role="status" className="text-sm font-semibold text-emerald-800">Discussion finished and saved.</p>
      )}
      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <RecordButton
          label={sending ? 'Saving your answer…' : userTurns.length === 0 ? 'Record your first answer' : 'Record your next answer'}
          disabled={sending || evaluating || turnsRemaining <= 0}
          onRecorded={(blob, generation) => void handleTurn(blob, generation)}
        />
        <span className="text-xs text-stone-500">
          {turnsRemaining > 0
            ? `${userTurns.length}/${PART3_MAX_TURNS_PER_WEEK} answers recorded — speak, then stop to send.`
            : 'Discussion limit reached for this week — finish and get feedback.'}
        </span>
        {userTurns.length > 0 && (
          <button
            type="button"
            disabled={evaluating || sending}
            onClick={() => void handleEvaluateDiscussion()}
            className="ml-auto rounded-xl border border-indigo-300 bg-white px-4 py-2.5 text-sm font-semibold text-indigo-900 hover:bg-indigo-50 disabled:opacity-50"
          >
            {evaluating ? 'Checking…' : 'Finish and get feedback'}
          </button>
        )}
      </div>

      {evalResult && (
        <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
          <SpeakingFeedbackDetails
            feedback={evalResult}
            showImprovedInline
            ttsKind="attempt"
            ttsId={evalResult.attemptId ?? null}
          />
        </div>
      )}
    </div>
  );
}
