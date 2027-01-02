import { deletedRecordings } from './recording-retention.mjs';
import { part3Discussions, part3TurnRecording, part3TurnSource } from './speaking-part3.mjs';

/**
 * The Part 3 recordings a teacher can play. The links are app routes: the
 * 60-second private link is made only when the teacher presses Play, and a
 * Storage key never reaches the page.
 *
 * @typedef {{ id: string, weekNumber: number, turnIndex: number, label: string, href: string, deleted?: boolean }} Part3Recording
 */

/** @param {any} attempt a `speaking_attempts` row */
export function isPart3Attempt(attempt) {
  return attempt?.feedback?.partType === 'discuss_and_decide';
}

/**
 * Every playable turn, by turn id. Audio deleted after 12 months says so.
 * @param {any} client
 * @param {any[]} turns `speaking_part3_turns` rows
 * @returns {Promise<Map<string, Part3Recording>>}
 */
export async function teacherPart3Recordings(client, turns) {
  const playable = turns.filter((turn) => part3TurnRecording(turn));
  const deleted = await deletedRecordings(client, playable.map((turn) => ({
    key: String(turn.id), path: turn.recording_path, createdAt: turn.created_at,
  })));
  return new Map(playable.map((turn) => {
    const recording = /** @type {Part3Recording} */ (part3TurnRecording(turn));
    return [recording.id, deleted.has(recording.id) ? { ...recording, deleted: true } : recording];
  }));
}

/** The turn a checked discussion ends with: the one whose file the attempt keeps. */
function lastTurnOf(attempt, turns) {
  return turns.find((turn) => turn.recording_path === attempt.audio_path && turn.user_id === attempt.user_id);
}

/**
 * "(Practice)" after the title of a discussion or turn from the Labs. From Week
 * 5 its topic is not the one on the week page.
 * @param {any} turn
 */
export const part3PlaceLabel = (turn) => (part3TurnSource(turn) === 'labs' ? ' (Practice)' : '');

/**
 * The same for a checked discussion.
 * @param {any} attempt
 * @param {any[]} turns
 */
export function part3AttemptPlaceLabel(attempt, turns) {
  return isPart3Attempt(attempt) && attempt.audio_path ? part3PlaceLabel(lastTurnOf(attempt, turns)) : '';
}

/**
 * The recordings behind one checked discussion, in order. The attempt keeps
 * the key of its last turn, so its discussion is the turns up to that one, in
 * the same conversation (from Week 5: the week page or the Labs).
 * An attempt with no saved recording has none: never guess from the week.
 *
 * @param {any} attempt
 * @param {any[]} turns
 * @param {Map<string, Part3Recording>} recordings
 * @returns {Part3Recording[]}
 */
export function part3AttemptRecordings(attempt, turns, recordings) {
  if (!isPart3Attempt(attempt) || !attempt.audio_path) return [];
  const last = lastTurnOf(attempt, turns);
  if (!last || !recordings.has(String(last.id))) return [];
  const sameWeek = turns
    .filter((turn) => turn.user_id === last.user_id && Number(turn.week_number) === Number(last.week_number)
      && part3TurnSource(turn) === part3TurnSource(last) && recordings.has(String(turn.id)))
    .sort((a, b) => Number(a.turn_index) - Number(b.turn_index));
  const discussion = part3Discussions(sameWeek).find((group) => group.includes(last)) ?? [last];
  return discussion.slice(0, discussion.indexOf(last) + 1)
    .map((turn) => /** @type {Part3Recording} */ (recordings.get(String(turn.id))));
}
