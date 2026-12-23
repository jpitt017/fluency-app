import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  addWordsToKnow, countExtraCardsDue, exampleSentence, extraWordKey, loadExtraReviewCards, waitingWordsLine, wordsToKnowRows,
} from '../../lib/curriculum/extra-words.mjs';
import { DAILY_CAP, NEW_CARDS_PER_DAY, orderQueue, planQueue } from '../../lib/b1b2/review-queue.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const details = read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
const support = {
  reading: read('supabase-b1-b2/content/curriculum/reading-support-weeks-01-04.json'),
  listening: read('supabase-b1-b2/content/curriculum/listening-support-weeks-01-04.json'),
};
const textOf = (skill, week) => {
  const entry = details[skill].weeks.find((item) => item.week === week);
  return skill === 'reading' ? entry.text : entry.script;
};

/** A small stand-in for the Supabase client: filters are recorded, rows are given. */
function fakeClient(tables, rpc = async () => ({ data: 0, error: null })) {
  return {
    rpc,
    from(table) {
      const query = { calls: [] };
      for (const name of ['select', 'eq', 'is', 'gt', 'lte', 'order', 'limit']) {
        query[name] = (...args) => { query.calls.push([name, ...args]); return query; };
      }
      query.then = (resolve) => resolve(tables[table]?.(query.calls) ?? { data: [], count: 0, error: null });
      return query;
    },
  };
}

test('one key per word, whatever its article or capital letter', () => {
  assert.equal(extraWordKey('a rota'), 'rota');
  assert.equal(extraWordKey('Rota'), 'rota');
  assert.equal(extraWordKey('to look after (someone)'), 'look after');
  assert.equal(extraWordKey('the café’s'), "café's");
});

test('every Word to know has a card with its meaning, its Spanish and a sentence from its own text', () => {
  for (const skill of ['reading', 'listening']) {
    for (const { week, wordsToKnow } of support[skill].weeks) {
      const rows = wordsToKnowRows(wordsToKnow, textOf(skill, week));
      assert.equal(rows.length, wordsToKnow.length, `Week ${week} ${skill}: no word is lost`);
      rows.forEach((row, index) => {
        const where = `Week ${week} ${skill}: ${row.term}`;
        assert.ok(row.meaning && row.meaning_es && row.word_key, where);
        assert.ok(row.sentence.toLowerCase().includes(wordsToKnow[index].term.toLowerCase()), `${where} needs its sentence`);
        assert.ok(row.sentence.length <= 600 && row.term.length <= 80, where);
        assert.doesNotMatch(row.sentence, /^[A-Z][a-z]+:/, `${where} must not start with a speaker name`);
      });
    }
  }
});

test('Week 3 "rota" has the same key in reading and listening', () => {
  const keys = ['reading', 'listening'].map((skill) => wordsToKnowRows(
    support[skill].weeks.find((entry) => entry.week === 3).wordsToKnow, textOf(skill, 3)).map((row) => row.word_key));
  assert.ok(keys[0].includes('rota') && keys[1].includes('rota'));
});

test('a word that is already a course card is not added again', async () => {
  let sent;
  const client = fakeClient({ vocab_cards: () => ({ data: [{ vocab_items: { term: 'the rota' } }], error: null }) });
  const admin = { rpc: async (_name, args) => { sent = args; return { data: args.p_words.map((row) => ({ id: `id-${row.word_key}`, word_key: row.word_key, status: 'active' })), error: null }; } };
  const words = [{ word: 'a rota', term: 'rota', meaning: 'a list', es: 'un turno' }, { word: 'a shift', term: 'shift', meaning: 'work time', es: 'un turno' }];
  const result = await addWordsToKnow({ client, admin, userId: 'u', week: 3, skill: 'reading', words, text: 'Check the rota. My shift is late.' });
  assert.deepEqual(sent.p_words.map((row) => row.word_key), ['shift']);
  assert.deepEqual(result.items.map((item) => [item.word, item.status]), [['a rota', 'course'], ['a shift', 'active']]);
});

test('an example is a whole sentence and matches whole words only', () => {
  assert.equal(exampleSentence('Ana: The rotation is slow. Look at the rota, please!', 'rota'), 'Look at the rota, please!');
  assert.equal(exampleSentence('Nothing here.', 'rota'), '');
});

test('the waiting line says the limit and how many words wait', () => {
  assert.equal(waitingWordsLine(0), '');
  assert.equal(waitingWordsLine(3), "You've added 15 extra words this week, which is the limit. These 3 words will go into Review next week.");
  assert.match(waitingWordsLine(1), /This word will go into Review next week\.$/);
});

