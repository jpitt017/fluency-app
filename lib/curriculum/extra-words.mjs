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

/** The course words this learner already has a Review card for. */
export async function courseCardKeys(client, userId) {
  const { data, error } = await client.from('vocab_cards').select('vocab_items(term)').eq('user_id', userId).eq('suspended', false);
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

/** The line under the box when some words have to wait. */
export function waitingWordsLine(count) {
  if (!count) return '';
  return `You've added ${EXTRA_WORDS_A_WEEK} extra words this week, which is the limit. ${count === 1 ? 'This word' : `These ${count} words`} will go into Review next week.`;
}
