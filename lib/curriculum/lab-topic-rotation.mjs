/**
 * Topic/discussion rotation for the Speaking lab (task 36).
 *
 * Pure module with no imports, safe to load in the browser: the lab keeps the
 * recently used topic and discussion ids in localStorage (try/catch, no
 * migration) so returning learners do not get the same task every time.
 *
 * Rules (A2/B3): never repeat the previous item immediately, prefer items the
 * learner has not used recently, and stay deterministic so tests can pin the
 * behaviour. The pool itself is built server-side from unlocked weeks only.
 */

export const LAB_TOPIC_RECENT_KEY = 'fluency-labs-speaking-recent-topics';
export const LAB_DISCUSSION_RECENT_KEY = 'fluency-labs-part3-recent-discussions';
export const RECENT_LIMIT = 8;

/** Parse a stored recent-id list; anything unexpected becomes an empty list. */
export function parseRecentIds(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id) => typeof id === 'string' && id).slice(-RECENT_LIMIT);
  } catch {
    return [];
  }
}

/** Append an id to the recent list (most recent last), capped at the limit. */
export function pushRecentId(recentIds, id, limit = RECENT_LIMIT) {
  const list = Array.isArray(recentIds) ? recentIds.filter((item) => typeof item === 'string' && item) : [];
  if (typeof id !== 'string' || !id) return list.slice(-limit);
  return [...list.filter((item) => item !== id), id].slice(-limit);
}

/**
 * The next item id in pool order: the first item that is neither the current
 * one nor recently used. If every other item was used recently, fall back to
 * the first item that is not the current one, so the previous item is never
 * repeated immediately. Returns null for an empty pool.
 */
export function nextItemId(items, currentId, recentIds) {
  const pool = Array.isArray(items) ? items.filter((item) => item && typeof item.id === 'string') : [];
  if (pool.length === 0) return null;
  const recent = new Set(Array.isArray(recentIds) ? recentIds : []);
  const fresh = pool.find((item) => item.id !== currentId && !recent.has(item.id));
  if (fresh) return fresh.id;
  const other = pool.find((item) => item.id !== currentId);
  return other ? other.id : pool[0].id;
}

/**
 * Task 49 (7.12): the conversation a Labs "Discuss and decide" topic opens
 * with. Saved turns are shown only for the topic the page opened with, and
 * only for Weeks 1–4, whose saved turns belong to that authored topic. After
 * "Another discussion", every topic — the first one included — starts a new,
 * empty conversation; the old turns stay in My work. The week's turn cap
 * always carries over, so a new topic never gives extra turns.
 */
export function labConversationFor({ week, isOpeningTopic, saved, turnsUsedForWeek }) {
  const turnsUsed = Math.max(saved?.turnsUsed ?? 0, turnsUsedForWeek ?? 0);
  const restore = Boolean(isOpeningTopic) && Number.isInteger(week) && week <= 4 && Array.isArray(saved?.turns);
  return {
    conversation: {
      turns: restore ? saved.turns : [],
      turnsUsed,
      finished: restore ? Boolean(saved.finished) : false,
      ...(restore && typeof saved.shownFinished === 'boolean' ? { shownFinished: saved.shownFinished } : {}),
    },
    historyHidden: !restore && turnsUsed > 0,
  };
}
