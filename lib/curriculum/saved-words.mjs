/**
 * Saving a word from a reading text or an open transcript (task 49 · Phase 6).
 *
 * The browser sends the text and a word number. Everything else is read here:
 * the word, its sentence and any meaning the course already has. The limits are
 * the database's (0109). Before 0109 is live every call says `supported: false`.
 */
import { courseCardKeys, exampleSentence, extraWordKey, extraWordsMissing, setWordKept } from './extra-words.mjs';
import { madridWeekStart } from './extra-input.mjs';
import { isWord, nameTokens, plainWord, sentenceOf, sentenceRanges, textTokens } from './word-text.mjs';

export const SAVED_WORDS_A_WEEK = 5;

const COLUMNS = 'id, source, week_number, skill, word_key, term, sentence, text_start, text_end, meaning, meaning_es, meaning_source, meaning_requested_at, status, first_reviewed_on, created_at';

/** One saved word as the page may see it. */
export function savedWordView(row) {
  return {
    id: row.id, term: row.term, sentence: row.sentence, start: row.text_start, end: row.text_end, status: row.status,
    meaning: row.meaning, es: row.meaning_es, ai: row.meaning_source === 'ai', tried: row.meaning_requested_at !== null,
  };
}

/** Green words of a transcript that stand in another form than their card. */
const CARD_FORMS = { 'looking forward to': 'look forward to' };

/**
 * The phrases of this text that the course explains itself, longest first. The
 * meaning of a card word is `locked` until the questions are finished, exactly
 * as in the text. `known` marks the text's own Words to know; they come first,
 * because an amber word can be one of them too.
 */
export function authoredPhrases(support, cardMeanings = {}) {
  const phrases = [];
  const add = (inText, term, meaning, es, kind) => {
    if (inText && meaning) phrases.push({ inText, term, meaning, es: es ?? '', card: kind === 'card', known: kind === 'known' });
  };
  for (const word of support?.wordsToKnow ?? []) add(word.term, word.word, word.meaning, word.es, 'known');
  for (const gloss of support?.glosses ?? []) add(gloss.tap, gloss.tap, gloss.meaning, gloss.es, 'gloss');
  for (const entry of support?.cardWords ?? []) {
    const { text, card } = typeof entry === 'string' ? { text: entry, card: CARD_FORMS[entry.toLowerCase()] ?? entry } : entry;
    add(text, card.toLocaleLowerCase('en-GB'), cardMeanings[card.toLowerCase()], '', 'card');
  }
  return phrases.sort((a, b) => textTokens(b.inText).length - textTokens(a.inText).length);
}

/** The course's own phrase around a word, with its place in the text. */
export function authoredPhraseAt(text, position, phrases) {
  const tokens = textTokens(text);
  const lower = (value) => value.toLocaleLowerCase('en-GB').replace(/’/g, "'");
  for (const phrase of phrases) {
    const words = textTokens(phrase.inText).map((token) => lower(token.text));
    for (let start = Math.max(0, position - words.length + 1); start <= position; start += 1) {
      if (words.every((word, offset) => tokens[start + offset] && lower(tokens[start + offset].text) === word)) {
        const term = /^\p{Lu}\p{Ll}/u.test(phrase.term) && !/ \p{Lu}/u.test(phrase.term)
          ? phrase.term[0].toLocaleLowerCase('en-GB') + phrase.term.slice(1) : phrase.term;
        return { ...phrase, term, start, end: start + words.length - 1 };
      }
    }
  }
  return null;
}

const own = (client, userId) => client.from('learner_extra_words').select(COLUMNS).eq('user_id', userId);

function failed(error, action) {
  if (!extraWordsMissing(error)) console.error(`[saved-words] could not ${action}:`, error.message);
  return { supported: !extraWordsMissing(error), ok: false };
}

const savedThisWeek = (rows, now = new Date()) =>
  rows.filter((row) => madridWeekStart(new Date(row.created_at)) === madridWeekStart(now)).length;

/** How many words the learner has saved this week, as the database counts them. */
export async function countSavedThisWeek(client, userId, now = new Date()) {
  const { data, error } = await client.from('learner_extra_words').select('created_at').eq('user_id', userId)
    .eq('source', 'personal').gte('created_at', new Date(now.getTime() - 8 * 86_400_000).toISOString());
  return error ? 0 : savedThisWeek(data ?? [], now);
}

/**
 * The words of this text that reach Review without being saved, with their
 * places. They never use one of the five saved places (task 49 · owner, 23 Dec):
 *
 *   in_review  there is a card already
 *   practice   a course word: its card is made when the learner first checks an
 *              answer about it in this week's Vocabulary. `practice` holds only
 *              the words that have such a question, so a course word without one
 *              ("tradition", Week 4) can still be saved.
 *   finish     a Word to know: its card is made with the score of this text
 *   next_week  a Word to know that waits for a place
 *   keep       a Word to know the learner may tick again here
 */
