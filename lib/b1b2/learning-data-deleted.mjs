import { DATA_DELETED_ELSEWHERE_EVENT } from './data-deleted-elsewhere.mjs';

/**
 * Tell every open page of this browser that the learner's data was deleted
 * here. Recordings that are not saved yet live only in a page's memory, so
 * clearing the browser's storage does not reach them: each page drops its own.
 */
export const LEARNING_DATA_DELETED_EVENT = 'fluency:learning-data-deleted';
const CHANNEL = 'fluency:learning-data';

export function announceLearningDataDeleted() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LEARNING_DATA_DELETED_EVENT));
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage('deleted');
    channel.close();
  } catch { /* old browser: the server still refuses a recording from before the deletion */ }
}

/** Run `callback` when the data is deleted on this page, in another tab or on another device. */
export function onLearningDataDeleted(callback) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(LEARNING_DATA_DELETED_EVENT, callback);
  window.addEventListener(DATA_DELETED_ELSEWHERE_EVENT, callback);
  /** @type {BroadcastChannel | null} */
  let channel = null;
  try {
    channel = new BroadcastChannel(CHANNEL);
    // This page is out of date too, so it also shows the page's reload notice.
    channel.onmessage = () => window.dispatchEvent(new CustomEvent(DATA_DELETED_ELSEWHERE_EVENT));
  } catch { /* as above */ }
  return () => {
    window.removeEventListener(LEARNING_DATA_DELETED_EVENT, callback);
    window.removeEventListener(DATA_DELETED_ELSEWHERE_EVENT, callback);
    channel?.close();
  };
}
