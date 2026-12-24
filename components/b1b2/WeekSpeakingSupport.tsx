'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ACTION_BUTTON_CLASS } from '@/lib/curriculum/week-tasks.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import SpeakingModelPlayer from './SpeakingModelPlayer';
import SpeakingFeedbackDetails, {
  RecordButton,
  speakingPositive,
  type WeekPronunciationFocus,
} from './SpeakingFeedbackDetails';
import SpeakingPlanCard from './SpeakingPlanCard';
import PlanningTimer from './PlanningTimer';
import { PART2_HEADER, PART2_LISTEN_COPY, PART2_NOTE_MAX_CHARS, PART2_PLAN_COPY, PART2_RECORD_COPY, PLAN_GOALS, SPEAKING_HEADER } from '@/lib/b1b2/speaking-plan.mjs';
import { supportLevelForWeek } from '@/lib/curriculum/support-level.mjs';
import { speakingRouteForWeek } from '@/lib/curriculum/speaking-route.mjs';
import { RECORDING_DELETED_MESSAGE } from '@/lib/b1b2/recording-retention.mjs';
import { OptionalPart1Questions, SpeakingPart3And4 } from './WeekSpeakingParts';
import WeekSpeakingRecordings, { type WeekSpeakingRecordingLink } from './WeekSpeakingRecordings';
import EndScreen from './EndScreen';
import TaskStepFlow, { type FlowStep } from './TaskStepFlow';
import { SPEAKING_STEP_LABELS } from '@/lib/curriculum/learner-steps.mjs';
import { phrasesUsed, splitHighlightedText } from '@/lib/curriculum/speaking-support.mjs';
import type { SpeakingParts } from '@/lib/curriculum/details';
import { browserDeletionGeneration, DELETION_EPOCH_HEADER } from '@/lib/b1b2/deletion-epoch.mjs';
import { DATA_DELETED_ELSEWHERE_MESSAGE, noticeDataDeletedElsewhere } from '@/lib/b1b2/data-deleted-elsewhere.mjs';
import type { ModelPart, WeekTake } from '@/lib/curriculum/week-speaking-support';
import type { SavedPart3Conversation } from '@/lib/curriculum/part3-conversation';
import { useFeedbackScroll } from './useFeedbackScroll';
import { checksRemainingMessage } from '@/lib/curriculum/learner-messages.mjs';

type Model = { text: string; audioUrl: string | null; parts: ModelPart[] };
type Props = {
  week: number;
  prompt: string;
  cueCard: string;
  signedIn: boolean;
  available: boolean;
  weekRecorded: boolean | null;
  planNotes: string[];
  usefulPhrases: string[];
  initialNotes: { label: string; note: string }[] | null;
  first: WeekTake | null;
  tries: WeekTake[];
  firstVersions: number;
  retryCount: number;
  checksUsed: number;
  pending: boolean;
  recordings: WeekSpeakingRecordingLink[];
  model: Model | null;
  speakingParts?: SpeakingParts | null;
  part3Conversation: SavedPart3Conversation;
  /** The week's Spanish/Catalan-speaker pronunciation focus (task 30 · c). */
  weekPronunciationFocus?: WeekPronunciationFocus | null;
  next: { href: string; label: string };
  /** Saved recordings and teacher comments, under every step. */
  footer?: ReactNode;
};
type PracticeResult = { transcript: string; used: boolean };
type CheckResponse = NonNullable<WeekTake['feedback']> & {
  error?: string;
  takeId?: string;
  used?: boolean;
  weekRecorded?: boolean | null;
};

