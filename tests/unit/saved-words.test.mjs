import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nameTokens, plainWord, sentenceOf, textTokens } from '../../lib/curriculum/word-text.mjs';
import { authoredPhraseAt, authoredPhrases, loadSavedWords, meaningForSavedWord, removeSavedWord, saveWord } from '../../lib/curriculum/saved-words.mjs';
import { readWordMeaning, wordMeaningMessages } from '../../lib/b1b2/word-meaning-prompt.mjs';
import { projectReadingSupport } from '../../lib/curriculum/reading-support.mjs';
import { projectSupport } from '../../lib/curriculum/listening-support.mjs';

const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const dir = 'supabase-b1-b2/content/curriculum';
const details = json(`${dir}/weeks-01-04-details.json`);
const support = { reading: json(`${dir}/reading-support-weeks-01-04.json`), listening: json(`${dir}/listening-support-weeks-01-04.json`) };
const meanings = json('lib/curriculum/vocabulary-meanings.json');
const course = (skill, week) => ({
  text: skill === 'reading' ? details.reading.weeks[week - 1].text : details.listening.weeks[week - 1].script,
  phrases: authoredPhrases(support[skill].weeks[week - 1], Object.fromEntries(meanings.weeks[week - 1].definitions.map((entry) => [entry.target.toLowerCase(), entry.definition]))),
});
const at = (text, word, nth = 0) => textTokens(text).filter((token) => token.text === word)[nth].index;

test('names of people and places are known in every text, and nothing else is', () => {
  const names = (skill, week) => {
    const { text } = course(skill, week);
    const tokens = textTokens(text);
    return [...new Set([...nameTokens(text)].map((index) => tokens[index].text))].sort().join(' ');
  };
  assert.deepEqual([1, 2, 3, 4].map((week) => names('reading', week)), [
    "Lucía's Manchester Seville UK",
    'Daniel Sam',
    'Jess Park Priya Road Sam',
    'Abbey Bath Baths Bridge Crescent England Heritage London Pulteney Royal Site World',
  ]);
  assert.deepEqual([1, 2, 3, 4].map((week) => names('listening', week)), [
    'Ellie Fresh Host Inverness London Scotland Starts',
    'Aisha Sarah Tom',
    'Dan Jack Marta',
    'England Europe Joanne Minster Shambles York',
  ]);
});

test('the page and the server number the words of a text in the same way', () => {
  for (const week of [1, 2, 3, 4]) {
    const reading = course('reading', week).text;
    assert.equal(projectReadingSupport(support.reading, week, { text: reading }).text.map((part) => part.text).join(''), reading);
    const script = course('listening', week).text;
    assert.equal(projectSupport(support.listening, week, { script }).transcript.map((part) => part.text).join(''), script);
  }
});

test('the card gets the sentence the word was tapped in, without the speaker', () => {
  const { text } = course('listening', 1);
  const tokens = textTokens(text);
  assert.equal(sentenceOf(text, tokens[at(text, 'bank')]), "I used to work in a bank in the city, and I'd leave home at seven every morning.");
  assert.equal(sentenceOf(text, tokens[0]), '', 'a speaker name is not a word of the text');
  const reading = course('reading', 1).text;
  assert.match(sentenceOf(reading, textTokens(reading)[at(reading, 'eat')]), /^In Seville I used to eat outside/);
  assert.equal(plainWord(reading, textTokens(reading)[at(reading, 'Work')]), 'work');
  assert.match(sentenceOf(course('reading', 3).text, textTokens(course('reading', 3).text)[at(course('reading', 3).text, 'Bills')]), /^Bills: We split/);
});

test('a word inside a phrase the course explains gives the whole phrase', () => {
  const { text, phrases } = course('reading', 1);
  const used = textTokens(text).find((token) => token.text === 'used' && text.slice(token.end).startsWith(' to it')).index;
  const phrase = authoredPhraseAt(text, used, phrases);
  assert.deepEqual([phrase.term, phrase.start, phrase.end, phrase.card], ['get used to', used - 1, used + 1, true]);
  // The other "used" ("I used to eat outside") is not that phrase.
  assert.equal(authoredPhraseAt(text, at(text, 'used'), phrases), null);
  const gloss = authoredPhraseAt(text, at(text, 'give'), phrases);
  assert.deepEqual([gloss.term, gloss.card, Boolean(gloss.es)], ['give up', false, true]);
});

