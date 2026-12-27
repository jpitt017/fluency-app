'use client';

import { useAnnounceRecording } from './useRecordingSignal';
import { useLocalRecordingUrl } from './useLocalRecordingUrl';
import { respelledSoundText } from '@/lib/b1b2/sound-symbol-text.mjs';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import BritishAudioButton from './BritishAudioButton';
import { SoundTip } from './FeedbackBits';
import TalkTimer from './TalkTimer';
import { SHOW_SOUND_SYMBOLS_LABEL } from '@/lib/curriculum/learner-messages.mjs';
import { cleanSpokenVersion, deterministicVerifiedPositive, hasObviousLeftoverError, specificSpeakingComment, unusedSpeakingNextStep } from '@/lib/b1b2/speaking-quality.mjs';
import { keyPhrasesForWeek } from '@/lib/curriculum/pronunciation-focus.mjs';
import ImprovedAnswerCard from './ImprovedAnswerCard';
import { pickPracticeSentence } from '@/lib/b1b2/speaking-corrections.mjs';
import { browserDeletionGeneration } from '@/lib/b1b2/deletion-epoch.mjs';
import { part3AdviceShown, part3InteractionNote, part3MoreIdeas, part3PartnerLines } from '@/lib/b1b2/speaking-plan.mjs';
import type { ShortSpeakingFeedback } from '@/lib/b1b2/speaking-feedback.mjs';
import { visibleSoundTips } from '@/lib/b1b2/speaking-feedback.mjs';
import { scoreWord } from '@/lib/b1b2/feedback-display.mjs';
import { displayBetter, speakingTip, spokenFixesOnly } from '@/lib/b1b2/spoken-display.mjs';
import MoreFeedbackSection from '@/components/b1b2/MoreFeedbackSection';

const SPEAKING_AREAS_META = [
  {
    key: 'grammar_and_vocabulary' as const,
    label: 'Grammar and words',
    cambridge: 'Grammar and Vocabulary',
    question: 'Did you use clear grammar and the right words?',
    emptyBadge: 'Not marked',
  },
  {
    key: 'discourse_management' as const,
    label: 'Organising your ideas',
    cambridge: 'Discourse Management',
    question: 'Did you speak for long enough and link your ideas?',
    emptyBadge: 'Not marked',
  },
  {
    key: 'pronunciation' as const,
    label: 'Pronunciation',
    cambridge: 'Pronunciation',
    question: 'Could people understand you easily?',
    emptyBadge: 'Not marked',
  },
  {
    key: 'interactive_communication' as const,
    label: 'Talking with your partner',
    cambridge: 'Interactive Communication',
    question: 'Did you answer your partner and keep the talk going?',
    emptyBadge: 'Discuss & decide only',
  },
];

const speakingScoreWord = scoreWord;

