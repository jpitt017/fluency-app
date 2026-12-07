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

export const PART3_BUCKET = 'speaking-recordings';
export const PART3_SIGNED_URL_SECONDS = 60;
/** One discussion per week is capped server-side by the reserve RPC. */
export const PART3_MAX_TURNS_PER_WEEK = 12;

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
    label: `Week ${parsed.weekNumber} · Discussion turn ${Number(turn.turn_index)}`,
    href: part3TurnHref(turn.id),
  };
}

/**
 * Restore only this learner's canonical, ready turns, in conversation order.
 * Failed reservations also use a slot under the database's 12-turn cap.
 * The projection contains route URLs, never Storage keys or signed URLs.
 */
export function projectPart3Conversation(rows, userId, weekNumber) {
  const owned = (Array.isArray(rows) ? rows : []).filter((row) => (
    String(row?.user_id ?? '').toLowerCase() === String(userId ?? '').toLowerCase()
    && Number(row?.week_number) === Number(weekNumber)
    && Number.isInteger(Number(row?.turn_index))
    && Number(row.turn_index) >= 1 && Number(row.turn_index) <= PART3_MAX_TURNS_PER_WEEK
  ));
  const turnsUsed = owned.reduce((highest, row) => Math.max(highest, Number(row.turn_index)), 0);
  const turns = owned.flatMap((row) => {
    const recording = part3TurnRecording(row);
    if (!recording || typeof row.transcript !== 'string' || !row.transcript.trim()) return [];
    return [{
      turnId: recording.id,
      turnIndex: recording.turnIndex,
      href: recording.href,
      transcript: row.transcript,
      reply: typeof row.reply === 'string' ? row.reply : '',
    }];
  }).sort((a, b) => a.turnIndex - b.turnIndex);
  return { turns, turnsUsed };
}

/** A discussion is finished only when its latest saved turn was evaluated. */
export function isPart3ConversationFinished(rows, attempts, userId, weekNumber) {
  const { turns } = projectPart3Conversation(rows, userId, weekNumber);
  const latest = turns.at(-1);
  if (!latest) return false;
  const row = rows.find((entry) => entry?.id === latest.turnId);
  return (Array.isArray(attempts) ? attempts : []).some((attempt) => (
    attempt?.status === 'evaluated'
    && attempt?.feedback?.partType === 'discuss_and_decide'
    && attempt?.audio_path === row?.recording_path
  ));
}
