/**
 * Shared, client-safe helpers for the spoken "Discuss and decide" (Part 3)
 * turns. Every turn is one recorded answer inside the discussion, stored in
 * the existing private `speaking-recordings` bucket under a reserved key:
 *
 *   speaking-recordings/<auth user id>/part3/<week 1-32>/<turn uuid>.<ext>
 *
 * Keys are allocated by the database (`allocate_recording_key`, UUIDv8) and
 * reserved in `speaking_part3_turns` before any byte is written, so the 0081
 * deletion fence (patched in 0100 to accept these reservations) can authorise
 * the upload. The browser never receives a Storage key or a signed URL: it
 * gets a short route URL and the route handler mints a 60-second link.
 */

import { isOlderThanRetention } from './recording-retention.mjs';
import { isMissingColumn, isMissingFunction } from './schema-compat.mjs';

export const PART3_BUCKET = 'speaking-recordings';
export const PART3_SIGNED_URL_SECONDS = 60;
/** Turns of one conversation in the last 12 months, capped server-side by the reserve RPC. */
export const PART3_MAX_TURNS_PER_WEEK = 12;

/**
 * From this week the Labs topic and the week page topic are different, so each
 * place has its own saved conversation, turn numbers and turn limit (0114).
 * In the weeks before it both places share one, and its turns have no source.
 */
export const PART3_SEPARATE_FROM_WEEK = 5;

/** @typedef {'week' | 'labs'} Part3Source */

/**
 * The place a request comes from. Only the Labs name themselves. Null: unknown.
 * @param {unknown} value
 * @returns {Part3Source | null}
 */
export function part3Source(value) {
  if (value === 'labs') return 'labs';
  return value === null || value === undefined || value === '' || value === 'week' ? 'week' : null;
}

/**
 * Read turns of one conversation. `read` gets a function that adds the source
 * to a query; for Weeks 1-4, and on a database before 0114, it adds nothing.
 * @template {PromiseLike<any>} R
 * @param {number} week
 * @param {Part3Source} source
 * @param {(ofSource: <Q>(query: Q) => Q) => R} read
 * @returns {Promise<Awaited<R>>}
 */
export async function readPart3Turns(week, source, read) {
  if (week < PART3_SEPARATE_FROM_WEEK) return read((query) => query);
  const result = await read((query) => /** @type {any} */ (query).eq('source', source));
  return isMissingColumn(/** @type {any} */ (result)?.error) ? read((query) => query) : result;
}

/**
 * Read turns of several weeks or both places. `read` gets the extra column for
 * its list: the source, or nothing on a database before 0114.
 * @template T
 * @param {(sourceColumn: string) => PromiseLike<T>} read
 * @returns {Promise<T>}
 */
export async function readPart3TurnsWithSource(read) {
  const result = await read(',source');
  return isMissingColumn(/** @type {any} */ (result)?.error) ? read('') : result;
}

/**
 * Where a saved turn belongs: 'week', 'labs', null (from Week 5, saved before
 * the app knew), or undefined when the week has one shared conversation.
 * @param {any} turn a row read with `readPart3TurnsWithSource`
 * @returns {Part3Source | null | undefined}
 */
export function part3TurnSource(turn) {
  if (Number(turn?.week_number) < PART3_SEPARATE_FROM_WEEK) return undefined;
  return turn?.source;
}

/**
 * Reserve a turn in its conversation. Weeks 1-4, and a database before 0114,
 * use the function without a source.
 * @param {any} admin
 * @param {{ p_user_id: string, p_week_number: number, p_turn_id: string, p_extension: string }} turn
 * @param {Part3Source} source
 */
