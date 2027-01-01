import { isCourseWeek } from './course-weeks.mjs';

/**
 * Listening audio: which track a learner may hear, and how to describe it.
 *
 * Real voice actors are the plan for the four tracks listed here. The tracks of
 * later weeks are in listening-track.ts, on the server only. Until those recordings
 * exist, approved weeks play a synthetic (AI) trial recording. Two rules keep
 * that honest and reversible:
 *
 * 1. A track plays only when its week has one AND its
 *    `listening_audio_trials` row is `released`. Every row starts
 *    `unreleased`, so shipping this code plays nothing.
 * 2. The label always says the voice is synthetic, as the listening
 *    production notes require.
 *
 * The module is deliberately client-safe: no network, no `server-only`, no
 * environment reads, no transcript or answer data.
 */

/** Every player of a course or model recording says the voice is AI (7.1). */
export const AI_VOICE_LABEL = 'AI voice';
export const AI_TRIAL_LABEL = 'AI voice (British)';
export const AI_TRIAL_SOURCE = 'ai-trial';

export interface TrialSpeaker {
  speaker: string;
  accent: string;
}

export interface TrialTrack {
  week: number;
  title: string;
  seconds: number;
  hosts: readonly TrialSpeaker[];
}

/** What the page needs to know about a track of any week. */
export type ListeningTrack = Pick<TrialTrack, 'week' | 'hosts'>;

/** Mirrors the four authored listening scripts in weeks-01-04-details.json. */
export const TRIAL_TRACKS: readonly TrialTrack[] = [
  {
    week: 1,
    title: '"Fresh Starts" podcast',
    seconds: 150,
    hosts: [
      { speaker: 'Host', accent: 'southern English' },
      { speaker: 'Ellie', accent: 'Scottish' },
    ],
  },
  {
    week: 2,
    title: 'Plans in the office kitchen',
    seconds: 140,
    hosts: [
      { speaker: 'Aisha', accent: 'London' },
      { speaker: 'Tom', accent: 'northern English' },
    ],
  },
  {
    week: 3,
    title: "A new flatmate's first day",
    seconds: 140,
    hosts: [
      { speaker: 'Dan', accent: 'Welsh' },
      { speaker: 'Marta', accent: 'West Midlands' },
    ],
  },
  {
    week: 4,
    title: 'A walking tour of York',
    seconds: 135,
    hosts: [{ speaker: 'Joanne', accent: 'Yorkshire' }],
  },
];

export const TRIAL_WEEKS: readonly number[] = TRIAL_TRACKS.map((track) => track.week);

/** The folder of a week's group of four: Week 5 is in "weeks-05-08/ai-trial/". */
function trialFolder(week: number): string {
  if (!isCourseWeek(week)) throw new RangeError('The course has Weeks 1 to 32.');
  const first = Math.floor((week - 1) / 4) * 4 + 1;
  return `weeks-${[first, first + 3].map((number) => String(number).padStart(2, '0')).join('-')}/ai-trial/`;
}

/** Storage keys inside the public `course-audio` bucket. Derived, never user input. */
export function trialAudioKey(week: number): string {
  return `${trialFolder(week)}week-${week}-listening.mp3`;
}

export function trialCaptionsKey(week: number): string {
  return `${trialFolder(week)}week-${week}-listening.vtt`;
}

export function trialTrack(week: number): TrialTrack | null {
  return TRIAL_TRACKS.find((track) => track.week === week) ?? null;
}

/** "Host (southern English) · Ellie (Scottish)" — accent metadata for learners. */
export function describeTrialSpeakers(track: ListeningTrack | null): string | null {
  const hosts = track?.hosts;
  if (!hosts?.length) return null;
  return hosts.map((host) => `${host.speaker} (${host.accent})`).join(' · ');
}

export interface TrialRow {
  week: number;
  audio_url: string | null;
  captions_url?: string | null;
  source?: string | null;
  duration_seconds?: number | string | null;
  released?: boolean | null;
}

export interface PlayableTrial {
  week: number;
  audioUrl: string;
  captionsUrl: string | null;
  label: string;
  speakers: string | null;
  /** The real length, saved when the track was made: shown before Play. */
  durationSeconds: number;
  /**
   * How many listens the page *suggests*: one for the main idea, one for detail.
   * It is guidance, not a limit — the player no longer stops at it, and the count
   * is reported to the teacher so repeated listening is visible.
   */
  playsSuggested: number;
}

/**
 * The suggested number of listens. Kept as a name so the guidance sentence and
 * the counting agree; it must never be used to block playback.
 */
export const TRIAL_PLAYS_SUGGESTED = 2;

/**
 * Fails closed. A week with no track, a missing row, a row that is
 * still `unreleased`, a row that is not the AI trial, or a row without an
 * uploaded `audio_url` all return null, so the page keeps saying
 * "Audio coming soon." instead of leaking an unapproved recording.
 *
 * `track` is the week's own track: listeningTrack() gives it for every week.
 * Without it, only the four tracks listed here are known.
 */
export function resolveTrialAudio(
  week: number,
  rows: readonly TrialRow[] | null | undefined,
  track: ListeningTrack | null = trialTrack(week),
): PlayableTrial | null {
  if (!isCourseWeek(week) || track?.week !== week) return null;
  const row = rows?.find((item) => item.week === week);
  if (!row) return null;
  if (row.source !== AI_TRIAL_SOURCE) return null;
  if (row.released !== true) return null;
  const audioUrl = row.audio_url?.trim();
  if (!audioUrl) return null;
  return {
    week,
    audioUrl,
    captionsUrl: row.captions_url?.trim() || null,
    label: AI_TRIAL_LABEL,
    speakers: describeTrialSpeakers(track),
    durationSeconds: Math.max(0, Number(row.duration_seconds) || 0),
    playsSuggested: TRIAL_PLAYS_SUGGESTED,
  };
}

export function trialPlayKey(week: number): string {
  return `fluency:listening-trial-plays:week-${week}`;
}

/**
 * Reading a stored counter must never throw, even when storage is blocked.
 *
 * There is no upper clamp any more: the old one capped the count at the play
 * limit so a tampered counter could not unlock a third listen. With no limit to
 * unlock, clamping would only hide how often the track was really played, which
 * is the number the teacher now sees. A sane upper bound stays so a corrupt value
 * cannot overflow the display.
 */
export const PLAYS_COUNT_MAX = 1000;

export function playsUsed(raw: string | null | undefined): number {
  const parsed = Number.parseInt(String(raw ?? '0'), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, PLAYS_COUNT_MAX);
}

/** A play is worth reporting to the teacher only when it is a real number in range. */
export function isReportablePlay(week: unknown, count: unknown): boolean {
  return (
    isCourseWeek(week) &&
    Number.isInteger(count) && (count as number) >= 1 && (count as number) <= PLAYS_COUNT_MAX
  );
}
