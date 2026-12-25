'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import SpeakingFeedbackDetails, { RecordButton } from '@/components/b1b2/SpeakingFeedbackDetails';
import SpeakingRecording from '@/components/b1b2/SpeakingRecording';
import SpeakingPlanCard from '@/components/b1b2/SpeakingPlanCard';
import { useFeedbackScroll } from '@/components/b1b2/useFeedbackScroll';
import { DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { KEPT_RECORDING_DISCARD_WARNING, keptRecordingMessage, RECORD_AGAIN } from '@/lib/b1b2/kept-recording.mjs';
import KeptRecordingPanel from '@/components/b1b2/KeptRecordingPanel';
import { useKeptRecording, type KeptRecording } from '@/components/b1b2/useKeptRecording';
import { ACTION_BUTTON_CLASS, SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { PART3_MAX_TURNS_PER_WEEK } from '@/lib/b1b2/speaking-part3.mjs';
import { isAgreementSummary, isLikelyNonEnglishTurn } from '@/lib/b1b2/part3-partner-behaviour.mjs';
import {
  PART3_REPORT_PROMPT,
  SELF_CHECK_ITEMS,
  SELF_CHECK_RATINGS,
  part3PlanGoal,
  planKeyPhrases,
  selfCheckSummaryLines,
} from '@/lib/b1b2/speaking-plan.mjs';
import type { DiscussAndDecidePart } from '@/lib/curriculum/details';
import type { ShortSpeakingFeedback } from '@/lib/b1b2/speaking-feedback.mjs';
import type { SavedPart3Conversation } from '@/lib/curriculum/part3-conversation';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  /** Set on the learner's recorded turns: the saved, server-authorised playback route. */
  turnId?: string;
  href?: string;
  /** The audio was deleted after 12 months. */
  deleted?: boolean;
  countsAsEnglish?: boolean;
}

interface ConversationalSpeakingLabProps {
  sessionTitle?: string;
  keyLanguage?: string[];
  weekNumber?: number;
  discussAndDecide?: DiscussAndDecidePart | null;
  initialConversation?: SavedPart3Conversation;
  /** Present only on /labs; week-page Part 3 keeps its existing fixed scenario. */
  onAnotherDiscussion?: () => void;
  anotherDiscussionDisabled?: boolean;
  /** Set only in Practice, where the topics of every published week are open. */
  source?: 'labs';
  /** Labs-only: the old week-scoped turns belong to a retired Part 3 set. */
  historyHidden?: boolean;
}

type FinishStage = 'idle' | 'report' | 'selfcheck';

interface TurnResponse {
  turnId?: string;
  turnIndex?: number;
  href?: string;
  transcript?: string;
  reply?: string;
  turnsUsed?: number;
  turnsRemaining?: number;
  countsAsEnglish?: boolean;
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
  onAnotherDiscussion,
  anotherDiscussionDisabled = false,
  historyHidden = false,
  source,
}: ConversationalSpeakingLabProps) {
  // Use the scenario's authored opening rather than inserting an option
  // fragment into a generic sentence (many options are not noun phrases).
  const initialGreeting = discussAndDecide?.openingLine || "I think we should compare the options because each has a different benefit. What matters most to you?";

  const [messages, setMessages] = useState<Message[]>(() => [
    { role: 'assistant', content: initialGreeting },
    ...(initialConversation?.turns ?? []).flatMap((turn): Message[] => [
      { role: 'user', content: turn.transcript, turnId: turn.turnId, href: turn.href, deleted: turn.deleted },
      ...(turn.reply ? [{ role: 'assistant' as const, content: turn.reply }] : []),
    ]),
  ]);
  const [turnsUsed, setTurnsUsed] = useState(initialConversation?.turnsUsed ?? 0);
  const [finished, setFinished] = useState(initialConversation?.shownFinished ?? initialConversation?.finished ?? false);
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  // An answer or the final report that is not saved yet, on this page only.
  const { kept, hold, retrying, failed, drop } = useKeptRecording<'answer' | 'report'>({ recording });
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<DiscussEvalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Task 20: Finish → one recorded report turn → three self-check ratings →
  // feedback. All of it is client-side state; the report turn itself is an
  // ordinary speaking_part3_turns row (12-turn cap, Delete my data).
  const [finishStage, setFinishStage] = useState<FinishStage>('idle');
  const [reportRecorded, setReportRecorded] = useState(false);
  const [ratings, setRatings] = useState<Record<string, 1 | 2 | 3>>({});
  const conversationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = conversationRef.current;
    if (panel) panel.scrollTop = panel.scrollHeight;
  }, [messages, sending]);
  // The self-check closes as the feedback opens, so bring its first line up.
  const feedbackRef = useRef<HTMLDivElement>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();
  useEffect(() => {
    if (evalResult) scrollFeedbackIntoView(feedbackRef, { always: true });
  }, [evalResult, scrollFeedbackIntoView]);

  const userTurns = messages.filter((m) => m.role === 'user');
  const countsAsEnglish = (message: Message) => message.countsAsEnglish ?? !isLikelyNonEnglishTurn(message.content);
  const englishUserTurns = userTurns.filter(countsAsEnglish);
  const visibleKeyLanguage = planKeyPhrases('part3', keyLanguage);
  const agreementReached = messages.some((message) => message.role === 'assistant' && isAgreementSummary(message.content));
  const turnsRemaining = Math.max(0, PART3_MAX_TURNS_PER_WEEK - turnsUsed);
  const hiddenPriorTurns = historyHidden ? Math.max(0, turnsUsed - userTurns.length) : 0;

  async function sendTurn(item: KeptRecording<'answer' | 'report'>, again = false) {
    const { blob, generation } = item;
    setSending(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('audio', blob, 'part3-turn.webm');
      form.set('saveKey', item.saveKey);
      if (again) form.set('again', '1');
      if (weekNumber) form.set('weekNumber', String(weekNumber));
      if (source) form.set('source', source);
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
      form.set('targetPhrase', visibleKeyLanguage.join(', '));
      const res = await fetch('/api/speaking/part3/turn', {
        method: 'POST',
        headers: { [DELETION_EPOCH_HEADER]: generation },
        body: form,
      });
      const data = (await res.json().catch(() => null)) as TurnResponse | null;
      if (!res.ok || !data || typeof data.transcript !== 'string') {
        console.error('[part3] turn failed:', data?.error ?? res.status);
        if (noticeDataDeletedElsewhere(res.status, data)) setError(data?.error ?? null);
        else failed(item, keptRecordingMessage(res.status, data?.error));
        return;
      }
      drop();
      const next: Message[] = [
        ...messages,
        { role: 'user', content: data.transcript, turnId: data.turnId, href: data.href, countsAsEnglish: data.countsAsEnglish },
        { role: 'assistant', content: data.reply || '' },
      ];
      setMessages(next);
      setTurnsUsed(data.turnsUsed ?? turnsUsed + 1);
      setEvalResult(null);
      if (finished) {
        setFinished(false);
        router.refresh();
      }
      if (item.meta === 'report') {
        // The report turn is an ordinary speaking_part3_turns row, so the 12-turn
        // cap and Delete my data cover it without any extra storage.
        setReportRecorded(true);
        setFinishStage('selfcheck');
      }
    } catch (err: unknown) {
      console.error('[part3] turn failed:', err);
      failed(item, keptRecordingMessage(null));
    } finally {
      setSending(false);
    }
  }

  function handleRecorded(kind: 'answer' | 'report', blob: Blob, generation: string) {
    void sendTurn(hold(blob, generation, kind));
  }

  function trySavingAgain() {
    if (!kept) return;
    retrying(kept);
    void sendTurn(kept, true);
  }

  /** Going on without the unsaved recording is the learner's own choice. */
  function canDiscardKept() {
    if (!kept) return true;
    if (!window.confirm(KEPT_RECORDING_DISCARD_WARNING)) return false;
    drop();
    return true;
  }

  function anotherDiscussion() {
    if (!canDiscardKept()) return;
    onAnotherDiscussion?.();
  }

  /** The unsaved recording takes the place of the button that made it. */
  const keptPanel = (kind: 'answer' | 'report') => kept?.message && kept.meta === kind && (
    <KeptRecordingPanel
      kept={kept}
      disabled={sending || evaluating || recording}
      onRetry={trySavingAgain}
      recordAgain={
        <RecordButton
          label={RECORD_AGAIN}
          disabled={sending || evaluating}
          onRecordingChange={setRecording}
          onRecorded={(blob, generation) => handleRecorded(kind, blob, generation)}
        />
      }
    />
  );

  async function handleEvaluateDiscussion() {
    if (englishUserTurns.length === 0 || evaluating) return;
    setEvaluating(true);
    setError(null);
    try {
      const transcript = englishUserTurns.map((m) => m.content).join(' ');
      const conversationForEvaluation: Message[] = [];
      let skipPartnerReply = false;
      for (const message of messages) {
        if (message.role === 'user') {
          skipPartnerReply = !countsAsEnglish(message);
          if (!skipPartnerReply) conversationForEvaluation.push(message);
        } else if (!skipPartnerReply) {
          conversationForEvaluation.push(message);
        }
      }
      const promptText = discussAndDecide
        ? `${discussAndDecide.topic} (${discussAndDecide.options.join(', ')}). ${discussAndDecide.decisionTask}`
        : sessionTitle || 'Discuss and decide with a speaking partner';
      const res = await fetch('/api/speaking/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript,
          // The full conversation lets the feedback say whether the learner
          // asked a follow-up question and answered a disagreement.
          conversation: conversationForEvaluation.map(({ role, content }) => ({ role, content })),
          prompt: promptText,
          targetPhrase: visibleKeyLanguage.join(', '),
          weekNumber,
          source,
          partType: 'discuss_and_decide',
          part3TurnId: englishUserTurns.at(-1)?.turnId,
          optionsList: discussAndDecide?.options ?? [],
          decisionTask: discussAndDecide?.decisionTask ?? '',
          selfCheckRatings: ratings,
        }),
      });
      const data = (await res.json().catch(() => null)) as DiscussEvalResponse | null;
      if (!res.ok || !data) {
        console.error('[part3] evaluation failed:', data?.error ?? res.status);
        setError(data?.error || 'We could not check your work. Please try again.');
        return;
      }
      setEvalResult(data);
      setFinishStage('idle');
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

  function handleFinish() {
    if (sending || evaluating || recording || !canDiscardKept()) return;
    if (finished) {
      // A restored finished conversation was already reported and rated.
      void handleEvaluateDiscussion();
      return;
    }
    // Once the decision is agreed, no report topic is introduced after the summary.
    // Otherwise the report turn is skippable only when the 12-turn cap is reached.
    if (agreementReached || reportRecorded || turnsRemaining <= 0) setFinishStage('selfcheck');
    else setFinishStage('report');
  }

  const selfCheckComplete = SELF_CHECK_ITEMS.every((item) => ratings[item.id] !== undefined);
  const selfCheckLines = selfCheckSummaryLines(ratings);
  // The week's after-recording checklist travels with the self-check so the
  // learner can run through their plan points before asking for feedback.
  const part3Checklist = ['Suggest an option', 'React to your partner', 'Help decide together', 'Use this week’s key phrases'];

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
        {onAnotherDiscussion && (
          <button
            type="button"
            onClick={anotherDiscussion}
            disabled={anotherDiscussionDisabled || sending || evaluating || finishStage !== 'idle'}
            className={SECONDARY_ACTION_BUTTON_CLASS}
          >
            Another discussion
          </button>
        )}
      </div>

      {discussAndDecide && (
        <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 text-sm">
          <p className="font-semibold text-stone-900">{discussAndDecide.topic}</p>
          <ul className="flex flex-wrap gap-1.5" aria-label="Five options to discuss">
            {discussAndDecide.options.map((opt, idx) => (
              <li
                key={opt}
                className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px] font-medium leading-4 text-indigo-950"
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
      {visibleKeyLanguage.length > 0 && (
        <p aria-label="This week’s key phrases" className="overflow-x-auto whitespace-nowrap text-sm text-stone-700">
          <strong>This week’s key phrases:</strong> {visibleKeyLanguage.join(' · ')}
        </p>
      )}
      {discussAndDecide && (
        <SpeakingPlanCard part="part3" goal={part3PlanGoal(discussAndDecide)} phrases={keyLanguage} />
      )}

      <div ref={conversationRef} aria-label="Conversation" className="h-44 space-y-2 overflow-y-auto rounded-xl border border-stone-200 bg-stone-50 p-2.5 sm:min-h-[40vh]">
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
              {msg.role === 'user' && !countsAsEnglish(msg) && (
                <p className="mt-2 text-xs font-semibold text-indigo-100">Recorded, but not counted as an English answer.</p>
              )}
              {msg.role === 'user' && msg.href && (
                <div className="mt-2 rounded-lg bg-indigo-800/60 p-1.5">
                  <SpeakingRecording recordingUrl={msg.href} deleted={msg.deleted} label={`Your recorded answer ${i > 0 ? `(${userTurns.indexOf(msg) + 1})` : ''}`} />
                </div>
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
        {agreementReached && !finished && (
          <p role="status" className="w-full text-sm font-semibold text-emerald-800">
            You have agreed on the decision. Tap “Finish and get feedback” when you are ready.
          </p>
        )}
        {keptPanel('answer')}
        {!finished && !keptPanel('answer') && (
          <RecordButton
            label={sending ? 'Saving your answer…' : englishUserTurns.length === 0 ? 'Record your first answer' : 'Record your next answer'}
            disabled={sending || evaluating || turnsRemaining <= 0 || agreementReached || Boolean(kept)}
            onRecordingChange={setRecording}
            onRecorded={(blob, generation) => handleRecorded('answer', blob, generation)}
          />
        )}
        {!finished && (
          <span className="text-xs text-stone-500">
            {turnsRemaining > 0
              ? hiddenPriorTurns > 0
                ? `${hiddenPriorTurns} earlier ${hiddenPriorTurns === 1 ? 'turn is' : 'turns are'} not shown under the Week ${weekNumber} topic; ${userTurns.length} new ${userTurns.length === 1 ? 'recording' : 'recordings'} · ${turnsRemaining} turns remain.`
                : `${englishUserTurns.length} English ${englishUserTurns.length === 1 ? 'answer' : 'answers'} · ${userTurns.length} ${userTurns.length === 1 ? 'recording' : 'recordings'} — speak, then stop to send.`
              : historyHidden && hiddenPriorTurns > 0 && englishUserTurns.length === 0
                ? `Week ${weekNumber} has reached its ${PART3_MAX_TURNS_PER_WEEK}-turn limit. Earlier turns are not shown under this topic; choose Another discussion to keep practising.`
                : 'Discussion limit reached for this week — finish and get feedback.'}
          </span>
        )}
        {englishUserTurns.length > 0 && finishStage === 'idle' && (
          <button
            type="button"
            disabled={evaluating || sending}
            onClick={handleFinish}
            className={`ml-auto ${finished ? SECONDARY_ACTION_BUTTON_CLASS : ACTION_BUTTON_CLASS}`}
          >
            {evaluating ? 'Checking…' : 'Finish and get feedback'}
          </button>
        )}
      </div>

      {finishStage === 'report' && (
        <section
          aria-label="Part 3 report turn"
          className="space-y-2 rounded-xl border border-indigo-300 bg-indigo-50 p-4"
        >
          <p className="text-sm font-semibold text-indigo-950">
            One more recording before your feedback
          </p>
          <p className="text-sm text-stone-800">{PART3_REPORT_PROMPT}</p>
          {keptPanel('report') || (
            <RecordButton
              label={sending ? 'Saving your report…' : 'Record your report'}
              disabled={sending || evaluating}
              onRecordingChange={setRecording}
              onRecorded={(blob, generation) => handleRecorded('report', blob, generation)}
            />
          )}
        </section>
      )}

      {finishStage === 'selfcheck' && (
        <section
          aria-label="Self-check before your feedback"
          className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4"
        >
          <p className="text-sm font-semibold text-teal-950">
            Quick self-check before your feedback
          </p>
          <fieldset aria-label="Part 3 checklist" className="space-y-1 rounded-lg border border-teal-100 bg-white p-3">
            <legend className="px-1 text-xs font-bold uppercase tracking-wider text-teal-800">Part 3 checklist · Tick what you did</legend>
            <ul className="space-y-0.5 text-sm text-stone-700">
              {part3Checklist.map((item) => (
                <li key={item}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-1 py-1">
                    <input type="checkbox" className="h-5 w-5 shrink-0 accent-teal-700" />
                    <span>{item}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {SELF_CHECK_ITEMS.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-stone-800">{item.label}</p>
              <div role="group" aria-label={item.label} className="flex gap-1.5">
                {SELF_CHECK_RATINGS.map((rating) => (
                  <button
                    key={rating.value}
                    type="button"
                    aria-pressed={ratings[item.id] === rating.value}
                    aria-label={`${item.label} — ${rating.emoji} ${rating.word}`}
                    onClick={() =>
                      setRatings((current) => ({ ...current, [item.id]: rating.value }))
                    }
                    className={`min-h-11 min-w-11 rounded-lg border px-3 py-1.5 text-lg ${
                      ratings[item.id] === rating.value
                        ? 'border-teal-600 bg-white shadow'
                        : 'border-teal-200 bg-white/70'
                    }`}
                  >
                    {rating.emoji}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!selfCheckComplete || evaluating}
              onClick={() => void handleEvaluateDiscussion()}
              className="rounded-xl border border-teal-600 bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {evaluating ? 'Checking…' : 'See my feedback'}
            </button>
            {!selfCheckComplete && (
              <p className="text-xs text-stone-600">
                Choose one face on each line to see your feedback.
              </p>
            )}
          </div>
        </section>
      )}

      {evalResult && (
        <div ref={feedbackRef} className="scroll-mt-20 rounded-xl border border-stone-200 bg-stone-50 p-4">
          {selfCheckLines.length > 0 && (
            <div aria-label="Your self-check" className="mb-3 space-y-1 rounded-lg border border-teal-200 bg-white p-3">
              <p className="text-sm font-semibold text-teal-950">Your self-check</p>
              <ul className="space-y-0.5 text-sm text-stone-800">
                {selfCheckLines.map((line) => (
                  <li key={line.id}>
                    {line.label} {line.emoji}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <SpeakingFeedbackDetails
            feedback={evalResult}
            showImprovedInline
            ttsKind="attempt"
            ttsId={evalResult.attemptId ?? null}
            weekNumber={weekNumber ?? null}
          />
        </div>
      )}
    </div>
  );
}