export async function reservePart3Turn(admin, turn, source) {
  if (turn.p_week_number >= PART3_SEPARATE_FROM_WEEK) {
    const reserved = await admin.rpc('reserve_speaking_part3_turn', { ...turn, p_source: source });
    if (!isMissingFunction(reserved.error)) return reserved;
  }
  return admin.rpc('reserve_speaking_part3_turn', turn);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WEEK_RE = /^(?:3[0-2]|[12][0-9]|[1-9])$/;
const PATH_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/part3\/(3[0-2]|[12][0-9]|[1-9])\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(webm|ogg|m4a)$/i;
const CONTENT_TYPE_BY_EXTENSION = {
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  webm: 'audio/webm',
};

/** The one supported audio extension for a recorded MIME type, or null. */
export function part3TurnExtension(mimeType) {
  const type = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (type === 'audio/mp4' || type === 'audio/x-m4a' || type === 'audio/m4a') return 'm4a';
  if (type === 'audio/ogg') return 'ogg';
  if (type === 'audio/webm') return 'webm';
  return null;
}

/** Build the one canonical, owner-prefixed Storage key for a Part 3 turn. */
export function part3TurnPath({ userId, weekNumber, turnId, extension }) {
  const user = String(userId ?? '');
  const turn = String(turnId ?? '');
  const week = Number(weekNumber);
  const ext = String(extension ?? '').toLowerCase();
  if (!UUID_RE.test(user)) throw new TypeError('A Part 3 recording needs a valid learner user id.');
  if (!Number.isInteger(week) || !WEEK_RE.test(String(week))) throw new TypeError('Part 3 recordings cover weeks 1–32.');
  if (!UUID_RE.test(turn)) throw new TypeError('A Part 3 recording needs a valid turn id.');
  if (!['webm', 'ogg', 'm4a'].includes(ext)) throw new TypeError('Unsupported Part 3 audio extension.');
  return `${user.toLowerCase()}/part3/${week}/${turn.toLowerCase()}.${ext}`;
}

/** Parse an owner-prefixed Part 3 turn key, or return null for anything else. */
export function parsePart3TurnPath(path) {
  if (typeof path !== 'string') return null;
  const match = PATH_RE.exec(path);
  if (!match) return null;
  return {
    userId: match[1].toLowerCase(),
    weekNumber: Number(match[2]),
    turnId: match[3].toLowerCase(),
    extension: match[4].toLowerCase(),
  };
}

export function isOwnedPart3TurnPath(path, userId) {
  const parsed = parsePart3TurnPath(path);
  return Boolean(parsed && parsed.userId === String(userId ?? '').toLowerCase());
}

export function part3ContentTypeFromPath(path) {
  const parsed = parsePart3TurnPath(path);
  return parsed ? CONTENT_TYPE_BY_EXTENSION[parsed.extension] : null;
}

/** The page-facing URL. Following it asks the server for a fresh signed link. */
export function part3TurnHref(turnId) {
  const turn = String(turnId ?? '');
  if (!UUID_RE.test(turn)) throw new TypeError('A Part 3 recording link needs a valid turn id.');
  return `/api/speaking/part3/recording/${encodeURIComponent(turn.toLowerCase())}`;
}

/**
 * Project only safe playback links from a database row; never return Storage
 * keys. A row only counts when its stored key is the canonical owner-prefixed
 * key for that exact row.
 */
export function part3TurnRecording(turn) {
  if (!turn || typeof turn !== 'object') return null;
  if (turn.status !== 'ready') return null;
  const parsed = parsePart3TurnPath(turn.recording_path);
  if (!parsed
    || parsed.userId !== String(turn.user_id ?? '').toLowerCase()
    || parsed.turnId !== String(turn.id ?? '').toLowerCase()
    || parsed.weekNumber !== Number(turn.week_number)) return null;
  return {
    id: String(turn.id),
    weekNumber: parsed.weekNumber,
    turnIndex: Number(turn.turn_index),
    label: `Week ${parsed.weekNumber} · ${part3TurnSource(turn) === 'labs' ? 'Practice discussion' : 'Discussion'} turn ${Number(turn.turn_index)}`,
    href: part3TurnHref(turn.id),
  };
}

/**
 * How many of the 12 turns are used. The database's rule (0110): count every
 * turn of the last 12 months, failed ones too. The highest turn number is not
 * the answer, because numbers go on above 12 when a learner repeats a week.
 */
export function part3TurnsUsed(rows, now = new Date()) {
  return (Array.isArray(rows) ? rows : []).filter((row) => row && !isOlderThanRetention(row.created_at, now)).length;
}

/**
 * Split saved turns, in order, into discussions. A turn starts a new one when
 * the turn before it was already over 12 months old: the chat was empty again.
 * @template T
 * @param {T[]} turns
 * @param {(turn: T) => any} [createdAt]
 * @returns {T[][]}
 */
export function part3Discussions(turns, createdAt = (turn) => /** @type {any} */ (turn).created_at) {
  const discussions = [];
  let previous = null;
  for (const turn of turns) {
    const at = createdAt(turn);
    const startsAgain = previous && Number.isFinite(Date.parse(at)) && isOlderThanRetention(createdAt(previous), new Date(at));
    if (!previous || startsAgain) discussions.push([]);
    discussions.at(-1).push(turn);
    previous = turn;
  }
  return discussions;
}

function ownedTurnRows(rows, userId, weekNumber) {
  return (Array.isArray(rows) ? rows : []).filter((row) => (
    String(row?.user_id ?? '').toLowerCase() === String(userId ?? '').toLowerCase()
    && Number(row?.week_number) === Number(weekNumber)
    && Number.isInteger(Number(row?.turn_index))
    && Number(row.turn_index) >= 1
  ));
}

/** The rows with a playable key and a transcript, grouped into discussions. */
function savedDiscussions(owned) {
  const saved = owned
    .filter((row) => part3TurnRecording(row) && typeof row.transcript === 'string' && row.transcript.trim())
    .sort((a, b) => Number(a.turn_index) - Number(b.turn_index));
  return part3Discussions(saved);
}

/**
 * Restore only this learner's canonical, ready turns, in conversation order.
 * Only the newest discussion comes back, and only while its last turn is under
 * 12 months old. After that the learner starts with an empty chat; the old
 * turns stay in My work.
 * The projection contains route URLs, never Storage keys or signed URLs.
 */
export function projectPart3Conversation(rows, userId, weekNumber, now = new Date()) {
  const owned = ownedTurnRows(rows, userId, weekNumber);
  const newest = savedDiscussions(owned).at(-1) ?? [];
  const shown = isOlderThanRetention(newest.at(-1)?.created_at, now) ? [] : newest;
  const turns = shown.map((row) => {
    const recording = part3TurnRecording(row);
    return {
      turnId: recording.id,
      turnIndex: recording.turnIndex,
      href: recording.href,
      transcript: row.transcript,
      reply: typeof row.reply === 'string' ? row.reply : '',
    };
  });
  return { turns, turnsUsed: part3TurnsUsed(owned, now) };
}

/**
 * The last saved turn of each discussion: the only turns that can be "finished".
 * @returns {any[]}
 */
export function lastPart3Turns(rows, userId, weekNumber) {
  return savedDiscussions(ownedTurnRows(rows, userId, weekNumber)).map((turns) => turns.at(-1));
}

/**
 * A discussion is finished only when its latest saved turn was evaluated. Once
 * finished, it stays finished when the learner starts a new one a year later,
 * and one that was never finished never becomes finished.
 */
export function isPart3ConversationFinished(rows, attempts, userId, weekNumber) {
  const lastPaths = new Set(lastPart3Turns(rows, userId, weekNumber).map((row) => row.recording_path));
  return (Array.isArray(attempts) ? attempts : []).some((attempt) => (
    attempt?.status === 'evaluated'
    && attempt?.feedback?.partType === 'discuss_and_decide'
    && lastPaths.has(attempt?.audio_path)
  ));
}
