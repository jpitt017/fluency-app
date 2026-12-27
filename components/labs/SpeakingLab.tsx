'use client';

import { useAnnounceRecording } from '@/components/b1b2/useRecordingSignal';
import { useEffect, useRef, useState } from 'react';
import type { LessonLabContext } from './LessonLabContext';
import type { LabSpeakingTopic } from '@/lib/curriculum/lab-topics.mjs';
import type { SpeakingRoute } from '@/lib/curriculum/speaking-route.mjs';
import SpeakingFeedbackDetails from '@/components/b1b2/SpeakingFeedbackDetails';
import SpeakingPlanCard from '@/components/b1b2/SpeakingPlanCard';
import { part2PlanGoal } from '@/lib/b1b2/speaking-plan.mjs';
import { speakingRouteForWeek } from '@/lib/curriculum/speaking-route.mjs';
import { SECONDARY_ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import type { ShortSpeakingFeedback } from '@/lib/b1b2/speaking-feedback.mjs';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import { KEPT_RECORDING_DISCARD_WARNING, keptRecordingMessage, RECORD_AGAIN } from '@/lib/b1b2/kept-recording.mjs';
import TalkTimer from '@/components/b1b2/TalkTimer';
import KeptRecordingPanel from '@/components/b1b2/KeptRecordingPanel';
import { useKeptRecording, type KeptRecording } from '@/components/b1b2/useKeptRecording';
import { speakForMinutesLabel } from '@/lib/curriculum/learner-messages.mjs';

interface SpeakingFeedback extends ShortSpeakingFeedback {
  attemptId?: string | null;
  transcript?: string;
  improvedResponse?: string;
  feedback?: string;
  tips?: string[];
  transcriptionNote?: string;
  passed?: boolean;
  modelAnswer?: string | null;
  weekRecorded?: boolean | null;
}

interface SpeakingLabProps {
  sessionTitle?: string;
  speakingFocus?: string;
  pronunciationFocus?: string;
  keyLanguage?: string[];
  lessonContext?: LessonLabContext;
  unlockedModel?: string | null;
  grammarWeek?: number;
  partType?: 'questions_about_you' | 'long_turn' | 'follow_up';
  recordButtonLabel?: string;
  /** Present only on /labs: a rotated topic owns its prompt, plan and week. */
  labTopic?: LabSpeakingTopic;
  onAnotherTopic?: () => void;
  anotherTopicDisabled?: boolean;
  /** The weekly Part 1 shows its instruction once, above this lab (Task 49, 1.25). */
  hidePromptText?: boolean;
}

export default function SpeakingLab({
  speakingFocus,
  pronunciationFocus,
  keyLanguage = [],
  lessonContext,
  unlockedModel = null,
  grammarWeek,
  partType,
  recordButtonLabel = 'Start recording',
  labTopic,
  onAnotherTopic,
  anotherTopicDisabled = false,
  hidePromptText = false,
}: SpeakingLabProps) {
  const [isRecording, setIsRecording] = useState(false);
  useAnnounceRecording(isRecording);
  // Until it is checked, the recording exists only on this page.
  const { kept, hold, retrying, failed, drop } = useKeptRecording({ recording: isRecording });
  const [isStarting, setIsStarting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [feedback, setFeedback] = useState<SpeakingFeedback | null>(null);
  const [hasSeenFeedback, setHasSeenFeedback] = useState(false);
  const feedbackStartRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!feedback) return;
    feedbackStartRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    feedbackStartRef.current?.focus({ preventScroll: true });
  }, [feedback]);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const startingRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationRef = useRef<number | null>(null);
  const languages = labTopic?.phrases ?? lessonContext?.targetVocabulary ?? keyLanguage;
  const evaluationWeek = labTopic?.week ?? grammarWeek;
  const talkWeek = labTopic?.talkWeek ?? lessonContext?.weekNumber ?? grammarWeek;
  const labRoute: SpeakingRoute | null = labTopic ? {
    week: labTopic.week,
    prompt: labTopic.prompt,
    route: labTopic.plan,
    checklist: labTopic.checklist,
    safetyNote: labTopic.safetyNote,
  } : null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
      const audio = audioContextRef.current;
      if (audio && audio.state !== 'closed') void audio.close();
      audioContextRef.current = null;
    };
  }, []);

  useEffect(
    () => () => {
      if (recordingUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(recordingUrl);
      }
    },
    [recordingUrl],
  );

  function drawVisualizer(analyser: AnalyserNode) {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const draw = () => {
      animationRef.current = requestAnimationFrame(draw);
      analyser.getByteFrequencyData(data);
      context.clearRect(0, 0, canvas.width, canvas.height);
      const width = canvas.width / data.length;
      data.forEach((value, index) => {
        context.fillStyle = '#059669';
        context.fillRect(
          index * width,
          canvas.height - (value / 255) * canvas.height,
          Math.max(1, width - 1),
          (value / 255) * canvas.height,
        );
      });
    };
    draw();
  }

  function stopVisualizer() {
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    const context = audioContextRef.current;
    if (context && context.state !== 'closed') void context.close();
    audioContextRef.current = null;
  }

  async function evaluateAudio(item: KeptRecording) {
    const { blob, generation } = item;
    setIsAnalyzing(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('audio', blob, 'lesson-recording.webm');
      if (lessonContext?.weekNumber) form.set('weekNumber', String(lessonContext.weekNumber));
      if (evaluationWeek) form.set('grammarWeek', String(evaluationWeek));
      if (partType) form.set('partType', partType);
      if (labTopic) form.set('source', 'labs');
      form.set(
        'prompt',
        lessonContext?.prompt ?? speakingFocus ?? 'General B1 → B2 English speaking practice',
      );
      form.set('targetPhrase', [...(lessonContext?.targetGrammar ?? []), ...languages].join(', '));
      const response = await fetch('/api/speaking/evaluate', { method: 'POST', headers: { [DELETION_EPOCH_HEADER]: generation }, body: form });
      const data = (await response.json().catch(() => null)) as (SpeakingFeedback & { error?: string; code?: string }) | null;
      if (!response.ok || !data) {
        // Deleted on another device: clear this page's stored state and show
        // the page-wide reload notice; the message below says the same.
        console.error('[speaking] evaluation failed:', data?.error ?? response.status);
        if (noticeDataDeletedElsewhere(response.status, data)) setError(data?.error ?? null);
        else failed(item, keptRecordingMessage(response.status, data?.error));
        return;
      }
      drop();
      setRecordingUrl(URL.createObjectURL(blob));
      setFeedback(data);
      setHasSeenFeedback(true);
      lessonContext?.onComplete?.({ transcript: data.transcript, passed: data.passed });
    } catch (caught) {
      console.error('[speaking] evaluation failed:', caught);
      failed(item, keptRecordingMessage(null));
    } finally {
      setIsAnalyzing(false);
    }
  }

  async function startRecording() {
    if (startingRef.current || mediaRecorderRef.current?.state === 'recording') return;
    const deletionEpoch = browserDeletionGeneration();
    setError(null);
    setFeedback(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(
        'Audio recording is not supported in this browser. Try a current desktop or mobile browser.',
      );
      return;
    }
    startingRef.current = true;
    setIsStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const audio = new AudioContext();
      audioContextRef.current = audio;
      const analyser = audio.createAnalyser();
      analyser.fftSize = 64;
      audio.createMediaStreamSource(stream).connect(analyser);
      drawVisualizer(analyser);
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (mediaRecorderRef.current === recorder) mediaRecorderRef.current = null;
        stopVisualizer();
        if (!mountedRef.current) return;
        const recordedBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (!recordedBlob.size) {
          setIsAnalyzing(false);
          setError('No recording was made. Please try again.');
          return;
        }
        await evaluateAudio(hold(recordedBlob, deletionEpoch, undefined));
      };
      recorder.start();
      setIsRecording(true);
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      mediaRecorderRef.current = null;
      if (mountedRef.current) {
        setError('Microphone access denied or unavailable. Check your browser permissions.');
      }
      stopVisualizer();
    } finally {
      startingRef.current = false;
      if (mountedRef.current) setIsStarting(false);
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current?.state === 'recording') {
      setIsAnalyzing(true);
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  }

  function trySavingAgain() {
    if (!kept) return;
    retrying(kept);
    void evaluateAudio(kept);
  }

  function anotherTopic() {
    if (kept && !window.confirm(KEPT_RECORDING_DISCARD_WARNING)) return;
    onAnotherTopic?.();
  }

  const showKept = Boolean(kept?.message) && !isRecording && !isStarting;
  const exampleText = feedback?.modelAnswer || unlockedModel;
  const showExampleFirst = Boolean(feedback?.showExampleFirst && exampleText);

  // Task 20: the weekly long-turn fallback in Labs gets the same planning
  // card as the week page. Part 1 and Part 4 keep their own focused flow.
  const showPlanCard = !partType || partType === 'long_turn';

  return (
    <div className="space-y-4">
      {showPlanCard && (
        <>
          {labTopic && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p data-testid="lab-topic-source" aria-label="Topic source" className="text-xs font-semibold text-indigo-800">
                {labTopic.sourceLabel}
              </p>
              {onAnotherTopic && (
                <button
                  type="button"
                  onClick={anotherTopic}
                  disabled={anotherTopicDisabled || isRecording || isStarting || isAnalyzing}
                  className={SECONDARY_ACTION_BUTTON_CLASS}
                >
                  Another topic
                </button>
              )}
            </div>
          )}
          <SpeakingPlanCard
            part="part2"
            goal={part2PlanGoal(talkWeek)}
            phrases={languages}
            route={labRoute ?? speakingRouteForWeek(lessonContext?.weekNumber ?? grammarWeek)}
          >
            {labTopic && (
              <div className="space-y-1 text-xs text-stone-700">
                {labTopic.grammarFocus && <p><strong>This week:</strong> {labTopic.grammarFocus}</p>}
                {labTopic.pronunciationTip && (
                  <p><strong>Pronunciation tip:</strong> {labTopic.pronunciationTip}</p>
                )}
              </div>
            )}
          </SpeakingPlanCard>
        </>
      )}
      {!labTopic && (lessonContext?.prompt || speakingFocus || languages.length > 0 || lessonContext?.durationSeconds) && (
        <div className="space-y-2 rounded-xl border border-emerald-200/70 bg-emerald-50/70 p-3.5">
          {lessonContext?.prompt && !hidePromptText && <p className="text-sm font-medium text-stone-800">{lessonContext.prompt}</p>}
          {lessonContext?.durationSeconds ? (
            <p className="text-sm text-stone-700">{speakForMinutesLabel(lessonContext.durationSeconds)}</p>
          ) : null}
          {speakingFocus && (
            <p className="text-xs text-stone-700">
              <strong>Fluency:</strong> {speakingFocus}
            </p>
          )}
          {pronunciationFocus && (
            <p className="text-xs text-emerald-900">
              <strong>Pronunciation tip:</strong> {pronunciationFocus}
            </p>
          )}
          {(lessonContext?.targetGrammar?.length ?? 0) > 0 && (
            <div className="space-y-1 text-xs text-stone-700">
              <strong>Grammar to try:</strong>
              <ul className="list-disc space-y-0.5 pl-4">
                {lessonContext?.targetGrammar?.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {languages.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {languages.map((item) => (
                <span
                  key={item}
                  className="rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold leading-4 text-emerald-900"
                >
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {kept && showKept && (
        <KeptRecordingPanel
          kept={kept}
          onRetry={trySavingAgain}
          recordAgain={
            <button type="button" onClick={startRecording} className={SECONDARY_ACTION_BUTTON_CLASS}>{RECORD_AGAIN}</button>
          }
        />
      )}
      {!showKept && (!feedback || isRecording || isAnalyzing || isStarting) && (
        <div className="flex flex-wrap items-center gap-4">
          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              disabled={isAnalyzing || isStarting}
              className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
            >
              {isStarting
                ? 'Starting microphone…'
                : isAnalyzing
                  ? 'Transcribing & analysing…'
                  : recordButtonLabel}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="animate-pulse rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Stop recording
            </button>
          )}
          <canvas
            ref={canvasRef}
            width={160}
            height={36}
            aria-label="Live audio waveform"
            className={`rounded-lg border border-stone-700 bg-stone-900 ${isRecording ? '' : 'hidden'}`}
          />
          {isRecording && (
            <span aria-live="polite" className="text-xs font-medium text-rose-600">
              Recording live…
            </span>
          )}
          {/* Part 1 and Part 4 answers are not the talk. */}
          {isRecording && showPlanCard && <TalkTimer week={talkWeek} />}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {exampleText && showExampleFirst && (
        <details className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <summary className="font-semibold">Another example</summary>
          {feedback?.examplePromptMessage && (
            <p className="text-xs font-semibold text-amber-900">{feedback.examplePromptMessage}</p>
          )}
          <p className="whitespace-pre-line text-sm">{exampleText}</p>
        </details>
      )}

      {feedback && (
        <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
          {lessonContext?.weekNumber && feedback.weekRecorded === true && (
            <p role="status" className="font-semibold text-emerald-800">
              This counts for Week {lessonContext.weekNumber}.
            </p>
          )}
          {lessonContext?.weekNumber && feedback.weekRecorded === false && (
            <p role="alert" className="font-semibold text-rose-700">
              We could not count this for Week {lessonContext.weekNumber}. Please try again.
            </p>
          )}
          {recordingUrl && (
            <div className="space-y-1 rounded-xl border border-stone-200 bg-white p-3">
              <p className="text-sm font-semibold text-stone-900">Your recording</p>
              <audio
                controls
                src={recordingUrl}
                aria-label="Your recording"
                className="w-full max-w-full"
              />
            </div>
          )}
          <div ref={feedbackStartRef} tabIndex={-1} className="scroll-mt-2 outline-none">
          <SpeakingFeedbackDetails
            feedback={feedback}
            showImprovedInline
            ttsKind="attempt"
            ttsId={feedback.attemptId ?? null}
            weekNumber={lessonContext?.weekNumber ?? null}
            afterNextStep={
              !isRecording && !isAnalyzing && !isStarting ? (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={startRecording}
                    className="min-h-11 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-800"
                  >
                    Record again
                  </button>
                </div>
              ) : null
            }
          />
          </div>
        </div>
      )}

      {exampleText && !showExampleFirst && (
        <details className="rounded-xl border border-emerald-200 p-4">
          <summary className="cursor-pointer font-semibold">Another example</summary>
          <p className="mt-2 whitespace-pre-line text-sm">{exampleText}</p>
        </details>
      )}
    </div>
  );
}