/** A small stand-in for the 0109 table and functions. */
function database({ rows = [], course: courseTerms = [], add, claim = true } = {}) {
  const calls = [];
  const query = (table) => {
    let values = null;
    const filters = [];
    const run = () => {
      if (table === 'vocab_cards') return { data: courseTerms.map((term) => ({ vocab_items: { term } })), error: null };
      const found = rows.filter((row) => filters.every((filter) => filter(row)));
      if (values?.word_key && rows.some((row) => row.word_key === values.word_key && !found.includes(row))) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      if (values) found.forEach((row) => Object.assign(row, values));
      return { data: found, error: null };
    };
    const api = {
      select: () => api, order: () => api, limit: () => api, gte: () => api,
      update: (next) => { values = next; calls.push(['update', next]); return api; },
      eq: (key, value) => { filters.push((row) => row[key] === value); return api; },
      is: (key, value) => { filters.push((row) => row[key] === value); return api; },
      in: (key, list) => { filters.push((row) => list.includes(row[key])); return api; },
      maybeSingle: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
      then: (done) => done(run()),
    };
    return api;
  };
  const rpc = async (name, args) => {
    calls.push([name, args]);
    if (name === 'add_extra_words') return { data: [add(args.p_words[0], rows)], error: null };
    if (name === 'claim_extra_word_meaning') return { data: claim, error: null };
    if (name === 'remove_saved_word') { const index = rows.findIndex((row) => row.id === args.p_word_id); if (index >= 0) rows.splice(index, 1); return { data: index >= 0, error: null }; }
    if (name === 'set_extra_word_kept') { rows.find((row) => row.id === args.p_word_id).status = 'active'; return { data: { status: 'active' }, error: null }; }
    throw new Error(name);
  };
  return { client: { from: query, rpc }, rows, calls };
}
const row = (values) => ({
  id: 'w1', user_id: 'u', source: 'personal', week_number: 1, skill: 'reading', status: 'active', word_key: 'square', term: 'square', sentence: 'S.',
  text_start: null, text_end: null, meaning: null, meaning_es: null, meaning_source: null, meaning_requested_at: null, first_reviewed_on: null, created_at: new Date().toISOString(), ...values,
});
const inserting = (word, rows) => {
  const made = row({ id: 'new', word_key: word.word_key, term: word.term, sentence: word.sentence, text_start: word.text_start, text_end: word.text_end, meaning: word.meaning ?? null, meaning_es: word.meaning_es ?? null, meaning_source: word.meaning ? 'course' : null });
  rows.push(made);
  return { id: 'new', status: 'active', existed: false };
};
const save = (db, word, options = {}) => {
  const source = course('reading', 1);
  return saveWord({ client: db.client, admin: db.client, userId: 'u', week: 1, skill: 'reading', finished: false, position: typeof word === 'number' ? word : at(source.text, word), ...source, ...options });
};
const usedInPhrase = (() => { const { text } = course('reading', 1); return textTokens(text).find((token) => token.text === 'used' && text.slice(token.end).startsWith(' to it')).index; })();

test('saving takes the word and its sentence from the course text', async () => {
  const db = database({ add: inserting });
  const saved = await save(db, 'rained');
  assert.deepEqual([saved.ok, saved.word.term, saved.word.sentence, saved.word.meaning], [true, 'rained', "In Manchester it was dark by five o'clock, and it rained nearly every day.", null]);
  // Tapping it again opens the same card and adds nothing.
  const again = await save(db, 'rained');
  assert.deepEqual([again.word.id, again.existed, db.calls.filter(([name]) => name === 'add_extra_words').length], ['new', true, 1]);
});

test('a card word keeps its meaning hidden until the questions are finished', async () => {
  const before = await save(database({ add: inserting }), usedInPhrase);
  assert.deepEqual([before.word.term, before.word.meaning], ['get used to', null]);
  const after = await save(database({ add: inserting }), usedInPhrase, { finished: true });
  assert.ok(after.word.meaning);
  assert.equal(after.word.ai, false, "the course's own meaning is not labelled as AI");
  // A gloss is open in the text all the time, so its meaning is too.
  assert.ok((await save(database({ add: inserting }), 'colleague')).word.meaning);
});

test('names, course cards, the weekly limit and bad word numbers are refused', async () => {
  const none = () => { throw new Error('nothing may be saved'); };
  assert.equal((await save(database({ add: none }), 'Seville')).refused, 'name');
  assert.deepEqual(await save(database({ add: none, course: ['get used to'] }), usedInPhrase), { supported: true, ok: false, refused: 'in_review', term: 'get used to' });
  assert.equal((await save(database({ add: () => ({ status: 'saved_limit' }) }), 'rained')).refused, 'limit');
  for (const position of [99999, -1]) assert.equal((await save(database({ add: none }), position)).invalid, true);
});

const meaningFor = (db, saved, ask) => meaningForSavedWord({ client: db.client, admin: db.client, userId: 'u', row: saved, ...course('reading', 1), ask });
const never = async () => { throw new Error('the AI must not be asked'); };

test('the AI is asked only when there is no stored meaning and no course meaning', async () => {
  const stored = row({ meaning: 'stored', meaning_source: 'ai' });
  assert.equal((await meaningFor(database({ rows: [stored] }), stored, never)).word.meaning, 'stored');
  const card = row({ term: 'get used to', word_key: 'get used to', text_start: usedInPhrase - 1, text_end: usedInPhrase + 1 });
  assert.equal((await meaningFor(database({ rows: [card] }), card, never)).word.ai, false);
  const claimed = row({ text_start: at(course('reading', 1).text, 'rained'), text_end: at(course('reading', 1).text, 'rained') });
  assert.equal((await meaningFor(database({ rows: [claimed], claim: false }), claimed, never)).problem, 'busy');
});

