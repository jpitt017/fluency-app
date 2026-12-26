import 'server-only';
import './pronunciation-support.mjs';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json';
import speakingSupport from '../../supabase-b1-b2/content/curriculum/speaking-support-weeks-01-04.json';
import { createServerSupabase } from '@/utils/supabase/server';
import { publicSpeakingSupport } from './speaking-support.mjs';
import { getCachedWeekAudio } from './syllabus-cache';
import { modelTalkUrl } from './word-clips.mjs';
import { isUnheardTake, weeklyChecksUsed } from '@/lib/b1b2/week-speaking-checks.mjs';
import { deletedWeekRecordings, weekSpeakingAttemptRecordings, weekSpeakingTakeRecording } from '@/lib/b1b2/week-speaking-recordings.mjs';
import {
  cueChecklistFromEvidence,
  isShortOrOffTopicTranscript,
  soundTips,
  soundTipsForWeek,
  structurePoint,
  validateImprovedHighlights,
  type ShortSpeakingFeedback,
} from '@/lib/b1b2/speaking-feedback.mjs';

export type ModelPart = { text: string; cuePoints: string[]; purpose: string };
type Config = { week: number; noticePhrases: string[]; planNotes: string[]; modelParts: ModelPart[] };
const pilot = speakingSupport as { weeks: Config[] };

export function speakingSupportConfig(weekNumber: number): Config | null {
  return pilot.weeks.find((item) => item.week === weekNumber) ?? null;
}
export function speakingSupportLabels(weekNumber: number) {
  return speakingSupportConfig(weekNumber)?.planNotes ?? null;
}

type SavedAttempt = {
  id: string;
  user_id: string;
  week_number: number;
  notes: { label: string; note: string }[] | null;
  first_recording_path: string | null;
  first_transcript: string | null;
  first_feedback: Record<string, unknown> | null;
  second_recording_path: string | null;
  second_transcript: string | null;
  second_feedback: Record<string, unknown> | null;
  created_at?: string;
};
type Flow = {
  attempt_id: string;
  first_take_id: string | null;
  first_versions: number;
  retry_count: number;
  checks_used: number;
  model_unlocked: boolean;
  active_upload_id: string | null;
  active_check_id: string | null;
  active_since: string | null;
};
type Take = {
  id: string;
  user_id: string;
  week_number: number;
  attempt_id: string;
  kind: 'first' | 'retry' | 'structure';
  sequence: number;
  source_take_id: string | null;
  recording_path: string;
  status: string;
  transcript: string | null;
  feedback: Record<string, unknown> | null;
  selected_phrases: string[] | null;
  created_at?: string;
};

export type WeekTake = {
  id: string | null;
  sequence: number;
  status: string;
  transcript: string | null;
  feedback: ShortSpeakingFeedback | null;
  selectedPhrases: string[];
  href: string | null;
  /** The audio was deleted after 12 months. */
  deleted?: boolean;
  canMoveOn: boolean;
  practice: { id: string; status: string; transcript: string | null; used: boolean | null } | null;
};

function feedbackFor(
  value: Record<string, unknown> | null,
  transcript: string | null,
  week: number,
  planNotes: string[],
  legacy = false,
): ShortSpeakingFeedback | null {
  if (!transcript) return null;
  if (legacy) {
    return {
      transcript,
      structure: structurePoint(value?.structure, transcript, week),
      soundTips: soundTips(transcript, { weekNumber: week }),
      cueChecklist: cueChecklistFromEvidence(value?.cuePoints, transcript, planNotes),
    };
  }
  const rest = value ? { ...value } : {};
  // Never expose raw private Storage keys on the client page.
  delete rest.ttsAudioPath;
  delete rest.score;

  const improvedResponse =
    typeof rest.improvedResponse === 'string' && rest.improvedResponse.trim()
      ? rest.improvedResponse.trim()
      : undefined;
  const highlights = improvedResponse
    ? validateImprovedHighlights(rest.highlights, improvedResponse, week)
    : [];
  const showExampleFirst =
    typeof rest.showExampleFirst === 'boolean'
      ? rest.showExampleFirst
      : isShortOrOffTopicTranscript(transcript, Boolean(rest.offTopic));

  return {
    ...(rest as ShortSpeakingFeedback),
    transcript,
    ...(improvedResponse ? { improvedResponse, highlights } : {}),
    showExampleFirst,
    examplePromptMessage: showExampleFirst ? 'Try again using this example to help you.' : null,
    structure: rest.structure
      ? (rest.structure as ShortSpeakingFeedback['structure'])
      : structurePoint(null, transcript, week),
    cueChecklist: Array.isArray(rest.cueChecklist)
      ? (rest.cueChecklist as ShortSpeakingFeedback['cueChecklist'])
      : cueChecklistFromEvidence(rest.cuePoints, transcript, planNotes),
    soundTips: Array.isArray(rest.soundTips)
      ? soundTipsForWeek(rest.soundTips, week) as ShortSpeakingFeedback['soundTips']
      : soundTips(transcript, { weekNumber: week }),
  };
}

