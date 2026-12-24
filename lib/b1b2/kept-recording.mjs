/**
 * A recording that could not be saved stays on the page, in memory only.
 * These are its words, and how a page decides that it is being left.
 */
export const KEPT_RECORDING_TITLE = "Your recording isn't saved yet";
export const TRY_SAVING_AGAIN = 'Try saving again';
export const RECORD_AGAIN = 'Record again';
export const KEPT_RECORDING_LEAVE_WARNING = "Your recording isn't saved yet. If you leave this page, you will lose it. Do you want to leave?";
export const KEPT_RECORDING_DISCARD_WARNING = "Your recording isn't saved yet. If you go on, you will lose it. Do you want to go on?";
export const KEPT_RECORDING_OFFLINE = "We couldn't save it because the connection dropped. It is still on this page. Check your connection, then try again.";
export const KEPT_RECORDING_FAILED = "Sorry, we couldn't save it. It is still on this page, so you can try again.";
export const KEPT_RECORDING_SIGNED_OUT = 'You are signed out. Your recording is still on this page. Sign in again in a new tab, then come back and try again.';

/**
 * Why the save failed, in words that never cost the learner the recording.
 * `status` is null when no answer came back. A server message that asks for a
 * refresh would throw the recording away, so it is replaced.
 */
export function keptRecordingMessage(status, serverMessage = '') {
  if (status === null) return KEPT_RECORDING_OFFLINE;
  if (status === 401) return KEPT_RECORDING_SIGNED_OUT;
  const message = String(serverMessage ?? '').trim();
  if (!message || /\b(?:refresh|reload)\b/i.test(message)) return KEPT_RECORDING_FAILED;
  return message;
}

/**
 * Does this click open another page in this tab? A new tab, a download and a
 * link inside the page keep the recording, so they need no question.
 */
export function clickLeavesPage(event, currentHref) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  const link = event.target?.closest?.('a[href]');
  if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return false;
  let next;
  let current;
  try { next = new URL(link.href, currentHref); current = new URL(currentHref); } catch { return false; }
  if (!/^https?:$/.test(next.protocol)) return false;
  return next.origin !== current.origin || next.pathname !== current.pathname || next.search !== current.search;
}