const { text: text1 } = course('reading', 1);
const looked = at(text1, 'home');
const saved = (values = {}) => row({ term: 'home', word_key: 'home', text_start: looked, text_end: looked, ...values });
const phraseAnswer = async (sentence, word) => ({ name: false, card: 'go home', meaning: 'return to your house', spanish: 'volver a casa', start: word - 1, end: word });

test('an AI meaning is stored once, with the phrase on the card', async () => {
  const db = database({ rows: [saved()] });
  const result = await meaningFor(db, db.rows[0], phraseAnswer);
  assert.deepEqual([result.word.term, result.word.meaning, result.word.es, result.word.ai, result.word.start, result.word.end], ['go home', 'return to your house', 'volver a casa', true, looked - 1, looked]);
  assert.equal((await meaningFor(db, db.rows[0], never)).word.term, 'go home');
});

test('when the AI fails the word stays, and the learner can ask again', async () => {
  const db = database({ rows: [saved()] });
  assert.equal((await meaningFor(db, db.rows[0], async () => ({ problem: 'allowance' }))).problem, 'allowance');
  assert.deepEqual([db.rows.length, db.rows[0].term, db.rows[0].meaning], [1, 'home', null]);
  assert.ok(Date.now() - Date.parse(db.rows[0].meaning_requested_at) > 120_000, 'old enough for a new claim');
});

test('a phrase that is already a card never makes a second one; a name goes', async () => {
  for (const [db, answer, problem] of [
    [database({ rows: [saved()], course: ['go home'] }), phraseAnswer, 'in_review'],
    [database({ rows: [saved(), row({ id: 'w2', word_key: 'go home' })] }), phraseAnswer, 'in_review'],
    [database({ rows: [saved()] }), async () => ({ name: true }), 'name'],
  ]) {
    assert.equal((await meaningFor(db, db.rows[0], answer)).problem, problem);
    assert.equal(db.rows.some((item) => item.id === 'w1'), false);
  }
  // A word that was reviewed keeps its card and its place.
  const db = database({ rows: [saved({ first_reviewed_on: '2026-12-23' })], course: ['go home'] });
  const kept = await meaningFor(db, db.rows[0], phraseAnswer);
  assert.deepEqual([kept.word.term, kept.word.meaning], ['home', 'return to your house']);
});

test('the AI answer must fit the sentence', () => {
  const sentence = 'It took me a long time to get used to it.';
  const word = 8;
  const good = { name: false, text: 'get used to', card: 'get used to', meaning: 'become familiar with something.', spanish: 'acostumbrarse a' };
  assert.deepEqual(readWordMeaning(good, sentence, word), { name: false, card: 'get used to', meaning: 'become familiar with something', spanish: 'acostumbrarse a', start: 7, end: 9 });
  assert.deepEqual(readWordMeaning({ name: true }, sentence, word), { name: true });
  for (const bad of [{ text: 'a long time' }, { text: 'used for' }, { text: '' }, { card: '' }, { meaning: '' }, { meaning: 'get used to' }, { spanish: null }, { spanish: 'x'.repeat(121) }]) {
    assert.equal(readWordMeaning({ ...good, ...bad }, sentence, word), null, JSON.stringify(bad));
  }
  assert.equal(wordMeaningMessages(sentence, word)[1].content, 'Sentence: It took me a long time to get [[used]] to it.');
});

test('before 0109 nothing is offered; a visitor sees it only where it exists', async () => {
  const missing = { code: 'PGRST205', message: 'Could not find the table' };
  const query = (error) => { const api = { select: () => api, eq: () => api, in: () => api, gte: () => api, limit: async () => ({ error }), then: (done) => done({ data: null, error }) }; return api; };
  const client = (error) => ({ from: () => query(error), rpc: async () => ({ data: null, error }) });
  const off = { supported: false, count: 0, words: [] };
  const text = { week: 1, skill: 'reading' };
  assert.deepEqual(await loadSavedWords({ client: client(missing), admin: null, userId: 'u', ...text }), off);
  assert.deepEqual(await loadSavedWords({ client: client(null), admin: client(missing), userId: null, ...text }), off);
  assert.equal((await loadSavedWords({ client: client(null), admin: client(null), userId: null, ...text })).supported, true);
  assert.equal((await removeSavedWord(client(missing), 'id')).supported, false);
});

test('the route takes a text and a number, never a word, and keeps the transcript gate', () => {
  const route = readFileSync('src/app/api/week/saved-words/route.ts', 'utf8');
  const schema = route.slice(route.indexOf('const RequestSchema'), route.indexOf('type Client'));
  assert.deepEqual([...schema.matchAll(/^\s+(\w+): z\./gm)].map((match) => match[1]), ['action', 'week', 'skill', 'position']);
  assert.equal([...schema.matchAll(/z\.strictObject/g)].length, 2);
  assert.match(route, /if \(skill === 'listening' && !finished\) return reply\([^;]*403\)/);
  assert.match(route, /if \(row\.meaning \|\| !finished \|\| body\.action === 'look'\) return/);
  assert.ok(route.indexOf('await enforceAiUsage(') < route.indexOf('await createGroqJsonCompletion('));
});
