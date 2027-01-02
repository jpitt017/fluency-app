// The speaking grammar mark is settled after every check, by the same rule as
// writing. Offline: a stand-in answers for the AI.
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { consistentGrammarVocabularyScore, doubtedSpeakingCorrections } from '../../lib/b1b2/speaking-score.mjs';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';

const textOf = (id) => MARKS_ANSWERS.find((item) => item.id === id).text;
const STRONG = textOf('speaking-strong');
const HARDER = textOf('speaking-strong-harder');
const fix = (original, corrected_sentence, explanation = 'Use the correct form here.', error_category = 'tense') => ({ original, corrected_sentence, explanation, error_category, severity: 'moderate' });
const HOSPITAL = fix('my grandfather was in hospital', 'my grandfather was in the hospital', 'Use the before hospital.', 'article');
const DOUBTFUL = fix('kept me going', 'helped me to continue', 'Use a clearer phrase.', 'word_choice');
const OPENED = fix('I would never open the shop', 'I would never have opened the shop', 'Use would have + past participle for an unreal past result: would never have opened.');
const WONDER = fix('I remember wondering what would I do next.', 'I remember wondering what I would do next.', 'Use normal word order.', 'word_order');

const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} });
const YES = { original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' };
const RIGHT = { original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' };
const UNSURE = { original_correct: 'no', corrected_correct: 'no', same_meaning: 'yes' };

/** One talk. `second`: what the other grammar checks answer. `verdict`: the last AI check. */
async function talk(text, score, corrections = [], { verdict = YES, second = [], saved = null, misheardWords } = {}) {
  const writes = [];
  let calls = 0;
  const groq = { chat: { completions: { create: async ({ messages }) => {
    calls += 1;
    if (messages[0].content.startsWith('You are an independent English correction verifier')) {
      if (verdict === 'down') throw Object.assign(new Error('down'), { status: 400 });
      const { edits } = JSON.parse(messages[1].content.slice(messages[1].content.indexOf('\n') + 1));
      return reply({ edits: edits.map(({ id }) => ({ id, ...verdict })) });
    }
    if (messages[0].content.includes('"areas": {')) return reply({ corrections, misheardWords, improvedResponse: text, areas: { grammar_and_vocabulary: { score }, discourse_management: { score: 4 } } });
    if (second === 'down') throw Object.assign(new Error('down'), { status: 400 });
    return reply({ corrections: second });
  } } } };
  const supabase = { rpc: async (name, args) => {
    if (name === 'set_owned_ai_eval_cache') writes.push(JSON.parse(JSON.stringify(args.p_response)));
    return { data: name === 'get_owned_ai_eval_cache' ? saved : null };
  } };
  const { info, warn } = console;
  console.info = console.warn = () => {};
  try {
    const result = await evaluateSpeakingTranscript({ groq, supabase, transcript: text, prompt: 'A change in your life', targetPhrase: '', weekNumber: 1, cueLabels: [] });
    return { mark: result.validated.areas.grammar_and_vocabulary.score, shown: result.validated.corrections, finished: result.everyCheckFinished, writes, calls };
  } finally { Object.assign(console, { info, warn }); }
}

test('a correct talk goes from 4 to 5, also when the app removed a false correction', async () => {
  assert.equal((await talk(STRONG, 4)).mark, 5);
  for (const options of [{}, { second: [HOSPITAL] }]) {
    const { mark, shown } = await talk(STRONG, 4, options.second ? [] : [HOSPITAL], options);
    assert.deepEqual(shown, []);
    assert.equal(mark, 5);
  }
  // No wide range of words is needed: simple correct English is enough.
  const plain = 'I like my town because it is quiet and clean. I live there with my parents and my sister. Every morning I walk to work, and I see the same people in the street. They always say hello to me. On Saturdays we go to the market and we buy fruit. Then we have lunch in a small bar near the park. My sister plays football on Sundays, so I go and watch her. I want to stay there because all my friends live near me and I am happy.';
  assert.equal((await talk(plain, 4)).mark, 5);
});

test('the last AI check can also clear the learner\'s words', async () => {
  const { mark, shown } = await talk(HARDER.replace('what would I do', 'what I would do'), 4, [OPENED], { verdict: RIGHT });
  assert.deepEqual(shown, []);
  assert.equal(mark, 5);
});

test('a real mistake or a doubt keeps it at 4', async () => {
  const real = await talk(HARDER, 4, [OPENED]);
  assert.equal(real.shown.length, 1);
  assert.equal(real.mark, 4);
  assert.equal((await talk(HARDER, 4, [OPENED], { verdict: UNSURE })).mark, 4, 'the last AI check was not sure');
  const doubt = await talk(STRONG, 4, [DOUBTFUL]);
  assert.deepEqual(doubt.shown, []);
  assert.equal(doubt.mark, 4, 'a fixed check removed it, but nobody cleared the words');
  assert.equal((await talk(HARDER, 4, [], { second: [WONDER] })).mark, 4, 'unexplained_change');
  // One false part does not clear the real mistake beside it.
  const both = fix('Had I listened to my doubts, I would never open the shop.', 'If I had listened to my doubts, I would never have opened the shop.', 'Use the third conditional.');
  assert.equal((await talk(HARDER, 4, [both])).mark, 4);
});

test('two mistakes in nine sentences: 3 goes to 4, and never to 5', async () => {
  for (const verdict of [YES, UNSURE]) assert.equal((await talk(HARDER, 3, [WONDER, OPENED], { verdict })).mark, 4);
  assert.equal((await talk(STRONG, 3)).mark, 4, 'one mark at most');
});

test('the middle answer stays 3, and a weak answer stays 2', async () => {
  const nine = [['I find a job', 'I found a job'], ['I was knowing everybody', 'I knew everybody'], ["I didn't had friends", "I didn't have friends"], ['she live here since five years', 'she has lived here for five years'],
    ['she present me to her friends', 'she introduced me to her friends'], ['peoples from many countries', 'people from many countries'], ['it help me', 'it helps me'], ['a good friends', 'good friends']].map(([before, after]) => fix(before, after));
  for (const verdict of [YES, UNSURE]) assert.equal((await talk(textOf('speaking-middle'), 3, nine, { verdict })).mark, 3);
  assert.equal((await talk(textOf('speaking-weak'), 2)).mark, 2);
  for (const score of [0, 1, 2, 5]) assert.equal((await talk(STRONG, score)).mark, score);
});

test('a short talk and a failed check change nothing', async () => {
  const short = STRONG.split(/(?<=\.)\s/).slice(0, 4).join(' ');
  assert.ok(short.split(/\s+/).length < 80);
  for (const score of [3, 4]) {
    assert.equal((await talk(short, score)).mark, score);
    const failed = await talk(STRONG, score, [], { second: 'down' });
    assert.deepEqual([failed.mark, failed.finished, failed.writes.length], [score, false, 0]);
    const last = await talk(HARDER, score, [OPENED], { verdict: 'down' });
    assert.deepEqual([last.mark, last.finished, last.writes.length], [score, false, 0], 'the last AI check gave no answer');
  }
  // "um" is not a word.
  const filled = `${short} ${'Um, er. '.repeat(20)}`;
  assert.equal(consistentGrammarVocabularyScore(4, { transcript: filled, everyCheckFinished: true }), 4);
});

test('a word that was heard wrong, and "everyday", are not mistakes', async () => {
  const text = `${STRONG} I walk to work everyday.`;
  assert.equal((await talk(text, 4, [fix('work everyday', 'work every day', 'Write it as two words.', 'word_choice')])).mark, 5);
  const heard = STRONG.replace('My partner cooked', 'My pigeon cooked');
  const guess = fix('My pigeon cooked', 'My partner cooked', 'Use partner.', 'word_choice');
  assert.equal((await talk(heard, 4, [guess], { misheardWords: ['pigeon'] })).mark, 5);
  assert.equal((await talk(heard, 4, [guess])).mark, 4, 'without that news it is a doubt');
});

test('the saved copy has the final mark, and a second look gives the same mark', async () => {
  for (const [text, score, corrections, verdict, final] of [[STRONG, 4, [HOSPITAL], YES, 5], [HARDER, 3, [WONDER, OPENED], YES, 4], [HARDER, 4, [OPENED], UNSURE, 4], [HARDER, 4, [OPENED, WONDER], YES, 4]]) {
    const first = await talk(text, score, corrections, { verdict });
    assert.equal(first.mark, final);
    assert.equal(first.writes[0].areas.grammar_and_vocabulary.score, final);
    // Even when the last AI check changes its mind.
    for (const later of [YES, RIGHT, UNSURE]) {
      const again = await talk(text, score, corrections, { verdict: later, saved: first.writes[0] });
      assert.equal(again.mark, final);
      assert.equal(again.writes.length, 0);
    }
    const again = await talk(text, score, corrections, { verdict, saved: first.writes[0] });
    assert.deepEqual(again.shown.map((item) => item.original), first.shown.map((item) => item.original));
  }
});

test('which removed corrections leave a doubt', () => {
  const doubts = (items, kept = [], options) => doubtedSpeakingCorrections(items, kept, STRONG, options).map((item) => item.original);
  assert.deepEqual(doubts([HOSPITAL, fix('I felt bored', 'I felt bored.'), fix('not in the talk', 'nowhere')]), []);
  assert.ok(doubts([DOUBTFUL]).length > 0);
  assert.deepEqual(doubts([{ original: 'kept me going' }]), ['kept me going'], 'a correction with no answer');
  assert.deepEqual(doubts([fix('I felt bored', 'I was bored', 'Use was.')], [{ original: 'I felt bored' }]), [], 'another check reads this one');
  assert.deepEqual(doubts(null), []);
});
