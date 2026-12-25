'use client';

import { useRef, useState } from 'react';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { keptRecordingMessage, RECORD_AGAIN } from '@/lib/b1b2/kept-recording.mjs';
import KeptRecordingPanel from './KeptRecordingPanel';
import { RecordButton } from './SpeakingFeedbackDetails';
import { useKeptRecording, type KeptRecording } from './useKeptRecording';
import type { WeekMediation } from '@/lib/curriculum/syllabus';

interface MediationFeedback {
  /** The answer is saved, but nobody could give feedback on it. */
  unavailable?: boolean;
  attemptId?: string;
  needsReview?: boolean;
  reviewReason?: string | null;
  criteria: { label: string; note: string }[];
  readerNeed: string;
  feedback: string;
  suggestion: string;
}

export default function MediationTask({
  weekNumber,
  task,
}: {
  weekNumber: number;
  task: WeekMediation;
}) {
  const isVoice = /voice message/i.test(task.output);
  const taskKey = `week-${weekNumber}-mediation`;
  const [mode, setMode] = useState<'voice' | 'text'>(isVoice ? 'voice' : 'text');
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState<MediationFeedback | null>(null);
  const [disputed, setDisputed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  // Kept on this page until the voice message has its feedback.
  const { kept, hold, retrying, failed, drop } = useKeptRecording({ recording });
  // The words of the kept recording, so a second try does not use AI twice.
  const heard = useRef<{ url: string; transcript: string } | null>(null);

  async function requestFeedback(submission: string, submissionMode: 'voice' | 'text', generation = browserDeletionGeneration(), voice?: KeptRecording) {
    const notSaved = (status: number | null, message: string) => {
      if (voice) failed(voice, keptRecordingMessage(status, message));
      else setError(message);
    };
    setLoading(true);
    setError(null);
    setFeedback(null);
    setDisputed(false);
    try {
      const response = await fetch('/api/mediation/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [DELETION_EPOCH_HEADER]: generation },
        body: JSON.stringify({
          text: submission,
          prompt: task.prompt,
          output: task.output,
          source: task.source,
          scale: task.scale,
          level: task.level,
          week: weekNumber,
          taskKey,
          mode: submissionMode,
        }),
      });
      const data = (await response.json().catch(() => null)) as (MediationFeedback & { error?: string }) | null;
      if (!response.ok || !data) {
        console.error('[mediation] feedback failed:', data?.error ?? response.status);
        notSaved(response.status, data?.error || 'Something went wrong. Please try again, or message your teacher.');
        return;
      }
      setFeedback(data);
      if (voice) drop();
    } catch (caught) {
      console.error('[mediation] feedback failed:', caught);
      notSaved(null, 'Something went wrong. Please try again, or message your teacher.');
    } finally {
      setLoading(false);
    }
  }

  async function disputeFeedback() {
    if (!feedback?.attemptId || disputed) return;
    setLoading(true);
    try {
      const response = await fetch('/api/mediation/dispute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId: feedback.attemptId }),
      });
      const data = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !data) {
        console.error('[mediation] report failed:', data?.error ?? response.status);
        setError(data?.error || 'Something went wrong. Please try again, or message your teacher.');
        return;
      }
      setDisputed(true);
    } catch (caught) {
      console.error('[mediation] report failed:', caught);
      setError('Something went wrong. Please try again, or message your teacher.');
    } finally {
      setLoading(false);
    }
  }

  /** Turn the recording into words, then ask for feedback. It stays here if either step fails. */
  async function sendVoice(item: KeptRecording) {
    setLoading(true);
    setError(null);
    try {
      let transcript = heard.current?.url === item.url ? heard.current.transcript : '';
      if (!transcript) {
        const form = new FormData();
        form.set('audio', item.blob, 'mediation.webm');
        form.set('prompt', task.prompt);
        form.set('targetPhrase', `${task.scale}, ${task.level}`);
        // Transcription-only: 2 units, no speaking rubric or pronunciation score.
        const transcription = await fetch('/api/speaking/transcribe', { method: 'POST', headers: { [DELETION_EPOCH_HEADER]: item.generation }, body: form });
        const data = (await transcription.json().catch(() => null)) as { transcript?: string; error?: string } | null;
        if (!transcription.ok || !data) {
          noticeDataDeletedElsewhere(transcription.status, data);
          console.error('[mediation] recording check failed:', data?.error ?? transcription.status);
          failed(item, keptRecordingMessage(transcription.status, data?.error));
          return;
        }
        if (!data.transcript) {
          failed(item, 'We could not hear any words. Please try again or write your answer.');
          return;
        }
        transcript = data.transcript;
        heard.current = { url: item.url, transcript };
        setText(transcript);
      }
      await requestFeedback(transcript, 'voice', item.generation, item);
    } catch (caught) {
      console.error('[mediation] recording check failed:', caught);
      failed(item, keptRecordingMessage(null));
    } finally {
      setLoading(false);
    }
  }

  function handleRecorded(blob: Blob, generation: string) {
    void sendVoice(hold(blob, generation, undefined));
  }

  function trySavingAgain() {
    if (!kept) return;
    retrying(kept);
    void sendVoice(kept);
  }

  return (
    <section aria-label={`Week ${weekNumber} mediation task`} className="space-y-4 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-800">
          Recommended · 10 minutes
        </span>
        <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-stone-600">
          Does not affect unlocking
        </span>
        <span className="text-[11px] text-stone-600">{task.scale} · {task.level}</span>
      </div>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700">Mediation task</p>
        <p className="mt-1.5 text-sm leading-6 text-stone-800">{task.prompt}</p>
        <p className="mt-1 text-xs text-stone-600">
          Source: {task.source} · Output: {task.output}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        <button
          type="button"
          disabled={recording}
          onClick={() => setMode('voice')}
          className={`rounded-full border px-3 py-1.5 font-semibold ${mode === 'voice' ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-stone-300 bg-white text-stone-700'}`}
        >
          Record voice message
        </button>
        <button
          type="button"
          disabled={recording}
          onClick={() => setMode('text')}
          className={`rounded-full border px-3 py-1.5 font-semibold ${mode === 'text' ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-stone-300 bg-white text-stone-700'}`}
        >
          Type instead
        </button>
      </div>

      {mode === 'voice' ? (
        <div className="flex flex-wrap items-center gap-3">
          {kept?.message ? (
            <KeptRecordingPanel
              kept={kept}
              disabled={loading || recording}
              onRetry={trySavingAgain}
              recordAgain={<RecordButton label={RECORD_AGAIN} disabled={loading} onRecordingChange={setRecording} onRecorded={handleRecorded} />}
            />
          ) : (
            <RecordButton primary label={loading ? 'Checking…' : 'Start recording'} disabled={loading} onRecordingChange={setRecording} onRecorded={handleRecorded} />
          )}
          <span className="text-xs text-stone-600">Target length: {task.output}</span>
        </div>
      ) : (
        <textarea
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={`Write your ${(task.output ?? 'response').toLowerCase()} here…`}
          className="w-full rounded-xl border border-stone-300 bg-white p-3.5 text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
        />
      )}

      {mode === 'text' && (
        <button
          type="button"
          onClick={() => requestFeedback(text, 'text')}
          disabled={loading || !text.trim()}
          className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? 'Checking…' : 'Get mediation feedback'}
        </button>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {feedback?.unavailable && (
        <p role="status" data-testid="mediation-unavailable" className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-800">
          We can&rsquo;t give you feedback right now. Your answer is saved, and your teacher can read it.
        </p>
      )}

      {feedback && !feedback.unavailable && (
        <div role="status" className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 text-sm">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-stone-500">Four criteria</p>
            <ul className="mt-2 space-y-1.5">
              {feedback.criteria.map((item) => (
                <li key={item.label}>
                  <strong className="font-semibold text-stone-900">{item.label}:</strong>{' '}
                  <span className="text-stone-700">{item.note}</span>
                </li>
              ))}
            </ul>
          </div>
          {feedback.readerNeed && (
            <p className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">
              Did the reader get what they need? {feedback.readerNeed}
            </p>
          )}
          {feedback.feedback && <p className="text-stone-700">{feedback.feedback}</p>}
          {feedback.suggestion && <p className="text-xs text-stone-600">Next time: {feedback.suggestion}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 pt-3 text-xs text-stone-600">
            <span>Saved to your mediation practice log.</span>
            {feedback.needsReview && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                Teacher check: {feedback.reviewReason?.replace(/_/g, ' ') ?? 'flagged'}
              </span>
            )}
            <button
              type="button"
              disabled={loading || disputed || !feedback.attemptId}
              onClick={() => void disputeFeedback()}
              className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              {disputed ? 'Flagged for teacher' : 'I think this is right'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