function Transcript({ text, phrases }: { text: string; phrases: string[] }) {
  return (
    <p className="whitespace-pre-line text-sm leading-7 text-stone-800">
      {splitHighlightedText(text, phrases).map((part, i) =>
        part.highlighted ? (
          <mark key={i} className="rounded bg-amber-200 px-0.5">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  );
}

function Comparison({
  before,
  after,
  phrases,
}: {
  before: WeekTake;
  after: WeekTake;
  phrases: string[];
}) {
  const listPhrases = (take: WeekTake) => {
    if (!take.transcript) return null;
    const used = phrasesUsed(take.transcript, phrases);
    return used.length ? used.join(' · ') : null;
  };
  const secondsValue = (take: WeekTake) =>
    typeof take.feedback?.fluency?.seconds === 'number' ? take.feedback.fluency.seconds : null;
  const secondsLabel = (take: WeekTake) => {
    const s = secondsValue(take);
    return s === null ? null : `${s} seconds`;
  };
  const pointsList = (take: WeekTake) => {
    if (!Array.isArray(take.feedback?.cuePoints)) return null;
    const labels = take.feedback.cuePoints.map((item) => item.label).filter(Boolean);
    return labels.length ? labels.join(' · ') : null;
  };

  const beforePhrases = listPhrases(before);
  const afterPhrases = listPhrases(after);
  const beforeSeconds = secondsValue(before);
  const afterSeconds = secondsValue(after);
  const beforePoints = pointsList(before);
  const afterPoints = pointsList(after);

  // A3: hide a line when there is nothing useful to show (e.g. "none found → none found", "Time: 0.4 seconds").
  const showPhrases = Boolean(beforePhrases || afterPhrases);
  const showTime =
    beforeSeconds !== null &&
    afterSeconds !== null &&
    // hide tiny/meaningless durations (e.g. 0.4 seconds) and identical-zero comparisons
    (beforeSeconds >= 2 || afterSeconds >= 2) &&
    !(beforeSeconds < 2 && afterSeconds < 2);
  const showPoints = Boolean(beforePoints || afterPoints);

  if (!showPhrases && !showTime && !showPoints) return null;

  return (
    <details
      className="space-y-1 rounded-lg bg-indigo-50 p-3 text-sm"
      aria-label={`Compare try ${after.sequence} with the previous recording`}
    >
      <summary className="cursor-pointer font-semibold">Compared with your previous recording</summary>
      {showPhrases && (
        <p>
          <strong>Phrases found:</strong> {beforePhrases ?? 'none found'} → {afterPhrases ?? 'none found'}
        </p>
      )}
      {showTime && (
        <p>
          <strong>Time:</strong> {secondsLabel(before)} → {secondsLabel(after)}
        </p>
      )}
      {showPoints && (
        <p>
          <strong>What you talked about:</strong> {beforePoints ?? 'none found'} → {afterPoints ?? 'none found'}
        </p>
      )}
    </details>
  );
}

function AnotherExampleBlock({
  model,
  usefulPhrases,
  promptMessage,
}: {
  model: Model;
  usefulPhrases: string[];
  promptMessage?: string | null;
}) {
  const [scriptShown, setScriptShown] = useState(false);

  const inner = (
    <div className="space-y-3 pt-2">
      {promptMessage && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950">
          {promptMessage}
        </p>
      )}
      <SpeakingModelPlayer audioUrl={model.audioUrl} />
      <button
        type="button"
        onClick={() => setScriptShown((shown) => !shown)}
        aria-expanded={scriptShown}
        aria-controls="speaking-model-script"
        className="min-h-11 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-semibold text-emerald-950"
      >
        {scriptShown ? 'Hide the script' : 'Show the script'}
      </button>
      {scriptShown && (
        <div
          id="speaking-model-script"
          className="space-y-3 rounded-xl bg-white p-4"
          aria-label="Model script with notes and purposes"
        >
          <h4 className="font-semibold">Model script</h4>
          {model.parts.map((part, index) => (
            <div key={`${index}:${part.text}`} className="border-l-2 border-emerald-200 pl-3">
              <p className="text-sm font-semibold text-emerald-800">
                {part.cuePoints.join(' · ')} — {part.purpose}
              </p>
              <Transcript text={part.text} phrases={usefulPhrases} />
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <details className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-emerald-950">
        Another example
      </summary>
      {inner}
    </details>
  );
}

export default function WeekSpeakingSupport(props: Props) {
  const {
    week,
    prompt,
    signedIn,
    planNotes,
    usefulPhrases,
    model,
    speakingParts = null,
  } = props;
  const [localChecks, setLocalChecks] = useState<Record<string, CheckResponse>>({});
  const first = props.first && (!props.first.feedback && props.first.id && localChecks[props.first.id]
    ? { ...props.first, feedback: localChecks[props.first.id] }
    : props.first);
  const tries = props.tries.map((take) => !take.feedback && take.id && localChecks[take.id]
    ? { ...take, feedback: localChecks[take.id] }
    : take);
  const [localWeekRecorded, setLocalWeekRecorded] = useState<boolean | null>(null);
  const weekRecorded = localWeekRecorded ?? props.weekRecorded;
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries((props.initialNotes ?? []).map((item) => [item.label, item.note])),
  );
  const [selected, setSelected] = useState<[string, string]>(() => {
    const saved = props.tries.at(-1)?.selectedPhrases ?? [];
    return [saved[0] ?? '', saved[1] ?? ''];
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const router = useRouter();
  const latestChecked = [...tries].reverse().find((take) => take.feedback) ?? (first?.feedback ? first : null);
  const latestFeedbackKey = latestChecked?.id ?? null;
  const previousFeedbackKey = useRef(latestFeedbackKey);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const { scrollFeedbackIntoView } = useFeedbackScroll();
  useEffect(() => {
    if (latestFeedbackKey && previousFeedbackKey.current !== latestFeedbackKey) {
      scrollFeedbackIntoView(feedbackRef);
    }
    previousFeedbackKey.current = latestFeedbackKey;
  }, [latestFeedbackKey, scrollFeedbackIntoView]);
  const checksRemaining = Math.max(0, 5 - props.checksUsed);
  const blocked = busy || props.pending || !signedIn || !props.available;

  const firstHighlights = first?.feedback?.highlights ?? [];
  const takeWithYouChoices: Array<{ value: string; label: string }> = [
    ...firstHighlights.map((h) => ({ value: h.substring, label: `${h.substring} (${h.label})` })),
    ...usefulPhrases.filter((phrase) => !firstHighlights.some((h) => h.substring === phrase)).map((phrase) => ({ value: phrase, label: phrase })),
  ];
  const comparisonPhrases =
    firstHighlights.length > 0 ? firstHighlights.map((h) => h.substring) : usefulPhrases;

  async function check(takeId: string, generation = browserDeletionGeneration()): Promise<CheckResponse> {
    const response = await fetch('/api/week/speaking/check', {
      method: 'POST',
      headers: { 'content-type': 'application/json', [DELETION_EPOCH_HEADER]: generation },
      body: JSON.stringify({ takeId }),
    });
    const data = (await response.json()) as CheckResponse;
    if (!response.ok) throw new Error(data.error || 'We could not check your recording.');
    return { ...data, takeId: data.takeId ?? takeId };
  }

  async function save(
    blob: Blob,
    kind: 'first' | 'retry' | 'structure',
    sourceTakeId: string | undefined,
    generation: string,
  ): Promise<PracticeResult | null> {
    setBusy(true);
    setError('');
    try {
      const form = new FormData();
      form.set('audio', blob, `week-${week}.webm`);
      form.set('weekNumber', String(week));
      form.set('kind', kind);
      form.set(
        'notes',
        JSON.stringify(
          kind === 'first'
            ? planNotes.map((label) => ({ label, note: notes[label] ?? '' }))
            : [],
        ),
      );
      form.set('phrases', JSON.stringify(kind === 'retry' ? selected.filter(Boolean) : []));
      if (sourceTakeId) form.set('sourceTakeId', sourceTakeId);
      const response = await fetch('/api/week/speaking/capture', { method: 'POST', headers: { [DELETION_EPOCH_HEADER]: generation }, body: form });
      const data = (await response.json().catch(() => ({}))) as { takeId?: string; error?: string; code?: string };
      if (!response.ok || !data.takeId) {
        if (noticeDataDeletedElsewhere(response.status, data)) throw new Error(DATA_DELETED_ELSEWHERE_MESSAGE);
        throw new Error(LEARNER_MESSAGES.saveFailed);
      }
      if (kind !== 'first') {
        const checked = await check(data.takeId, generation);
        if (kind === 'retry') {
          setLocalChecks((current) => ({ ...current, [data.takeId!]: checked }));
        }
        if (kind === 'structure' && checked.transcript && typeof checked.used === 'boolean') {
          return { transcript: checked.transcript, used: checked.used };
        }
      }
      return null;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : LEARNER_MESSAGES.saveFailed;
      if (kind === 'structure') throw new Error(message);
      setError(message);
      return null;
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  async function checkSaved(takeId: string): Promise<PracticeResult> {
    setBusy(true);
    setError('');
    try {
      const result = await check(takeId);
      setLocalChecks((current) => ({ ...current, [takeId]: result }));
      if (takeId === props.first?.id && typeof result.weekRecorded === 'boolean') {
        setLocalWeekRecorded(result.weekRecorded);
      }
      return { transcript: result.transcript ?? '', used: result.used === true };
    } finally {
      setBusy(false);
      router.refresh();
    }
  }

  async function checkMain(takeId: string) {
    try {
      await checkSaved(takeId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We could not check your recording.');
    }
  }

  const details = (take: WeekTake, showImprovedInline = true, tryNumber = 1, comparison?: import('react').ReactNode) =>
    take.feedback && (
      <SpeakingFeedbackDetails
        key={take.id ?? `legacy-${take.sequence}`}
        feedback={take.feedback}
        showImprovedInline={showImprovedInline}
        ttsKind="take"
        ttsId={take.id}
        weekPronunciationFocus={props.weekPronunciationFocus ?? null}
        recordingHref={take.href}
        tryNumber={tryNumber}
        comparison={comparison}
        weekNumber={props.week}
      />
    );

  const lastTry = tries.at(-1);
  const needsCheck = lastTry?.status === 'ready' || lastTry?.status === 'checking';
  const chosen = selected.filter((value) => value && takeWithYouChoices.some((choice) => choice.value === value));
  const showExampleFirst = Boolean(first?.feedback?.showExampleFirst);
  const hasCheckedTry = Boolean(first?.feedback) || tries.some((take) => take.feedback);
  const part1Questions = speakingParts?.questionsAboutYou ?? [];

  // One step at a time, in this order. A step only exists when
  // it has something to show: the feedback arrives with the first check, the
  // retry and the model with the unlock, and Part 3 with the authored parts.
  const steps: FlowStep[] = [];

  if (part1Questions.length > 0) {
    steps.push({
      key: 'part1',
      label: SPEAKING_STEP_LABELS.part1,
      optional: true,
      nextPrimary: true,
      done: false,
      content: <OptionalPart1Questions week={week} questions={part1Questions} />,
    });
  }

  steps.push({
    key: 'plan',
    label: SPEAKING_STEP_LABELS.plan,
    nextPrimary: true,
    done: Boolean(first) || Object.values(notes).some((note) => note.trim().length > 0),
    content: (
      <div className="space-y-3">
      <p className="text-xs font-bold uppercase tracking-wider text-indigo-800">{PART2_HEADER(week)}</p>
      <PlanningTimer />
      <SpeakingPlanCard
        part="part2"
        goal={PLAN_GOALS.part2}
        prompt={prompt}
        route={speakingRouteForWeek(week)}
        supportLevel={supportLevelForWeek(week)}
        planCopy={PART2_PLAN_COPY}
        renderNote={(label) => {
          // One note box per plan point, under its own heading: 1–2 key words.
          const value = notes[label] ?? '';
          return (
            <input
              type="text"
              value={value}
              onChange={(event) => setNotes((current) => ({ ...current, [label]: event.target.value }))}
              maxLength={PART2_NOTE_MAX_CHARS}
              placeholder="1–2 key words"
              className="mt-1 min-h-10 w-full rounded-md border border-indigo-200 bg-white px-2 text-base font-normal sm:text-sm"
              aria-label={`Your notes: ${label}`}
            />
          );
        }}
        noteLabels={planNotes}
      >
        {first && <p className="text-sm text-stone-600">{PART2_LISTEN_COPY}</p>}
      </SpeakingPlanCard>
      </div>
    ),
  });

  // The plan is one step back while they record, so its points and the learner's
  // key words stay beside the Record button.
  const planReminder = planNotes.length > 0 && (
    <section className="rounded-control border border-line bg-info-soft p-3">
      <h4 className="text-small font-semibold">Your plan</h4>
      <ul aria-label="Your plan" className="mt-1 space-y-1 text-small">
        {planNotes.map((label) => (
          <li key={label} className="break-words"><strong>{label}</strong>{notes[label]?.trim() ? `: ${notes[label].trim()}` : ''}</li>
        ))}
      </ul>
    </section>
  );

  steps.push({
    key: 'try1',
    label: SPEAKING_STEP_LABELS.try1,
    // The step is record *and* keep: an unchecked take is still this step, so
    // a reload brings the learner back to keep and check it.
    done: Boolean(first?.feedback),
    opensNext: true,
    content: (
      <section className="space-y-3">
        <h3 className="text-subheading font-semibold">2. Record · 60–90 seconds</h3>
        <p className="text-sm text-stone-600">
          {PART2_RECORD_COPY}
        </p>
        {!model && planReminder}
        {!model && (
          <div className="flex flex-wrap gap-2">
            <RecordButton
              label="Record try 1"
              disabled={blocked || props.firstVersions >= 3 || !checksRemaining}
              onRecorded={(blob, generation) => void save(blob, 'first', undefined, generation)}
              primary={!(first?.id && !first.deleted && ['ready', 'checking'].includes(first.status))}
            />
            {first?.id && !first.deleted && ['ready', 'checking'].includes(first.status) && (
              <button
                type="button"
                disabled={blocked || !checksRemaining}
                onClick={() => void checkMain(first.id!)}
                className={ACTION_BUTTON_CLASS}
              >
                {busy ? 'Checking…' : 'Keep and check this recording'}
              </button>
            )}
          </div>
        )}
        {!model && first && (
          <p className="text-sm">
            {first.deleted
              ? `${RECORDING_DELETED_MESSAGE}.${props.firstVersions < 3 ? ' You can record your answer again.' : ''}`
              : `First recording version ${props.firstVersions} of 3 is ready to keep.`}
          </p>
        )}
        {!model && checksRemaining === 0 && (
          <p className="text-sm">
            You have used all five checks. This recording cannot be checked or counted.
          </p>
        )}
        {checksRemainingMessage(checksRemaining) && (
          <p className="text-sm font-medium text-stone-700">{checksRemainingMessage(checksRemaining)}</p>
        )}
        <WeekSpeakingRecordings recordings={props.recordings} />
      </section>
    ),
  });

  if (hasCheckedTry) {
    steps.push({
      key: 'feedback',
      label: SPEAKING_STEP_LABELS.feedback,
      // A retry means the learner has already moved on from this feedback; the
      // browser's own step history also settles it once they tap Next.
      done: tries.length > 0,
      nextPrimary: true,
      content: (
        <section className="space-y-4">
          <h3 className="text-subheading font-semibold">Your feedback</h3>
          {model && first && (
            <div className="space-y-3">
              {weekRecorded === true ? (
                <p className="font-semibold text-emerald-800">
                  Your first recording counts for Week {week}.
                </p>
              ) : weekRecorded === false ? (
                <p className="font-semibold text-amber-800">Your first recording is saved but not counted this week. Please contact your teacher.</p>
              ) : (
                <p className="text-sm">
                  We could not check whether this recording counts. Please refresh the page.
                </p>
              )}
            </div>
          )}
          {/* The feedback sits directly under the recording step, and the way to
              the next try is the step's own Next button, right below. */}
          {first && (
            <div ref={feedbackRef} tabIndex={-1} className="scroll-mt-20 outline-none">
              {details(first, true)}
            </div>
          )}
        </section>
      ),
    });
  }

  if (model) {
    // retryCount persists successful retry uploads: try 1 exists → try 2;
    // a failed upload does not consume a try or change the next label.
    const nextTryNumber = props.first ? props.retryCount + 2 : 1;
    const retryChecked = tries.length > 0 && !(needsCheck && checksRemaining > 0);
    steps.push({
      key: 'try2',
      label: `Record try ${nextTryNumber}`,
      optional: true,
      // A saved try whose check failed keeps the learner here, beside
      // "Check your saved try", while they still have a check to use.
      done: retryChecked,
      content: (
        <section className="space-y-4">
          <h3 className="text-subheading font-semibold">Record again (optional)</h3>
          {/* D3: the step header and the Record button both already say
              "Record try N", so the body only adds the fix line — and only
              when this recording actually has ranked fixes to try. */}
          {(() => {
            const count = Math.min(3, latestChecked?.feedback?.tryTwoFixes?.length ?? 0);
            if (count === 0) return null;
            return (
              <p className="text-sm">
                {count === 1 ? 'Try the fix above, then record.' : count === 2 ? 'Try the two fixes above, then record.' : 'Try the three fixes above, then record.'}
              </p>
            );
          })()}
          {checksRemainingMessage(checksRemaining) && (
          <p className="text-sm font-medium text-stone-700">{checksRemainingMessage(checksRemaining)}</p>
        )}
          {needsCheck && lastTry?.id ? (
            <div className="space-y-2">
              {lastTry.deleted && <p className="text-sm">{RECORDING_DELETED_MESSAGE}. We cannot check it.</p>}
              {!(lastTry.deleted && lastTry.canMoveOn) && <button
                type="button"
                disabled={blocked || !checksRemaining}
                onClick={() => void checkMain(lastTry.id!)}
                className={ACTION_BUTTON_CLASS}
              >
                {lastTry.deleted ? 'Go on without this recording' : 'Check your saved try'}
              </button>}
              {lastTry.canMoveOn && props.retryCount < 3 && checksRemaining > 0 && (
                <>
                  {!lastTry.deleted && <p className="text-sm">
                    The check failed. You can check this recording again, or record the next try. The unchecked recording stays saved.
                  </p>}
                  <RecordButton
                    label={`Record try ${nextTryNumber}`}
                    disabled={blocked}
                    onRecorded={(blob, generation) => void save(blob, 'retry', first?.id ?? undefined, generation)}
                  />
                </>
              )}
              {!checksRemaining && (
                <p className="text-sm">You have used all five checks for this task.</p>
              )}
            </div>
          ) : props.retryCount < 3 && checksRemaining > 0 ? (
            <RecordButton
              label={`Record try ${nextTryNumber}`}
              disabled={blocked}
              // Once a retry is checked, Next is the main button.
              primary={!retryChecked}
              onRecorded={(blob, generation) => void save(blob, 'retry', first?.id ?? undefined, generation)}
            />
          ) : (
            <p className="text-sm">
              {checksRemaining === 0
                ? 'You have used all five checks for this task.'
                : 'You have recorded all three tries.'}
            </p>
          )}
          {takeWithYouChoices.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-stone-900">Choose a useful sentence to keep (optional)</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {([0, 1] as const).map((index) => (
                  <label key={index} className="space-y-1 text-sm font-medium">
                    <span>Useful sentence {index + 1} (optional)</span>
                    <select
                      value={selected[index]}
                      onChange={(event) =>
                        setSelected((current) =>
                          index === 0
                            ? [event.target.value, current[1]]
                            : [current[0], event.target.value],
                        )
                      }
                      className="w-full rounded-lg border border-line-strong bg-white p-2"
                    >
                      <option value="">Choose a sentence</option>
                      {takeWithYouChoices.map((choice) => (
                        <option
                          key={choice.value}
                          value={choice.value}
                          disabled={selected[index === 0 ? 1 : 0] === choice.value}
                        >
                          {choice.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}
          {chosen.length > 0 && (
            <div
              className="rounded-lg border border-line bg-white p-3 text-sm"
              aria-label="Useful sentences to keep"
            >
              <p className="font-semibold">Useful sentences to keep</p>
              <p>{chosen.join(' · ')}</p>
            </div>
          )}
          {tries.map((take, index) => (
            <article key={take.id ?? `legacy-${index}`} className="space-y-3 border-t border-line pt-4">
              <h4 className="font-semibold">Try {take.sequence}</h4>
              {take.status !== 'checked' && !take.deleted && (
                <p className="text-sm">This saved recording has not been checked yet.</p>
              )}
              {take.feedback && <div ref={latestFeedbackKey === take.id ? feedbackRef : undefined} tabIndex={-1} className="scroll-mt-20 outline-none">{
                details(
                  take,
                  true,
                  index + 2,
                  index === 0
                    ? (first ? <Comparison before={first} after={take} phrases={comparisonPhrases} /> : null)
                    : <Comparison before={tries[index - 1]} after={take} phrases={comparisonPhrases} />,
                )
              }</div>}
            </article>
          ))}
        </section>
      ),
    });
  }

  if (speakingParts) {
    steps.push({
      key: 'part3',
      label: SPEAKING_STEP_LABELS.part3,
      done: props.part3Conversation.finished,
      content: (
        <SpeakingPart3And4
          week={week}
          parts={speakingParts}
          usefulPhrases={usefulPhrases}
          initialConversation={props.part3Conversation}
        />
      ),
    });
  }

  if (model) {
    steps.push({
      key: 'model',
      label: SPEAKING_STEP_LABELS.model,
      done: false,
      nextPrimary: true,
      content: (
        <section className="space-y-4">
          <AnotherExampleBlock
            model={model}
            usefulPhrases={usefulPhrases}
            promptMessage={
              showExampleFirst
                ? first?.feedback?.examplePromptMessage || 'Try again using this example to help you.'
                : null
            }
          />
        </section>
      ),
    });
  }

  // The task counts from the first checked recording, so the end screen comes
  // with it. It is the last step: the second try and Part 3 stay before it.
  if (weekRecorded === true && latestChecked?.feedback) {
    const fix = latestChecked.feedback.tryTwoFixes?.[0];
    steps.push({
      key: 'finish',
      label: SPEAKING_STEP_LABELS.finish,
      done: false,
      nextPrimary: true,
      content: (
        <EndScreen
          title="Speaking finished"
          score={`Your recording counts for Week ${week}.${speakingParts && !props.part3Conversation.finished ? ' You can still do Part 3.' : ''}`}
          well={speakingPositive(latestChecked.feedback, week) || null}
          review={fix && <>Say “{fix.after}”, not “{fix.before}”.</>}
          next={props.next}
        />
      ),
    });
  }

  // One set of messages, above the open step, so a save failure is visible
  // whatever step the learner is on.
  const intro = (
    <>
      <p className="text-small text-ink-soft">{SPEAKING_HEADER}</p>
      {!signedIn && (
        <p className="rounded-lg bg-warning-soft p-3 text-small">
          Sign in to save your notes and recordings.{' '}
          <Link href="/login" className="font-semibold text-primary underline">
            Sign in
          </Link>
        </p>
      )}
      {!props.available && (
        <p role="alert" className="text-small text-error">
          Saved speaking practice is temporarily unavailable. Please try again later.
        </p>
      )}
      {props.pending && (
        <p className="text-small">
          A recording is being saved or checked. Refresh in a moment. If it stays stuck, try again after 30 minutes.
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-lg border border-error-line bg-error-soft p-3 text-small text-error">
          {error}
        </p>
      )}
    </>
  );

  return (
    <TaskStepFlow
      flow={`week-${week}-speaking`}
      ariaLabel={`Speaking steps for Week ${week}`}
      label="Speaking"
      week={week}
      next={props.next}
      steps={steps}
      intro={intro}
      footer={props.footer}
    />
  );
}
