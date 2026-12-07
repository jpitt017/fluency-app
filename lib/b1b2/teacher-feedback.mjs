/**
 * Teacher feedback on one piece of learner work.
 *
 * Shared by the server pages (the teacher's queue and the learner's week page /
 * portfolio / dashboard) and by the API route that writes it, so the limits and
 * the "which work is this?" mapping live in exactly one place and can be tested
 * without a database or a browser.
 *
 * A comment is one `teacher_feedback` row (0101) pointing at exactly one target:
 *
 *   writing  -> writing_submissions(id)
 *   take     -> week_speaking_takes(id)        (weekly speaking, any take)
 *   attempt  -> speaking_attempts(id)          (Labs speaking)
 *   part3    -> speaking_part3_turns(id)       (spoken Part 3)
 *
 * A Review-worthy mistake ticked with the comment is a separate, explicit
 * `{ original, corrected, category, explanation? }` object; the route refuses
 * more than two of them and the migration caps the same number again.
 */

/** What a teacher's comment can be attached to. */
export const FEEDBACK_TARGETS = ['writing', 'take', 'attempt', 'part3'];

/** The longest comment a teacher may leave, in characters. */
export const MAX_FEEDBACK_COMMENT = 500;

/** How many mistakes one comment may turn into Review cards. */
export const MAX_FEEDBACK_MISTAKES = 2;

/** The database's error_category values (the enum in 0024). */
export const FEEDBACK_ERROR_CATEGORIES = [
  'article',
  'preposition',
  'tense',
  'collocation',
  'word_order',
  'connector',
  'subject_verb',
  'countable_uncountable',
  'modal_verb',
  'spelling',
  'punctuation',
  'word_choice',
  'other',
];

export const FEEDBACK_ERROR_CATEGORY_LABELS = {
  article: 'Articles (a / an / the)',
  preposition: 'Prepositions',
  tense: 'Tense',
  collocation: 'Collocation',
  word_order: 'Word order',
  connector: 'Linking words',
  subject_verb: 'Subject–verb agreement',
  countable_uncountable: 'Countable / uncountable',
  modal_verb: 'Modal verbs',
  spelling: 'Spelling',
  punctuation: 'Punctuation',
  word_choice: 'Word choice',
  other: 'Other',
};

export function isFeedbackTarget(value) {
  return FEEDBACK_TARGETS.includes(String(value));
}

/**
 * Trim a comment and enforce the 500-character cap the database also enforces.
 * Returns the stored text or an error string; never silently truncates, because
 * a teacher who wrote 505 characters must see that, not lose their ending.
 */
export function normalizeTeacherComment(raw) {
  if (typeof raw !== 'string') return { ok: false, error: 'Write a comment first.' };
  const comment = raw.trim();
  if (!comment) return { ok: false, error: 'Write a comment first.' };
  if (comment.length > MAX_FEEDBACK_COMMENT) {
    return {
      ok: false,
      error: `A comment can be up to ${MAX_FEEDBACK_COMMENT} characters. Yours is ${comment.length}.`,
    };
  }
  return { ok: true, comment };
}

/**
 * Validate the optional ticked mistakes.
 *
 * At most two, each with the learner's own sentence and the correction; the
 * category must be one the database will accept, and a mistake whose
 * "correction" is identical to the original is dropped rather than turned into
 * a Review card that teaches nothing.
 */