export function wordsOnTheWay({ text, phrases, practice, courseKeys, reportedKeys, rows, finished }) {
  const status = new Map(rows.map((row) => [row.word_key, row.status]));
  const tokens = textTokens(text);
  const found = [];
  for (let position = 0; position < tokens.length; position += 1) {
    const phrase = authoredPhraseAt(text, position, phrases);
    if (!phrase) continue;
    position = phrase.end;
    const key = extraWordKey(phrase.term);
    const now = status.get(key);
    const reason = courseKeys.has(key) || now === 'active' ? 'in_review'
      : now === 'waiting' ? 'next_week'
      : phrase.card && practice.has(key) ? 'practice'
      : phrase.known ? (finished ? 'keep' : 'finish') : null;
    if (reason && now !== 'reported' && !reportedKeys.has(key)) found.push({ start: phrase.start, end: phrase.end, term: phrase.term, reason });
  }
  return found;
}

/** What the page needs to open a text: this text's saved words and the week's count. */
export async function loadSavedWords({ client, admin, userId, week, skill, finished = false, source = null }) {
  const off = { supported: false, count: 0, words: [], onTheWay: [] };
  if (!userId) {
    // A visitor sees "Sign in to save words" only where saving exists.
    const { error } = admin ? await admin.from('extra_word_settings').select('singleton').limit(1) : { error: true };
    return error ? off : { ...off, supported: true };
  }
  const [words, count, courseKeys, reportedKeys, rows] = await Promise.all([
    own(client, userId).eq('source', 'personal').eq('week_number', week).eq('skill', skill).in('status', ['active', 'waiting']),
    countSavedThisWeek(client, userId),
    courseCardKeys(client, userId),
    courseCardKeys(client, userId, { reported: true }),
    client.from('learner_extra_words').select('word_key, status').eq('user_id', userId),
  ]);
  if (words.error) { failed(words.error, 'read saved words'); return off; }
  return {
    supported: true, count, words: (words.data ?? []).map(savedWordView),
    onTheWay: source ? wordsOnTheWay({ ...source, courseKeys, reportedKeys, rows: rows.data ?? [], finished }) : [],
  };
}

/** Every saved word, newest first, for My work. */
export async function loadAllSavedWords(client, userId) {
  const { data, error } = await own(client, userId).eq('source', 'personal').in('status', ['active', 'waiting']).order('created_at', { ascending: false });
  if (error) { failed(error, 'read saved words'); return { supported: false, words: [] }; }
  return { supported: true, words: (data ?? []).map((row) => ({ ...savedWordView(row), week: row.week_number, skill: row.skill })) };
}

async function readWord(client, userId, id) {
  const { data, error } = await own(client, userId).eq('id', id).maybeSingle();
  return error ? { ...failed(error, 'read a saved word'), row: null } : { supported: true, ok: true, row: data };
}

/**
 * Save the word at `position`. `finished` says whether this text's questions
 * are done; until then the meaning of a card word is not stored or sent.
 */
export async function saveWord({ client, admin, userId, week, skill, position, text, phrases, practice, finished }) {
  const token = textTokens(text)[position];
  const sentence = token ? sentenceOf(text, token) : '';
  if (!isWord(token) || !sentence) return { supported: true, ok: false, invalid: true };

  const mine = await own(client, userId).eq('source', 'personal').eq('week_number', week).eq('skill', skill).in('status', ['active', 'waiting']);
  if (mine.error) return failed(mine.error, 'read saved words');
  const again = (mine.data ?? []).find((row) => row.text_start !== null && row.text_start <= position && position <= row.text_end);
  if (again) return { supported: true, ok: true, word: savedWordView(again), existed: true };

  const authored = authoredPhraseAt(text, position, phrases);
  if (!authored && nameTokens(text).has(position)) return { supported: true, ok: false, refused: 'name' };
  const term = authored?.term ?? plainWord(text, token);
  const key = extraWordKey(term);
  if ((await courseCardKeys(client, userId)).has(key)) return { supported: true, ok: false, refused: 'in_review', term };
  if ((await courseCardKeys(client, userId, { reported: true })).has(key)) return { supported: true, ok: false, refused: 'reported', term };
  // These two reach Review by themselves, so they use none of the five places.
  if (practice.has(key)) return { supported: true, ok: false, refused: 'practice', term };
  if (authored?.known) {
    if (!finished) return { supported: true, ok: false, refused: 'finish', term };
    return keepWordToKnow({ client, admin, userId, week, skill, text, phrase: authored, key });
  }

  const meaning = authored && (finished || !authored.card) ? { meaning: authored.meaning, meaning_es: authored.es } : {};
  const { data, error } = await admin.rpc('add_extra_words', {
    p_user_id: userId, p_source: 'personal', p_week: week, p_skill: skill,
    p_words: [{ word_key: key, term, sentence, text_start: authored?.start ?? position, text_end: authored?.end ?? position, ...meaning }],
  });
  if (error) return failed(error, 'save a word');
  const added = data?.[0];
  if (added?.status === 'saved_limit') return { supported: true, ok: false, refused: 'limit' };
  if (added?.status === 'reported') return { supported: true, ok: false, refused: 'reported', term };
  // A Word to know the learner unticked earlier: saving it is a new yes.
  if (added?.status === 'unticked') {
    const kept = await setWordKept(client, added.id, true);
    if (!kept.ok) return { supported: kept.supported, ok: false };
  }
  const found = await readWord(client, userId, added.id);
  if (!found.row) return { supported: found.supported, ok: false };
  if (found.row.source !== 'personal') return { supported: true, ok: false, refused: 'in_review', term: found.row.term };
  return { supported: true, ok: true, word: savedWordView(found.row), existed: added.existed };
}