/** One browser recording. Nothing leaves the device until onRecorded is called. */
export function RecordButton({ label, disabled, onRecorded, onRecordingChange, primary = false, talkWeek }: { label: string; disabled?: boolean; onRecorded: (blob: Blob, generation: string) => void; onRecordingChange?: (recording: boolean) => void; primary?: boolean; /** The Part 2 talk: show the seconds and this week's target. */ talkWeek?: number }) {
  const [recording, setRecording] = useState(false);
  useAnnounceRecording(recording);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(true);
  const startingRef = useRef(false);
  const recorded = useRef(onRecorded);
  const recordingChanged = useRef(onRecordingChange);
  useEffect(() => {
    recorded.current = onRecorded;
  }, [onRecorded]);
  useEffect(() => {
    recordingChanged.current = onRecordingChange;
  }, [onRecordingChange]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const activeRecorder = recorder.current;
      const wasRecording = activeRecorder?.state === 'recording';
      if (wasRecording && activeRecorder) activeRecorder.stop();
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      // A button that goes away mid-recording must not leave the parent's
      // "recording" state (e.g. the sticky plan notes) switched on.
      if (wasRecording) recordingChanged.current?.(false);
    };
  }, []);
  async function start() {
    if (startingRef.current || recorder.current?.state === 'recording') return;
    // Keep the recording's starting epoch even if another tab deletes data
    // while the microphone permission dialog or recording is open.
    const deletionEpoch = browserDeletionGeneration();
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Audio recording is not supported in this browser.');
      return;
    }
    startingRef.current = true;
    setStarting(true);
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mounted.current) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = input;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const next = new MediaRecorder(input, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      recorder.current = next;
      next.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      next.onstop = () => {
        input.getTracks().forEach((track) => track.stop());
        if (stream.current === input) stream.current = null;
        if (recorder.current === next) recorder.current = null;
        if (!mounted.current) return;
        setRecording(false);
        recordingChanged.current?.(false);
        const blob = new Blob(chunks, { type: next.mimeType || 'audio/webm' });
        if (blob.size) recorded.current(blob, deletionEpoch);
        else setError('No recording was made. Please try again.');
      };
      next.start();
      setRecording(true);
      recordingChanged.current?.(true);
    } catch {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      recorder.current = null;
      if (mounted.current) {
        setError('Microphone access is unavailable. Check your browser permissions.');
      }
    } finally {
      startingRef.current = false;
      if (mounted.current) setStarting(false);
    }
  }
  return (
    <div className="space-y-1">
      {recording ? (
        <button
          type="button"
          onClick={() => recorder.current?.stop()}
          className="min-h-11 rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white"
        >
          Stop recording
        </button>
      ) : (
        <button
          type="button"
          disabled={disabled || starting}
          onClick={() => void start()}
          className={primary
            ? "min-h-11 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-800 disabled:opacity-50"
            : "min-h-11 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-900 disabled:opacity-50"}
        >
          {starting ? 'Starting microphone…' : label}
        </button>
      )}
      {talkWeek && recording && <TalkTimer week={talkWeek} />}
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
    </div>
  );
}

function SoundPractice({ word, label, tip }: { word: string; label: string; tip: string }) {
  const { url, keep } = useLocalRecordingUrl();
  return (
    <li className="space-y-2 rounded-lg bg-white p-3">
      <p>
        <strong>{word}</strong> · {respelledSoundText(label)}
      </p>
      <p><SoundTip text={tip} /></p>
      <div className="flex flex-wrap gap-2">
        <BritishAudioButton text={word} label={`Listen to ${word}`} />
        <RecordButton
          label={`Record ${word}`}
          onRecorded={keep}
        />
      </div>
      {url && (
        <audio
          controls
          src={url}
          aria-label={`Your recording of ${word}`}
          className="max-w-full"
        />
      )}
    </li>
  );
}

/** Task 30 · (c): listen to the model, record it, compare — never marked. */
function WeekFocusPractice({ focus }: { focus: WeekPronunciationFocus }) {
  const { url, keep } = useLocalRecordingUrl();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <BritishAudioButton text={focus.model} audioUrl={focus.modelAudioUrl} label="Listen to the model" />
        <RecordButton
          label="Record this sentence"
          onRecorded={keep}
        />
      </div>
      {url && (
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase text-stone-600">Your recording</p>
          <audio
            controls
            src={url}
            aria-label="Your recording of the model sentence"
            className="max-w-full"
          />
        </div>
      )}
    </div>
  );
}

/** Task 30 · (d): re-record one sentence and play both recordings side by
 *  side. The new recording stays in the browser; the first one plays from the
 *  existing private recording URL. Nothing is scored.
 *  The first player has no visible heading of its own (the old empty label
 *  is gone); its accessible name is still "Your earlier recording". */