export function normalizeTeacherMistakes(raw) {
  if (raw === undefined || raw === null) return { ok: true, mistakes: [] };
  if (!Array.isArray(raw)) return { ok: false, error: 'Mistakes must be a list.' };
  if (raw.length > MAX_FEEDBACK_MISTAKES) {
    return { ok: false, error: `Tick at most ${MAX_FEEDBACK_MISTAKES} review-worthy mistakes.` };
  }
  const mistakes = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { ok: false, error: 'Each mistake needs a sentence.' };
    const original = typeof item.original === 'string' ? item.original.trim() : '';
    const corrected = typeof item.corrected === 'string' ? item.corrected.trim() : '';
    const category = typeof item.category === 'string' && item.category ? item.category : 'other';
    const explanation = typeof item.explanation === 'string' ? item.explanation.trim() : '';
    if (!original || !corrected) {
      return { ok: false, error: 'Each ticked mistake needs the sentence and its correction.' };
    }
    if (original.length > 300 || corrected.length > 400) {
      return { ok: false, error: 'A ticked sentence is too long to make a Review card.' };
    }
    if (!FEEDBACK_ERROR_CATEGORIES.includes(category)) {
      return { ok: false, error: 'Choose a mistake type the Review cards know.' };
    }
    if (original.toLowerCase() === corrected.toLowerCase()) continue;
    mistakes.push({
      original,
      corrected,
      category,
      ...(explanation ? { explanation: explanation.slice(0, 500) } : {}),
    });
  }
  return { ok: true, mistakes };
}

/**
 * Which target a piece of work is, for the teacher queue's links.
 * `kind` is the `teacher_feedback.kind` ('writing' | 'speaking').
 */
export function feedbackTargetForRecord(kind, source) {
  if (kind === 'writing') return 'writing';
  if (source === 'part3') return 'part3';
  if (source === 'take') return 'take';
  return 'attempt';
}

/**
 * The learner-facing heading. The name is the teacher's display name at the
 * time they wrote it, stored on the row so an older comment survives a rename
 * (and so the learner never needs to read the teacher's profile).
 */
export function teacherFeedbackHeading(teacherName) {
  const name = typeof teacherName === 'string' && teacherName.trim() ? teacherName.trim() : 'your teacher';
  return `Teacher feedback from ${name}`;
}

/** How old a comment is, in the words a learner reads ("2 days ago"). */
export function feedbackAge(createdAt, now = new Date()) {
  const then = new Date(createdAt);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.max(0, Math.floor((now.getTime() - then.getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;
  return then.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The dashboard badge: how many pieces of work have feedback the learner has
 * not looked at yet. `seenAt` is the single marker on their profile, so this is
 * a pure comparison and needs no per-row read flag.
 *
 * @param {{ createdAt: string }[]} feedback  every comment for this learner
 * @param {string | null | undefined} seenAt  `profiles.teacher_feedback_seen_at`
 */
export function unseenTeacherFeedbackCount(feedback, seenAt) {
  const seen = seenAt ? Date.parse(seenAt) : Number.NaN;
  return feedback.filter((item) => {
    const at = Date.parse(item.createdAt);
    if (Number.isNaN(at)) return false;
    return Number.isNaN(seen) ? true : at > seen;
  }).length;
}

/** Group a flat feedback list by the piece of work it describes. */
export function groupFeedbackByTarget(feedback) {
  const map = new Map();
  for (const item of feedback) {
    const key = item.targetKey;
    if (!key) continue;
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return map;
}

/**
 * The `teacher_feedback` target a saved recording plays from.
 *
 * `SavedRecording.recordingUrl` is the app route that authorises playback, and
 * that route names exactly the row the teacher comments on:
 *
 *   /api/week/speaking/take/<takeId>                  -> take
 *   /api/speaking/part3/recording/<turnId>            -> part3
 *   /api/checkpoints/recording/<attemptId>            -> attempt
 *
 * Anything else (a legacy `/api/week/speaking/recording/<attempt>/<take>` route,
 * or an empty URL for an unreachable Labs attempt) has no comment of its own.
 */
export function recordingTargetKey(recordingUrl) {
  if (typeof recordingUrl !== 'string' || !recordingUrl) return null;
  const take = /^\/api\/week\/speaking\/take\/([0-9a-f-]{36})$/i.exec(recordingUrl);
  if (take) return `take:${take[1].toLowerCase()}`;
  const part3 = /^\/api\/speaking\/part3\/recording\/([0-9a-f-]{36})$/i.exec(recordingUrl);
  if (part3) return `part3:${part3[1].toLowerCase()}`;
  const attempt = /^\/api\/checkpoints\/recording\/([0-9a-f-]{36})$/i.exec(recordingUrl);
  if (attempt) return `attempt:${attempt[1].toLowerCase()}`;
  return null;
}