/**
 * A Word to know of a finished text: put it into Review as the word box does.
 * It counts in the 15 extra cards of the week, never in the five saved words.
 */
async function keepWordToKnow({ client, admin, userId, week, skill, text, phrase, key }) {
  const { data, error } = await admin.rpc('add_extra_words', {
    p_user_id: userId, p_source: 'words_to_know', p_week: week, p_skill: skill,
    p_words: [{ word_key: key, term: phrase.term, sentence: exampleSentence(text, phrase.inText), meaning: phrase.meaning, meaning_es: phrase.es }],
  });
  if (error) return failed(error, 'keep a Word to know');
  let status = data?.[0]?.status;
  if (status === 'unticked') {
    const kept = await setWordKept(client, data[0].id, true);
    if (!kept.ok) return { supported: kept.supported, ok: false };
    status = kept.status;
  }
  const refused = { active: 'in_review', waiting: 'next_week', reported: 'reported' }[status];
  return refused ? { supported: true, ok: false, refused, term: phrase.term } : { supported: true, ok: false };
}

/** Take a saved word out: "Undo", and "Remove" in My work. */
export async function removeSavedWord(client, id) {
  const { data, error } = await client.rpc('remove_saved_word', { p_word_id: id });
  return error ? failed(error, 'remove a word') : { supported: true, ok: true, removed: data === true };
}

/**
 * Give a saved word its meaning: the stored one, the course's own, or one from
 * the AI, in that order. `ask(sentence, word)` spends a unit, so it is called
 * once: only by the request that claimed the word in the database.
 */
export async function meaningForSavedWord({ client, admin, userId, row, text, phrases, practice, ask }) {
  const save = (values) => admin.from('learner_extra_words').update(values).eq('id', row.id).eq('user_id', userId)
    .is('meaning', null).in('status', ['active', 'waiting']).select(COLUMNS).maybeSingle();
  if (row.meaning) return { word: savedWordView(row) };
  const authored = authoredPhraseAt(text, row.text_start, phrases);
  if (authored) {
    const { data, error } = await save({ meaning: authored.meaning, meaning_es: authored.es, meaning_source: 'course' });
    return data ? { word: savedWordView(data) } : { ...(error && failed(error, 'save a meaning')), problem: 'failed' };
  }

  const claimed = await admin.rpc('claim_extra_word_meaning', { p_user_id: userId, p_word_id: row.id });
  if (claimed.error) { failed(claimed.error, 'claim a meaning'); return { problem: 'failed' }; }
  if (!claimed.data) return { problem: 'busy' };
  // The learner may ask again straight away after a failure, but the page never
  // does it alone: the time stays, only old enough for a new claim.
  const release = async (result) => {
    await admin.from('learner_extra_words').update({ meaning_requested_at: new Date(Date.now() - 180_000).toISOString() })
      .eq('id', row.id).eq('user_id', userId).is('meaning', null);
    return result;
  };

  const tokens = textTokens(text);
  const range = sentenceRanges(text).find((item) => tokens[row.text_start]?.start >= item.start && tokens[row.text_start].end <= item.end);
  if (!range) return release({ problem: 'failed' });
  const firstWord = tokens.findIndex((token) => token.start >= range.start);
  const answer = await ask(range.sentence, row.text_start - firstWord);
  if (answer.problem) return release(answer);

  // A name, or a phrase that is already a card: this one goes, and an
  // unreviewed word gives its place back.
  const drop = async (result) => { await removeSavedWord(client, row.id); return result; };
  if (answer.name) return drop({ problem: 'name' });
  const key = extraWordKey(answer.card);
  const values = {
    meaning: answer.meaning, meaning_es: answer.spanish, meaning_source: 'ai',
    text_start: firstWord + answer.start, text_end: firstWord + answer.end,
  };
  const changed = key !== row.word_key;
  // The dictionary form can be a course word: "challenges" is "challenge".
  if (changed && practice.has(key) && row.first_reviewed_on === null) return drop({ problem: 'practice', term: answer.card });
  const inReview = changed && (await courseCardKeys(client, userId)).has(key);
  const saved = inReview ? null : await save({ ...values, term: answer.card, word_key: key });
  if (saved?.data) return { word: savedWordView(saved.data) };
  if (inReview || saved?.error?.code === '23505') {
    if (row.first_reviewed_on === null) return drop({ problem: 'in_review', term: answer.card });
    const kept = await save(values);
    if (kept.data) return { word: savedWordView(kept.data) };
  }
  if (saved?.error) failed(saved.error, 'save a meaning');
  // No row: the learner undid the word while the AI was answering.
  return { problem: 'failed' };
}

export { readWord as readSavedWord };