function ReRecordSentence({
  sentence,
  originalHref,
  originalSentence,
}: {
  sentence: string;
  originalSentence?: string | null;
  originalHref?: string | null;
}) {
  const { url, keep } = useLocalRecordingUrl();
  return (
    <section
      aria-label="Record this sentence again"
      className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-3.5"
    >
      <div className="space-y-1">
        <h4 className="font-semibold text-violet-950">Record this sentence again</h4>
        <p className="text-sm text-stone-600">
          Say this sentence from your answer once more. Your recording stays private and is not
          marked.
        </p>
        <p className="rounded-lg bg-white p-3 text-stone-900">{sentence}</p>
        {originalSentence && <p className="text-xs text-stone-500">Your words: {originalSentence}</p>}
        <BritishAudioButton text={sentence} />
      </div>
      <RecordButton
        label="Record this sentence"
        onRecorded={keep}
      />
      {(url || originalHref?.trim()) && (
        <div className="grid gap-2 sm:grid-cols-2">
          {originalHref?.trim() && (
            <div className="space-y-1">
              <audio
                controls
                preload="none"
                src={originalHref}
                aria-label="Your earlier recording"
                className="max-w-full"
              />
            </div>
          )}
          {url && (
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase text-stone-600">Your new recording</p>
              <audio controls src={url} aria-label="Your new recording" className="max-w-full" />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export type WeekPronunciationFocus = {
  focus: string;
  tip: string;
  model: string;
  modelStress: string;
  modelAudioUrl?: string | null;
};

/** A1: one specific, honest positive from the answer (or Part 3 strength). */
export function speakingPositive(feedback: ShortSpeakingFeedback, weekNumber: number | null): string {
  const areas = feedback.areas;
  const wordsToBetter = displayBetter(feedback.wordsToBetter);
  const transcript = feedback.transcript ?? '';
  // Task 42 · 5: praise never quotes a fixed span or a structure the
  // tracker shows as "You tried … here".
  const praiseGuard = {
    corrections: (feedback.corrections ?? wordsToBetter?.changes ?? []) as Array<{ original?: string; before?: string }>,
    triedForms: (feedback.targetChecklist ?? []).filter((item) => item.tried).map((item) => item.form),
  };
  if (feedback.part3Feedback?.strength) {
    const s = String(feedback.part3Feedback.strength).trim();
    // F2: honest praise must quote words that exist in the learner's text.
    if (s && specificSpeakingComment(s, transcript, praiseGuard)) return s;
  }
  const candidates = [
    areas?.grammar_and_vocabulary?.strength,
    areas?.discourse_management?.strength,
    areas?.interactive_communication?.strength,
    feedback.summary,
  ];
  for (const c of candidates) {
    const s = String(c ?? '').trim();
    if (s && specificSpeakingComment(s, transcript, praiseGuard)) return s;
  }
  // F2 fallback: deterministic verified positive (key phrase / structure the learner used).
  const phrases = weekNumber ? keyPhrasesForWeek(weekNumber) : [];
  const deterministic = deterministicVerifiedPositive(transcript, {
    keyPhrases: phrases,
    corrections: [...((wordsToBetter?.changes ?? []) as Array<{ original?: string; before?: string }>), ...praiseGuard.corrections],
  });
  if (deterministic) return deterministic;
  // Last resort: a truthful, non-grammar-specific acknowledgement (never false grammar praise).
  const said = String(transcript ?? '').trim();
  if (said.length >= 10) return 'You answered the question and got your message across.';
  return '';
}

export default function SpeakingFeedbackDetails({
  feedback,
  showImprovedInline = false,
  ttsKind,
  ttsId,
  afterNextStep,
  weekPronunciationFocus = null,
  recordingHref = null,
  tryNumber = 1,
  comparison = null,
  weekNumber = null,
}: {
  feedback: ShortSpeakingFeedback;
  showImprovedInline?: boolean;
  ttsKind?: 'attempt' | 'take';
  ttsId?: string | null;
  afterNextStep?: ReactNode;
  /** The week's Spanish/Catalan-speaker pronunciation focus (task 30 · c). */
  weekPronunciationFocus?: WeekPronunciationFocus | null;
  /** The learner's own first recording, for the side-by-side compare (task 30 · d). */
  recordingHref?: string | null;
  tryNumber?: number;
  /** A2: comparison with previous try, rendered inside More feedback. */
  comparison?: ReactNode;
  /** Week number, used for deterministic verified-praise fallback (F2). */
  weekNumber?: number | null;
}) {
  const areas = feedback.areas;
  // Task 48a: feedback saved before this change is cleaned here too.
  const wordsToBetter = displayBetter(feedback.wordsToBetter);
  const tryTwoFixes = spokenFixesOnly(feedback.tryTwoFixes);
  const fixesUsed = feedback.fixesUsed ?? [];
  const pronunciation = feedback.pronunciation ?? null;
  const hardWords = pronunciation?.hardWords ?? [];
  const unclearKeyPhrases = pronunciation?.keyPhrases ?? [];
  // B1 (task 34c): the practice model comes from an actual kept change, and the
  // corrected sentence must be the verified Better text with no error left in
  // it. Otherwise another sentence is tried, and if none qualifies the card is
  // hidden — a broken sentence is never put in front of the learner.
  const practice = wordsToBetter?.text
    ? pickPracticeSentence(feedback.transcript ?? '', wordsToBetter.text, wordsToBetter.changes ?? [], {
        isClean: (text: string) => !hasObviousLeftoverError(cleanSpokenVersion(text)),
      })
    : null;
  const originalSentence = practice?.original ?? null;
  const rerecordSentence = practice ? cleanSpokenVersion(practice.corrected) : null;
  const teacherMarks = feedback.teacherAreaMarks;
  const oneThingToTry = speakingTip([
    feedback.nextStep,
    areas?.grammar_and_vocabulary?.improvement,
    areas?.discourse_management?.improvement,
  ], { transcript: feedback.transcript ?? '', better: wordsToBetter?.text ?? '' });

  const positive = speakingPositive(feedback, weekNumber);

  const partnerLines = feedback.part3Feedback ? part3PartnerLines(feedback.part3Feedback) : null;
  const part3Corrections = spokenFixesOnly(feedback.part3Feedback?.corrections);
  const isPart3Feedback = Boolean(feedback.part3Feedback);
  // Only Part 3 has interaction facts; its oldest feedback has nothing else.
  const mainAdviceFirst = isPart3Feedback || feedback.interaction != null;
  const moreIdeas = part3MoreIdeas(feedback.part3Feedback, oneThingToTry);
  const mainAdvice = oneThingToTry && (
    <section
      aria-label="One thing to try next time"
      className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5"
    >
      <h4 className="font-semibold text-emerald-950">One thing to try next time</h4>
      <p className="text-stone-800">{oneThingToTry}</p>
    </section>
  );

  return (
    <div className="space-y-3 text-sm">
      {/* A1 ① one specific, honest positive */}
      {positive && (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-950">
          <strong>Good:</strong> {positive}
        </p>
      )}

      {/* Part 3: the one main piece of advice. The other ideas are in More feedback. */}
      {mainAdviceFirst && mainAdvice}

      {/* A1 ② Fix these (up to 3, changed words only). E3: shown once; Part 3 wording differs. */}
      {tryTwoFixes.length > 0 && !isPart3Feedback && (
        <section
          aria-label={`Fix these in try ${tryNumber + 1}`}
          className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5"
        >
          <h4 className="font-semibold text-indigo-950">Fix these in try {tryNumber + 1}</h4>
          <p className="text-sm text-stone-600">
            {tryTwoFixes.length === 1 ? 'Try this fix' : tryTwoFixes.length === 2 ? 'Try these two fixes' : 'Try these three fixes'} in your next recording, using your own words.
          </p>
          <ul className="space-y-2">
            {tryTwoFixes.map((fix) => (
              <li key={`${fix.before}→${fix.after}`} className="rounded-lg bg-white p-2.5">
                <p className="font-semibold text-stone-900">
                  &ldquo;{fix.before}&rdquo; &rarr; &ldquo;{fix.after}&rdquo;
                </p>
                <p className="text-sm text-stone-700">{fix.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tryTwoFixes.length > 0 && isPart3Feedback && part3Corrections.length === 0 && (
        <section aria-label="Next time you discuss, try these" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
          <h4 className="font-semibold text-indigo-950">Next time you discuss, try these…</h4>
          <ul className="space-y-2">
            {tryTwoFixes.map((fix) => (
              <li key={`${fix.before}→${fix.after}`} className="rounded-lg bg-white p-2.5">
                <p className="font-semibold text-stone-900">
                  &ldquo;{fix.before}&rdquo; &rarr; &ldquo;{fix.after}&rdquo;
                </p>
                <p className="text-sm text-stone-700">{fix.reason}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Part 3 fixes (same role as ② for Part 3) */}
      {feedback.part3Feedback && part3Corrections.length > 0 && (
        <section aria-label="Next time you discuss, try these" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5">
          <h4 className="font-semibold text-indigo-950">Next time you discuss, try these…</h4>
          <ul className="space-y-1">
            {part3Corrections.map((item, index) => (
              <li key={`${item.before}-${index}`} className="rounded-lg bg-white p-2.5">
                <p className="font-semibold text-stone-900">
                  &ldquo;{item.before}&rdquo; &rarr; &ldquo;{item.after}&rdquo;
                </p>
                {item.reason ? <p className="text-sm text-stone-700">{item.reason}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* A1 ③ main next action */}
      {afterNextStep}

      {/* A1: Your words → Better */}
      {showImprovedInline && wordsToBetter?.text && (
        <ImprovedAnswerCard
          improvedResponse={wordsToBetter?.text ?? feedback.improvedResponse ?? ''}
          {...(wordsToBetter ? { changes: wordsToBetter.changes } : { highlights: feedback.highlights ?? [] })}
          ttsKind={ttsKind}
          ttsId={ttsId}
        />
      )}


      {/* A2: everything else under one collapsed "More feedback" control */}
      <MoreFeedbackSection>
      {(partnerLines?.used || partnerLines?.facts || (isPart3Feedback && (feedback.interaction?.followUp || feedback.interaction?.disagreement))) && (
        <section aria-label="Talking with your partner" className="space-y-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5">
          <h4 className="font-semibold text-teal-950">Talking with your partner</h4>
          {partnerLines?.used && <p>{partnerLines.used}</p>}
          {partnerLines?.facts && <p><strong>From your turns:</strong> {partnerLines.facts}</p>}
          {feedback.interaction?.followUp && <p className="text-stone-800">{part3InteractionNote('followUp', true)}</p>}
          {feedback.interaction?.disagreement && <p className="text-stone-800">{part3InteractionNote('disagreement', true)}</p>}
        </section>
      )}
      {moreIdeas.length > 0 && (
        <section aria-label="More ideas for next time" className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <h4 className="font-semibold text-emerald-950">More ideas for next time</h4>
          <ul className="list-disc space-y-1 pl-5 text-stone-800">{moreIdeas.map((idea) => <li key={idea}>{idea}</li>)}</ul>
        </section>
      )}
      {(feedback.taskTips ?? []).length > 0 && (
        <section aria-label="Tips for this task" className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950">
          <h4 className="font-semibold">Tips for this task</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5">{feedback.taskTips?.slice(0, 2).map((tip) => <li key={tip}>{tip}</li>)}</ul>
        </section>
      )}
      {/* 2. One thing to try next time (Part 3 shows it on the first screen) */}
      {!mainAdviceFirst && mainAdvice}
      {/* Task 20 · Part 3: interaction note shown once (merged into Part 3 block when present). */}
      {!feedback.part3Feedback && (feedback.interaction?.followUp || feedback.interaction?.disagreement) && (
        <section
          aria-label="Talking with your partner"
          className="space-y-1 rounded-xl border border-sky-200 bg-sky-50/70 p-3.5"
        >
          <h4 className="font-semibold text-sky-950">Talking with your partner</h4>
          {feedback.interaction.followUp && <p className="text-stone-800">{part3InteractionNote('followUp', true)}</p>}
          {feedback.interaction.disagreement && <p className="text-stone-800">{part3InteractionNote('disagreement', true)}</p>}
        </section>
      )}
      {!!feedback.targetChecklist?.length && <section aria-label="Target grammar checklist" className="space-y-1 rounded-lg border p-3">
        <h4 className="font-semibold">This week&apos;s grammar</h4>
        <ul>{feedback.targetChecklist.map((item) => <li key={item.form}>
          {item.tried
            ? <>You tried <strong>{item.form}</strong> here: “{item.tried}”</>
            : <>{item.used ? '✓' : 'Not yet used:'} {item.form}{item.quote ? ` — “${item.quote}”` : ''}</>}
        </li>)}</ul>
        {feedback.grammarTip && <p>{feedback.grammarTip}</p>}
      </section>}
      {/* Task 30 · Pronunciation (a): word-level confidence plus key-phrase
          mismatches, at most three words, British IPA with stress, never a
          score or percentage, never a word the learner used clearly. */}
      {hardWords.length > 0 && (
        <section
          aria-label="The app found these words hard to understand"
          className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-3.5"
        >
          <div className="space-y-1">
            <h4 className="font-semibold text-violet-950">
              The app found these words hard to understand
            </h4>
            <p className="text-sm text-stone-600">
              Listen and repeat each word. This is practice, not a mark.
            </p>
          </div>
          <ul className="space-y-2">
            {hardWords.slice(0, 3).map((item) => (
              <li
                key={`${item.word}:${item.reason}:${item.phrase ?? ''}`}
                className="rounded-lg bg-white p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <BritishAudioButton text={item.word} audioUrl={item.audioUrl} label="Listen and repeat" />
                  <p className="font-semibold text-stone-900">{item.word}</p>
                </div>
                {item.ipa && (
                  <details className="mt-1 text-sm text-stone-600">
                    <summary className="min-h-11 cursor-pointer py-2 font-semibold text-indigo-700">{SHOW_SOUND_SYMBOLS_LABEL}</summary>
                    <p className="text-violet-900">/{item.ipa}/</p>
                  </details>
                )}
                <p className="text-sm text-stone-700">
                  {item.sentence ? `In your words: “${item.sentence}”` : 'The microphone was not sure it heard this word clearly.'}
                </p>
              </li>
            ))}
          </ul>
          {unclearKeyPhrases.length > 0 && (
            <div className="space-y-2">
              <h5 className="text-sm font-bold uppercase text-violet-900">
                Key phrases that were not clear
              </h5>
              <ul className="space-y-2">
                {unclearKeyPhrases.map((entry) => (
                  <li key={entry.phrase} className="rounded-lg bg-white p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <BritishAudioButton text={entry.phrase} label="Listen to this phrase" />
                      <p className="font-semibold text-stone-900">&ldquo;{entry.phrase}&rdquo;</p>
                    </div>
                    {entry.stress && <p className="mt-1 text-sm text-stone-700">{entry.stress}</p>}
                    {entry.tip && <p className="text-sm text-stone-700"><SoundTip text={entry.tip} /></p>}
                    {entry.ipa && (
                      <details className="mt-1 text-sm text-stone-600">
                        <summary className="min-h-11 cursor-pointer py-2 font-semibold text-indigo-700">{SHOW_SOUND_SYMBOLS_LABEL}</summary>
                        <p className="text-violet-900">{entry.ipa}</p>
                        {entry.weakForms && <p className="mt-1 text-stone-700">{entry.weakForms}</p>}
                      </details>
                    )}
                    {!entry.ipa && entry.weakForms && <p className="text-sm text-stone-700"><SoundTip text={entry.weakForms} /></p>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {/* Task 30 · Pronunciation (c): one Spanish/Catalan-speaker focus per
          week with tip, model and a listen / record / compare loop. Never
          marked. */}
      {weekPronunciationFocus && (
        <section
          aria-label="This week's pronunciation focus"
          className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-3.5"
        >
          <div className="space-y-1">
            <h4 className="font-semibold text-violet-950">
              This week&apos;s pronunciation focus: {weekPronunciationFocus.focus}
            </h4>
            <p className="text-sm text-stone-700"><SoundTip text={weekPronunciationFocus.tip} /></p>
          </div>
          <div className="space-y-1 rounded-lg bg-white p-3">
            <p className="text-sm font-bold uppercase text-violet-900">Model sentence</p>
            <p className="text-stone-900">{weekPronunciationFocus.model}</p>
            <p className="font-semibold text-violet-900">{weekPronunciationFocus.modelStress}</p>
          </div>
          <WeekFocusPractice focus={weekPronunciationFocus} />
          <p className="text-xs text-stone-600">
            Listen, record, compare. Nothing here is marked.
          </p>
        </section>
      )}
      {/* Task 30 · Pronunciation (d): re-record one sentence from the
          learner's own answer and play both recordings side by side. Private
          (kept in the browser), never scored. */}
      {rerecordSentence && (
        <ReRecordSentence sentence={rerecordSentence} originalSentence={originalSentence} originalHref={recordingHref} />
      )}
      {/* 3. Practise these sounds (folded, <= 2 common B1-B2 wordlist words) */}
      {(() => {
        // Task 42 · 23: no usable tip → no section and no heading.
        const tips = visibleSoundTips(feedback.soundTips, weekNumber);
        if (!tips.length) return null;
        return (
          <details className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <summary className="cursor-pointer font-semibold text-stone-900">
              Practise these sounds
            </summary>
            <p className="mt-2 text-xs text-stone-600">Common for Spanish speakers. These are general tips, not a score.</p>
            <ul className="mt-2 space-y-2">
              {tips.map((tip) => (
                <SoundPractice key={`${tip.word}:${tip.label}`} {...tip} />
              ))}
            </ul>
          </details>
        );
      })()}
      {/* Folded transcript */}
      {feedback.transcript && (
        <details className="rounded-lg border border-stone-200 bg-white p-3">
          <summary className="cursor-pointer font-semibold text-stone-800">
            Your transcript
          </summary>
          <p className="mt-2 whitespace-pre-line text-stone-800">{feedback.transcript}</p>
        </details>
      )}
      {/* A2: scores */}
      {(areas || teacherMarks) && (
        <section aria-label="Speaking feedback by area" className="space-y-2 rounded-lg border border-stone-200 bg-white p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-600">How you did (estimate)</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {SPEAKING_AREAS_META.filter((meta) => meta.key !== 'interactive_communication' || feedback.interaction != null).map((meta) => {
                    const aiItem = areas ? areas[meta.key] : null;
                    const teacherOverride = teacherMarks?.[meta.key];
                    const effectiveScore = meta.key === 'pronunciation' ? null :
                      typeof teacherOverride === 'number'
                        ? teacherOverride
                        : typeof aiItem?.score === 'number'
                          ? aiItem.score
                          : null;
                    return (
                      <div
                        key={meta.key}
                        className="min-w-0 space-y-1 rounded-lg border border-stone-200 bg-stone-50/70 p-2.5"
                      >
                        {/* The label and the score wrap on a phone, so neither leaves the card. */}
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <span className="min-w-0 font-semibold text-stone-900">
                            {meta.label}
                            {meta.cambridge !== meta.label ? (
                              <>
                                {' '}
                                <span className="font-normal text-stone-500">({meta.cambridge})</span>
                              </>
                            ) : null}
                          </span>
                          {effectiveScore !== null ? (
                            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                              {effectiveScore}/5 — {speakingScoreWord(effectiveScore)}
                              {typeof teacherOverride === 'number' ? ' · teacher' : ''}
                            </span>
                          ) : (
                            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-600">
                              {meta.key === 'pronunciation' && (weekPronunciationFocus || hardWords.length) ? 'See pronunciation practice above' : meta.emptyBadge}
                            </span>
                          )}
                        </div>
                        {aiItem && (() => {
                          const next = specificSpeakingComment(aiItem.improvement, feedback.transcript ?? '')
                            ? unusedSpeakingNextStep(aiItem.improvement, feedback.transcript ?? '')
                            : '';
                          if (!next || (isPart3Feedback && part3AdviceShown(next, feedback.part3Feedback, oneThingToTry))) return null;
                          return <p className="text-stone-700"><strong>Next step:</strong> {next}</p>;
                        })()}
                      </div>
                    );
                  })}
                </div>
              </section>

            )}
      {/* A2: plan points covered */}
      {(feedback.cueChecklist?.length ?? 0) > 0 && (
        <section aria-label="What you talked about" className="space-y-1.5 rounded-lg border border-stone-200 bg-white p-3">
          <p className="text-xs font-bold uppercase text-stone-600">What you talked about</p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {feedback.cueChecklist?.map((item) => (
              <li key={item.label} className="flex items-center gap-2 text-stone-800">
                <span
                  aria-hidden="true"
                  className={`font-bold ${item.covered ? 'text-emerald-700' : 'text-stone-500'}`}
                >
                  {item.covered ? '✓' : '○'}
                </span>
                <span>
                  {item.label}{item.covered && item.quote && <span className="block text-xs text-stone-600">“{item.quote}”</span>}{' '}
                  <span className="sr-only">
                    {item.covered ? 'covered' : 'not yet covered'}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* A2: comparison with your previous try */}
      {comparison}

      {/* 5. Try-2 honesty: only fixes really present in this transcript get a
          ✓. "Cannot tell" fixes are never claimed (task 30). */}
      {fixesUsed.length > 0 && (
        <section
          aria-label="Your second try"
          className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5"
        >
          <h4 className="font-semibold text-emerald-950">Your second try</h4>
          <ul className="space-y-1.5">
            {fixesUsed
              .filter((item) => item.used !== null)
              .map((item) => (
                <li key={`${item.before}→${item.after}`} className="text-stone-800">
                  {item.used ? (
                    <span>
                      You fixed: &ldquo;{item.before}&rdquo; &rarr; &ldquo;{item.after}&rdquo;{' '}
                      <span aria-hidden="true" className="font-bold text-emerald-700">✓</span>
                      <span className="sr-only"> (fixed)</span>
                    </span>
                  ) : (
                    <span>
                      Not fixed yet: &ldquo;{item.before}&rdquo; &rarr; &ldquo;{item.after}&rdquo;
                    </span>
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}
      {(feedback.usedHighlights?.length ?? 0) > 0 && (
        <details
          aria-label="Highlighted structures used"
          className="space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/60 p-3"
        >
          <summary className="cursor-pointer font-semibold text-indigo-900">
            Structures from your improved answer
          </summary>
          <ul className="space-y-1 text-sm">
            {feedback.usedHighlights?.map((item) => (
              <li key={item.substring} className="flex items-center gap-2 text-stone-800">
                <span
                  aria-hidden="true"
                  className={`font-bold ${item.used ? 'text-emerald-700' : 'text-stone-500'}`}
                >
                  {item.used ? '✓' : '✗'}
                </span>
                <span>
                  <strong>{item.label}:</strong> &ldquo;{item.substring}&rdquo; (
                  {item.used ? 'used in this try' : 'not yet used'})
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      </MoreFeedbackSection>
    </div>
  );
}