/** All returned URLs are app routes; raw private Storage keys never enter the page. */
export async function loadWeekSpeakingSupport(weekNumber: number) {
  const config = speakingSupportConfig(weekNumber);
  const staticWeek = details.weeks.find((item) => item.number === weekNumber);
  if (!config || !staticWeek) return null;
  const projection = publicSpeakingSupport(config);
  if (!projection) return null;
  let attempt: SavedAttempt | null = null;
  let flow: Flow | null = null;
  let takes: Take[] = [];
  let failedTakeIds = new Set<string>();
  let weekRecorded: boolean | null = null;
  let available = true;
  let deleted = new Set<string>();
  try {
    const client = await createServerSupabase();
    const user = client ? (await client.auth.getUser()).data.user : null;
    if (client && user) {
      const completion = await client
        .from('week_output_submissions')
        .select('skill')
        .eq('user_id', user.id)
        .eq('week_number', weekNumber)
        .eq('skill', 'speaking')
        .maybeSingle();
      if (completion.error) available = false;
      else weekRecorded = Boolean(completion.data);
      const state = await client
        .from('week_speaking_flows')
        .select(
          'attempt_id,first_take_id,first_versions,retry_count,checks_used,model_unlocked,active_upload_id,active_check_id,active_since',
        )
        .eq('user_id', user.id)
        .eq('week_number', weekNumber)
        .maybeSingle();
      if (state.error) available = false;
      else if (state.data) {
        flow = state.data as Flow;
        const [saved, takeRows, checkRows, attemptRows] = await Promise.all([
          client
            .from('week_speaking_attempts')
            .select(
              'id,user_id,week_number,notes,first_recording_path,first_transcript,first_feedback,second_recording_path,second_transcript,second_feedback,created_at',
            )
            .eq('id', flow.attempt_id)
            .eq('user_id', user.id)
            .maybeSingle(),
          client
            .from('week_speaking_takes')
            .select(
              'id,user_id,week_number,attempt_id,kind,sequence,source_take_id,recording_path,status,transcript,feedback,selected_phrases,created_at',
            )
            .eq('user_id', user.id)
            .eq('week_number', weekNumber)
            .in('status', ['ready', 'checking', 'checked', 'abandoned'])
            .order('created_at', { ascending: true }),
          client
            .from('week_speaking_checks')
            .select('id,take_id,status')
            .eq('user_id', user.id)
            .eq('week_number', weekNumber),
          client
            .from('week_speaking_attempts')
            .select('first_recording_path,second_recording_path')
            .eq('user_id', user.id)
            .eq('week_number', weekNumber),
        ]);
        if (saved.error || takeRows.error || checkRows.error || attemptRows.error || !saved.data) available = false;
        else {
          attempt = saved.data as SavedAttempt;
          takes = ((takeRows.data ?? []) as Take[]).filter((take) => !isUnheardTake(take));
          const checks = checkRows.data ?? [];
          failedTakeIds = new Set(checks.filter((row) => row.status === 'failed').map((row) => String(row.take_id)));
          // A check that gave no feedback is never one of the learner's five.
          flow.checks_used = weeklyChecksUsed({ flow, checks, attempts: attemptRows.data ?? [] });
        }
      } else {
        const legacy = await client
          .from('week_speaking_attempts')
          .select(
            'id,user_id,week_number,notes,first_recording_path,first_transcript,first_feedback,second_recording_path,second_transcript,second_feedback,created_at',
          )
          .eq('user_id', user.id)
          .eq('week_number', weekNumber)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false });
        if (legacy.error) available = false;
        else {
          const rows = (legacy.data ?? []) as SavedAttempt[];
          attempt =
            rows.find((row) => Boolean(row.first_recording_path && row.first_transcript)) ?? null;
          if (attempt) {
            flow = {
              attempt_id: attempt.id,
              first_take_id: null,
              first_versions: 1,
              retry_count: attempt.second_recording_path ? 1 : 0,
              checks_used: Math.min(
                5,
                rows.reduce(
                  (total, row) =>
                    total +
                    Number(Boolean(row.first_recording_path)) +
                    Number(Boolean(row.second_recording_path)),
                  0,
                ),
              ),
              model_unlocked: true,
              active_upload_id: null,
              active_check_id: null,
              active_since: null,
            };
          }
        }
      }
      deleted = await deletedWeekRecordings(client, attempt ? [attempt] : [], takes);
    } else if (!client) available = false;
  } catch {
    available = false;
  }

  const unlocked = Boolean(flow?.model_unlocked && attempt?.first_recording_path && attempt.first_transcript);
  // The recorded model clip is the only audio this player offers. Its address is
  // in the database once the clip is released; there is no synthesised substitute.
  const modelAudioUrl = modelTalkUrl(weekNumber, (await getCachedWeekAudio(weekNumber))?.modelAudioUrl ?? null);
  const visibleTakes = takes.filter((take) =>
    ['ready', 'checking', 'checked', 'abandoned'].includes(take.status),
  );
  function project(take: Take): WeekTake {
    const practice = visibleTakes.find(
      (item) => item.kind === 'structure' && item.source_take_id === take.id,
    );
    return {
      id: take.id,
      sequence: take.sequence,
      status: take.status,
      transcript: take.transcript,
      feedback: feedbackFor(take.feedback, take.transcript, weekNumber, config!.planNotes),
      selectedPhrases: take.selected_phrases ?? [],
      href: deleted.has(take.id) ? null : weekSpeakingTakeRecording(take)?.href ?? null,
      deleted: deleted.has(take.id),
      canMoveOn: take.kind === 'retry' && take.status === 'ready' && failedTakeIds.has(take.id),
      practice: practice
        ? {
            id: practice.id,
            status: practice.status,
            transcript: practice.transcript,
            used: typeof practice.feedback?.used === 'boolean' ? practice.feedback.used : null,
          }
        : null,
    };
  }
  const first = visibleTakes.find((take) => take.id === flow?.first_take_id);
  const legacyFirst: WeekTake | null =
    unlocked && !first && attempt?.first_transcript
      ? {
          id: null,
          sequence: 1,
          status: 'checked',
          transcript: attempt.first_transcript,
          feedback: feedbackFor(
            attempt.first_feedback,
            attempt.first_transcript,
            weekNumber,
            config.planNotes,
            true,
          ),
          selectedPhrases: [],
          href: deleted.has(`${attempt.id}:1`) ? null : weekSpeakingAttemptRecordings(attempt)[0]?.href ?? null,
          deleted: deleted.has(`${attempt.id}:1`),
          canMoveOn: false,
          practice: null,
        }
      : null;
  const legacyRetry: WeekTake[] =
    unlocked && attempt?.second_recording_path && attempt.second_transcript
      ? [
          {
            id: null,
            sequence: 1,
            status: 'checked',
            transcript: attempt.second_transcript,
            feedback: feedbackFor(
              attempt.second_feedback,
              attempt.second_transcript,
              weekNumber,
              config.planNotes,
              true,
            ),
            selectedPhrases: [],
            href: deleted.has(`${attempt.id}:2`)
              ? null
              : weekSpeakingAttemptRecordings(attempt).find((recording) => recording.takeNumber === 2)
                ?.href ?? null,
            deleted: deleted.has(`${attempt.id}:2`),
            canMoveOn: false,
            practice: null,
          },
        ]
      : [];
  const recordings = [
    ...weekSpeakingAttemptRecordings(attempt),
    ...visibleTakes
      .map(weekSpeakingTakeRecording)
      .filter((recording): recording is NonNullable<typeof recording> => Boolean(recording)),
  ].map((recording) => (deleted.has(recording.id) ? { ...recording, deleted: true } : recording));
  return {
    ...projection,
    available,
    weekRecorded,
    attemptId: attempt?.id ?? null,
    notes: attempt?.notes ?? null,
    first: first ? project(first) : legacyFirst,
    tries: [...legacyRetry, ...visibleTakes.filter((take) => take.kind === 'retry').map(project)],
    firstVersions: flow?.first_versions ?? 0,
    retryCount: flow?.retry_count ?? 0,
    checksUsed: flow?.checks_used ?? 0,
    pending: Boolean(
      (flow?.active_upload_id || flow?.active_check_id) &&
        (!flow.active_since || Date.now() - Date.parse(flow.active_since) < 31 * 60_000),
    ),
    recordings,
    model: unlocked ? { text: staticWeek.speaking.model, audioUrl: modelAudioUrl, parts: config.modelParts } : null,
    unlocked,
    usefulPhrases: unlocked ? config.noticePhrases : [],
  };
}