const card = (type, n, extra = {}) => ({ id: `${type}-${String(n).padStart(2, '0')}`, type, due_at: '2026-12-01T00:00:00Z', reps: 0, ...extra });
const many = (type, count, extra) => Array.from({ length: count }, (_, n) => card(type, n, extra));

test('16 course cards and 15 extra words: course cards first, inside the same daily limits', () => {
  // All of them new: only 10 new cards a day, and all 10 are course cards.
  const fresh = planQueue([...many('extra', 15, { due_at: '2026-11-01T00:00:00Z' }), ...many('vocab', 16)]);
  assert.equal(fresh.cards.length, NEW_CARDS_PER_DAY);
  assert.ok(fresh.cards.every((item) => item.type === 'vocab'));

  // All seen before: 16 course cards, then 4 extra words fill the 20.
  const due = planQueue([...many('extra', 15, { reps: 2, due_at: '2026-11-01T00:00:00Z' }), ...many('vocab', 16, { reps: 2 })]);
  assert.equal(due.cards.length, DAILY_CAP);
  assert.deepEqual(due.cards.map((item) => item.type), [...Array(16).fill('vocab'), ...Array(4).fill('extra')]);
  assert.equal(due.remaining, 11);

  // The next days: once the course cards are done, the extra words come in, 10 new a day.
  assert.equal(planQueue(many('extra', 15)).cards.length, NEW_CARDS_PER_DAY);
  assert.equal(planQueue(many('extra', 15), { newToday: 6, reviewedToday: 6 }).cards.length, 4);
});

test('mistake cards and course cards, even new ones, come before a due extra word', () => {
  const order = orderQueue([card('extra', 1, { reps: 3 }), card('vocab', 1), card('error', 1), card('extra', 2), card('error', 2, { reps: 1 })]);
  assert.deepEqual(order.map((item) => item.id), ['error-02', 'error-01', 'vocab-01', 'extra-01', 'extra-02']);
});

const row = (word_key, extra = {}) => ({ id: word_key, source: 'words_to_know', word_key, term: word_key, sentence: `A ${word_key}.`, meaning: 'm', meaning_es: 'es', due_at: '2026-12-01T00:00:00Z', reps: 0, ...extra });

test('Review reads extra words, and leaves out one that has become a course card', async () => {
  const client = fakeClient({
    learner_extra_words: (calls) => calls.some(([name, , options]) => name === 'select' && options?.head)
      ? { count: 2, error: null } : { data: [row('rota'), row('shift')], error: null },
    vocab_cards: () => ({ data: [{ vocab_items: { term: 'a rota' } }], error: null }),
  });
  const result = await loadExtraReviewCards(client, 'u');
  assert.deepEqual(result.cards.map((item) => [item.type, item.term, item.definition, item.example]), [['extra', 'shift', 'm', 'A shift.']]);
  assert.equal('word_key' in result.cards[0], false);
  assert.equal(result.reviewedToday, 2);
  assert.equal(await countExtraCardsDue(client, 'u', '2026-12-02'), 1);
});

test('before 0109 is live, Review works as it did', async () => {
  const missing = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
  assert.deepEqual(await loadExtraReviewCards(fakeClient({}, async () => missing), 'u'), { cards: [], reviewedToday: 0, newToday: 0 });
  const noTable = fakeClient({ learner_extra_words: () => ({ data: null, error: { code: 'PGRST205', message: 'Could not find the table' } }) });
  assert.equal(await countExtraCardsDue(noTable, 'u', '2026-12-02'), 0);
});

test('the word box sits under the score, and nothing in it moves the learner on', () => {
  const task = readFileSync('components/b1b2/WeekInputTask.tsx', 'utf8');
  assert.ok(task.indexOf('<EndScreen') < task.indexOf('<ReviewWordsBox') && task.indexOf('<ReviewWordsBox') < task.indexOf('{after}'));
  const box = readFileSync('components/b1b2/ReviewWordsBox.tsx', 'utf8');
  assert.doesNotMatch(box, /useRouter|changeStep|scrollIntoView|\.focus\(/);
});

test('the browser sends only a week, a skill and a tick: never a word', () => {
  const route = readFileSync('src/app/api/week/words/route.ts', 'utf8');
  const schema = route.slice(route.indexOf('const RequestSchema'), route.indexOf('export async function POST'));
  assert.doesNotMatch(schema, /term|word|sentence|meaning/);
  assert.ok(route.indexOf('if (!content || !finished)') < route.indexOf('addWordsToKnow({'));
});
