/**
 * Extra words in Review: Words to know and saved words (task 49, Phases 5 and 6).
 *
 * The database keeps the limits (migration 0109): 15 a week together, five of
 * them saved words. Nothing here can raise them. Every call also works before
 * 0109 is live: a missing table or function means `supported: false`, and the
 * page then hides the feature.
 */

/** What the page says and shows. The database holds the enforced values. */
export const EXTRA_WORDS_A_WEEK = 15;

const MISSING_CODES = new Set(['42P01', '42883', 'PGRST202', 'PGRST205']);

/** The 0109 tables and functions are not in this database yet. */
export function extraWordsMissing(error) {
  if (!error) return false;
  return MISSING_CODES.has(String(error.code ?? ''))
    || /could not find the (?:table|function)|(?:relation|function) .* does not exist/i.test(String(error.message ?? ''));
}

/** One key per word: "a rota", "Rota" and "the rota" are the same card. */
export function extraWordKey(term) {
  return String(term ?? '')
    .toLocaleLowerCase('en-GB')
    .replace(/[’‘]/g, "'")
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^\s*(?:an?|the|to)\s+/, '')
    .replace(/[^\p{L}\p{N}' -]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The sentences of a course text, without the speaker names of a script. */
export function textSentences(text) {
  return String(text ?? '')
    .split(/\n+/)
    .flatMap((line) => line.replace(/^\s*[A-Z][\p{L}' ]{0,30}:\s+/u, '').match(/[^.!?…]+(?:[.!?…]+["”’']?|$)/gu) ?? [])
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** The first sentence of the text that uses the word: the card's example. */
export function exampleSentence(text, term) {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(String(term ?? '').trim())}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu');
  return textSentences(text).find((sentence) => pattern.test(sentence)) ?? '';
}

/** Words to know as the database function takes them. */
export function wordsToKnowRows(words, text) {
  const seen = new Set();
  return (words ?? []).flatMap((entry) => {
    const key = extraWordKey(entry.word ?? entry.term);
    if (!key || seen.has(key)) return [];
    seen.add(key);
    return [{ word_key: key, term: entry.word ?? entry.term, sentence: exampleSentence(text, entry.term ?? entry.word), meaning: entry.meaning, meaning_es: entry.es }];
  });
}

/** The course words this learner already has a Review card for; with `reported`, the ones they reported. */
export async function courseCardKeys(client, userId, { reported = false } = {}) {
  const { data, error } = await client.from('vocab_cards').select('vocab_items(term)').eq('user_id', userId).eq('suspended', reported);
  if (error) {
    console.error('[extra-words] could not read course cards:', error.message);
    return new Set();
  }
  return new Set((data ?? []).flatMap((row) => {
    const item = Array.isArray(row.vocab_items) ? row.vocab_items[0] : row.vocab_items;
    return item?.term ? [extraWordKey(item.term)] : [];
  }));
}

/**
 * Put a finished text's Words to know into Review and say where each one is.
 * Opening the box again changes nothing: a word keeps the learner's choice.
 */
export async function addWordsToKnow({ client, admin, userId, week, skill, words, text }) {
  const rows = wordsToKnowRows(words, text);
  const course = await courseCardKeys(client, userId);
  const { data, error } = await admin.rpc('add_extra_words', {
    p_user_id: userId, p_source: 'words_to_know', p_week: week, p_skill: skill,
    p_words: rows.filter((row) => !course.has(row.word_key)),
  });
  if (error) {
    if (!extraWordsMissing(error)) console.error('[extra-words] could not add words:', error.message);
    return { supported: !extraWordsMissing(error), ok: false, items: [] };
  }
  const saved = new Map((data ?? []).map((row) => [row.word_key, row]));
  return {
    supported: true,
    ok: true,
    items: rows.map((row) => {
      const found = saved.get(row.word_key);
      return { word: row.term, meaning: row.meaning, es: row.meaning_es, id: found?.id ?? null, status: found?.status ?? 'course' };
    }),
  };
}

/** Tick or untick one word. RLS and the function keep it to the learner's own. */
export async function setWordKept(client, id, kept) {
  const { data, error } = await client.rpc('set_extra_word_kept', { p_word_id: id, p_kept: kept });
  if (!error) return { supported: true, ok: true, status: data?.status };
  if (!extraWordsMissing(error)) console.error('[extra-words] could not save the choice:', error.message);
  return { supported: !extraWordsMissing(error), ok: false, notFound: error.code === 'P0002' };
}

const CARD_COLUMNS = 'id, source, week_number, skill, word_key, term, sentence, meaning, meaning_es, meaning_source, due_at, interval_days, stability, difficulty, fsrs_state, learning_steps, reps, lapses, last_review_at, last_reviewed_on, first_reviewed_on, check_due_at';

/**
 * The learner's extra words that are due, and how many were reviewed today.
 * With `ahead`, the next ones to come due. A word that has since become a
 * course card is left out: one word is never two cards.
 */
export async function loadExtraReviewCards(client, userId, { now = new Date(), ahead = 0 } = {}) {
  const none = { cards: [], reviewedToday: 0, newToday: 0 };
  // Words that waited for a new week go in now, before the queue is read.
  const released = await client.rpc('release_waiting_extra_words');
  if (extraWordsMissing(released.error)) return none;
  if (released.error) console.error('[extra-words] could not release waiting words:', released.error.message);
  const today = now.toISOString().slice(0, 10);
  const mine = (columns, options) => client.from('learner_extra_words').select(columns, options).eq('user_id', userId);
  const active = mine(CARD_COLUMNS).eq('status', 'active').is('finished_at', null).order('due_at', { ascending: true });
  const [due, reviewed, first] = await Promise.all([
    ahead ? active.gt('due_at', now.toISOString()).limit(ahead) : active.lte('due_at', now.toISOString()).limit(200),
    mine('id', { count: 'exact', head: true }).eq('last_reviewed_on', today),
    mine('id', { count: 'exact', head: true }).eq('first_reviewed_on', today),
  ]);
  if (due.error) {
    if (!extraWordsMissing(due.error)) console.error('[extra-words] could not read cards:', due.error.message);
    return none;
  }
  const course = due.data?.length ? await courseCardKeys(client, userId) : new Set();
  return {
    cards: (due.data ?? []).filter((row) => !course.has(row.word_key)).map((row) => {
      const { word_key: key, sentence, meaning, meaning_es: es, ...schedule } = row;
      void key;
      return { ...schedule, type: 'extra', definition: meaning ?? '', example: sentence, translation_es: es, hasTypedAnswer: false };
    }),
    reviewedToday: reviewed.count ?? 0,
    newToday: first.count ?? 0,
  };
}

/** How many extra words are due by `end`, for "Tomorrow: 4 cards." */
export async function countExtraCardsDue(client, userId, end) {
  const { data, error } = await client.from('learner_extra_words').select('word_key')
    .eq('user_id', userId).eq('status', 'active').is('finished_at', null).lte('due_at', end);
  if (error || !data?.length) return 0;
  const course = await courseCardKeys(client, userId);
  return data.filter((row) => !course.has(row.word_key)).length;
}

/**
 * Add one card's time to today's total. It is for the teacher's average only,
 * so a failure never costs the learner their review.
 */
export async function recordReviewTime(client, seconds) {
  try {
    const { error } = await client.rpc('record_review_time', { p_seconds: Math.round(Number(seconds) || 0) });
    if (error && !extraWordsMissing(error)) console.error('[review] could not record review time:', error.message);
  } catch (error) {
    console.error('[review] could not record review time:', error);
  }
}

/** The line under the box when some words have to wait. */
export function waitingWordsLine(count) {
  if (!count) return '';
  return `You've added ${EXTRA_WORDS_A_WEEK} extra words this week, which is the limit. ${count === 1 ? 'This word' : `These ${count} words`} will go into Review next week.`;
}
