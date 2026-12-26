import { weekAccessFor } from '../helpers/week-access.mjs';
import { AI_RIGHT, fakeOpenAnswerCheck } from '../helpers/fake-rewrite-check.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PAST_PARTICIPLES,
  acceptedParticipleForms,
  isRecognisedPassiveParticiple,
  participleFor,
  validatePastParticiples,
} from '../../lib/curriculum/past-participles.mjs';
import {
  assignParticipleTypes,
  buildParticipleItem,
  deriveWeekParticipleBases,
  labsParticipleItems,
  markParticipleAnswer,
  participleAttemptsFromRows,
  participleCardBase,
  participleCheckItems,
  participleExampleShapes,
  participleFeedbackReason,
  participleMistakeEntry,
  participleSecurityLabel,
  secureParticipleVerbs,
} from '../../lib/curriculum/participle-practice.mjs';
import { ensureParticipleReviewCard, participleReviewCard } from '../../lib/curriculum/participle-review-card.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const entry = (base) => participleFor(base);

// ---------------------------------------------------------------- verb data

test('the shared list is exactly the teacher list: 80 verbs, valid, no duplicates', () => {
  assert.equal(PAST_PARTICIPLES.length, 80);
  assert.deepEqual(validatePastParticiples(), { ok: true, errors: [] });
  const counts = {};
  for (const verb of PAST_PARTICIPLES) counts[verb.group] = (counts[verb.group] ?? 0) + 1;
  assert.deepEqual(counts, { AAA: 10, ABA: 3, iau: 5, ABB: 32, ABC: 30 });
});

test('validation catches a missing field, a bad group, bad IPA and a duplicate verb', () => {
  const bad = [
    { base: 'go', past: 'went', participle: 'gone', ipa: '/ɡɒn/', group: 'XYZ', example: '' },
    { base: 'go', past: 'went', participle: 'gone', ipa: 'gone', group: 'ABC', example: 'He has gone.' },
    { past: 'ate', participle: 'eaten', ipa: '/ˈiːtn/', group: 'ABC', example: 'Have you eaten yet?' },
  ];
  const result = validatePastParticiples(bad);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /unknown group/);
  assert.match(result.errors.join(' '), /missing example/);
  assert.match(result.errors.join(' '), /missing base/);
  assert.match(result.errors.join(' '), /duplicate base verb/);
  assert.match(result.errors.join(' '), /IPA must start and end/);
});

test('British forms from the teacher list are exact, including the special verbs', () => {
  assert.deepEqual(acceptedParticipleForms(entry('get')), ['got']);
  assert.deepEqual(acceptedParticipleForms(entry('learn')), ['learnt', 'learned']);
  assert.equal(entry('learn').past, 'learnt / learned');
  assert.equal(entry('learn').ipa, '/lɜːnt/ /lɜːnd/');
  assert.equal(entry('be').past, 'was / were');
  assert.equal(entry('read').ipa, '/red/');
  assert.equal(entry('eat').example, 'Have you eaten yet?');
  assert.equal(entry('get').example, "Have you got any brothers or sisters? / She's got a new job.");
  // "showed" is accepted as a participle in the teacher note; "shown" is taught.
  assert.deepEqual(acceptedParticipleForms(entry('show')), ['shown', 'showed']);
});

test('passive-participle recognition accepts regular alternatives but rejects incorrect regularisations', () => {
  for (const correct of ['built', 'learned', 'showed', 'walked']) assert.equal(isRecognisedPassiveParticiple(correct), true, correct);
  for (const incorrect of ['builded', 'buyed', 'eated', 'goed']) assert.equal(isRecognisedPassiveParticiple(incorrect), false, incorrect);
});

// ------------------------------------------------------------------- items

test('gap fill blanks the participle in the verb\'s own example and cues the base', () => {
  const item = buildParticipleItem(entry('eat'), 'gap', 0);
  assert.equal(item.prompt, 'Have you ___ (eat) yet?');
  assert.equal(item.options, undefined);
  assert.doesNotMatch(item.prompt, /\beaten\b/);
});

test('choose offers the verb\'s distinct forms, with the right one at the given place', () => {
  const first = buildParticipleItem(entry('go'), 'choose', 0);
  const again = buildParticipleItem(entry('go'), 'choose', 0);
  assert.deepEqual(first, again);
  assert.deepEqual([...first.options].sort(), ['go', 'gone', 'went']);
  assert.equal(first.prompt, "He's ___ to the shops. He'll be back soon.");
  const rotated = buildParticipleItem(entry('go'), 'choose', 1);
  assert.notDeepEqual(rotated.options, first.options);
  assert.deepEqual([...rotated.options].sort(), ['go', 'gone', 'went']);
  for (const place of [0, 1, 2]) {
    assert.equal(buildParticipleItem(entry('go'), 'choose', 0, place).options.indexOf('gone'), place);
  }
});

test('fix it plants the wrong form in the example sentence', () => {
  assert.equal(buildParticipleItem(entry('write'), 'fix', 0).prompt, "I've wrote three emails this morning.");
  assert.equal(buildParticipleItem(entry('buy'), 'fix', 0).prompt, "We've buy tickets for the concert.");
  assert.equal(buildParticipleItem(entry('get'), 'fix', 0).prompt, 'Have you gotten any brothers or sisters? / She\'s gotten a new job.');
});

test('an A–A–A verb cannot be a choose item (one distinct form), so it becomes a gap', () => {
  const item = buildParticipleItem(entry('cut'), 'choose', 0);
  assert.equal(item.type, 'gap');
  assert.equal(item.prompt, "I've ___ (cut) my finger on this paper.");
});

test('no answer is in a gap or fix prompt before the check, for every verb whose participle differs from its base', () => {
  for (const verb of PAST_PARTICIPLES) {
    const accepted = acceptedParticipleForms(verb);
    if (accepted.every((form) => form === verb.base)) continue; // the cue itself is the base form
    for (const type of ['gap', 'fix']) {
      const item = buildParticipleItem(verb, type, 0);
      for (const form of accepted) {
        assert.doesNotMatch(item.prompt, new RegExp(`\\b${form}\\b`), `${verb.base} ${type}: ${item.prompt}`);
      }
    }
  }
});

test('the grammar check is five items, this week\'s verbs first, types cycling', () => {
  const items = participleCheckItems(1, ['know', 'go']);
  assert.equal(items.length, 5);
  assert.deepEqual(items.slice(0, 2).map((item) => item.base), ['know', 'go']);
  // The cycle is gap → choose → fix; a choose slot for a one-form verb
  // (A–A–A) falls back to gap, so only the first three types are pinned here.
  assert.deepEqual(items.slice(0, 3).map((item) => item.type), ['gap', 'choose', 'fix']);
  assert.ok(items.every((item) => ['gap', 'choose', 'fix'].includes(item.type)));
  // Deterministic: the same week rebuilds the same check.
  assert.deepEqual(participleCheckItems(1, ['know', 'go']), items);
  assert.notDeepEqual(
    participleCheckItems(2, []).map((item) => item.id),
    participleCheckItems(3, []).map((item) => item.id),
  );
});

test('labs rounds are by group, at most ten, and rotate with the offset', () => {
  const abb = labsParticipleItems('ABB', 0);
  assert.equal(abb.length, 10);
  assert.ok(abb.every((item) => entry(item.base).group === 'ABB'));
  const next = labsParticipleItems('ABB', 10);
  assert.notEqual(next[0].base, abb[0].base, 'the round rotates');
  assert.notDeepEqual(next.map((i) => i.id), abb.map((i) => i.id));
  assert.equal(labsParticipleItems('ABA', 0).length, 3);
  assert.equal(labsParticipleItems('ALL', 0).length, 10);
  assert.deepEqual(labsParticipleItems('NOPE', 0), []);
});

// ------------------------------------------- what the next session asks for

const weekBases = (number) => deriveWeekParticipleBases(details.weeks.find((week) => week.number === number).grammar.practice.items);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-01-12T10:00:00Z');

test('every authored week gets five different verbs and sentences and all three card types', () => {
  for (const week of details.weeks) {
    const bases = weekBases(week.number);
    const items = participleCheckItems(week.number, bases);
    const where = `week ${week.number}`;
    assert.equal(items.length, 5, `${where}: five items`);
    assert.equal(new Set(items.map((item) => item.base)).size, 5, `${where}: five different verbs`);
    assert.equal(new Set(items.map((item) => item.prompt)).size, 5, `${where}: no repeated sentence`);
    assert.deepEqual(
      [...new Set(items.map((item) => item.type))].sort(),
      ['choose', 'fix', 'gap'],
      `${where}: gap fill, choose and fix it`,
    );
    // This week's own verbs come first, in the order the week teaches them.
    const ownFirst = bases.slice(0, Math.min(5, bases.length));
    assert.deepEqual(items.slice(0, ownFirst.length).map((item) => item.base), ownFirst, `${where}: own verbs first`);
  }
});

test('a week outside Weeks 1–4 builds the same way from its own grammar items', () => {
  const items = [
    { prompt: 'I ___ (drink) three coffees today.', key: 'have drunk' },
    { formBox: { verb: 'swim', continuous: false }, prompt: 'I ___ in the sea.', key: 'had swum' },
  ];
  const bases = deriveWeekParticipleBases(items);
  assert.deepEqual(bases, ['drink', 'swim']);
  const check = participleCheckItems(9, bases);
  assert.deepEqual(check.slice(0, 2).map((item) => item.base), ['drink', 'swim']);
  assert.equal(check.length, 5);
  assert.equal(new Set(check.map((item) => item.base)).size, 5);
  assert.equal(new Set(check.map((item) => item.prompt)).size, 5);
  // The i–a–u week tops up from i–a–u verbs only.
  for (const item of check.slice(2)) assert.equal(entry(item.base).group, 'iau');
});

test('the fillers after this week\'s verbs come from this week\'s groups', () => {
  for (const week of details.weeks) {
    const bases = weekBases(week.number);
    const own = new Set(bases);
    const groups = new Set(bases.map((base) => entry(base).group));
    const items = participleCheckItems(week.number, bases);
    const fillers = items.filter((item) => !own.has(item.base));
    for (const filler of fillers) {
      assert.ok(groups.has(entry(filler.base).group), `week ${week.number}: ${filler.base} is outside ${[...groups].join('/')}`);
    }
    const sameGroupLeft = PAST_PARTICIPLES.filter((verb) => !own.has(verb.base) && groups.has(verb.group)).length;
    assert.ok(fillers.length <= sameGroupLeft, `week ${week.number}: asked for more fillers than its groups hold`);
  }
});

test('no two verbs share an example sentence', () => {
  const examples = PAST_PARTICIPLES.map((verb) => verb.example);
  assert.equal(new Set(examples).size, examples.length);
});

test('an A–A–A verb never takes the choose slot, and the mix survives', () => {
  const aaa = ['cut', 'put', 'let', 'hit', 'set'].map(entry);
  assert.deepEqual(assignParticipleTypes(aaa), ['gap', 'gap', 'fix', 'gap', 'gap']);
  // One A–A–A verb in the choose slot moves the choose to a later gap slot.
  const mixed = ['cut', 'go', 'eat', 'make', 'know'].map(entry);
  const types = assignParticipleTypes(mixed);
  assert.equal(types[0], 'gap');
  assert.equal(types[2], 'fix');
  assert.ok(types.includes('choose'), 'a choose item is kept for a verb that has two forms');
});

test('a second session never repeats a verb answered correctly in the last one', () => {
  const bases = weekBases(4);
  const first = participleCheckItems(4, bases);
  const answers = first.map((item) => ({ base: item.base, correct: true, at: new Date(NOW - DAY).toISOString() }));
  const second = participleCheckItems(4, bases, answers, { now: NOW });
  assert.equal(second.length, 5);
  assert.equal(new Set(second.map((item) => item.base)).size, 5);
  for (const item of first) {
    assert.ok(!second.some((next) => next.base === item.base), `${item.base} came back after a right answer`);
  }
});

test('a refresh in the middle of the session rebuilds exactly the same five items', () => {
  const bases = weekBases(3);
  const items = participleCheckItems(3, bases);
  const at = new Date(NOW).toISOString();
  const answered = items.map((item, index) => ({ base: item.base, correct: index < 2, at }));
  const refreshed = participleCheckItems(3, bases, answered, { now: NOW + 4 * 60 * 1000 });
  assert.deepEqual(refreshed, items);
});

test('the next session leads with mistakes, then untouched verbs, and only then old right answers', () => {
  const bases = weekBases(4); // speak, build, catch, steal, hold, take, make, grow
  const answers = [
    { base: bases[0], correct: true, at: new Date(NOW - 2 * DAY).toISOString() }, // old right answer
    { base: bases[6], correct: true, at: new Date(NOW - 2 * DAY).toISOString() }, // old right answer
    { base: bases[4], correct: false, at: new Date(NOW - DAY).toISOString() }, // last-session mistake
    { base: bases[5], correct: false, at: new Date(NOW - DAY).toISOString() }, // last-session mistake
  ];
  const items = participleCheckItems(4, bases, answers, { now: NOW });
  assert.deepEqual(items.slice(0, 2).map((item) => item.base), [bases[4], bases[5]], 'mistakes first');
  assert.deepEqual(items.slice(2, 5).map((item) => item.base), [bases[1], bases[2], bases[3]], 'then untouched verbs');
  assert.ok(!items.some((item) => item.base === bases[0] || item.base === bases[6]), 'old right answers wait');
});

test('a learner who has got every verb right still gets five different items', () => {
  const bases = weekBases(2);
  const answers = PAST_PARTICIPLES.map((verb) => ({
    base: verb.base,
    correct: true,
    at: new Date(NOW - DAY).toISOString(),
  }));
  const items = participleCheckItems(2, bases, answers, { now: NOW });
  assert.equal(items.length, 5);
  assert.equal(new Set(items.map((item) => item.base)).size, 5);
  assert.equal(new Set(items.map((item) => item.prompt)).size, 5);
});

test('stored participle rows become history; other grammar attempts are ignored', () => {
  const rows = [
    { item_id: 'pp-eat-g', correct: false, created_at: '2026-01-09T09:00:00Z' },
    { item_id: 'pp-eat-g', correct: true, created_at: '2026-01-09T09:01:00Z' },
    { item_id: 'W4-C1', correct: false, created_at: '2026-01-09T09:02:00Z' },
    { item_id: 'pp-notaverb-g', correct: true, created_at: '2026-01-09T09:03:00Z' },
  ];
  assert.deepEqual(participleAttemptsFromRows(rows), [
    { base: 'eat', correct: false, at: '2026-01-09T09:00:00Z' },
    { base: 'eat', correct: true, at: '2026-01-09T09:01:00Z' },
  ]);
  assert.deepEqual(participleAttemptsFromRows(null), []);
});

test('labs rounds prefer unpractised verbs once there is history', () => {
  const first = labsParticipleItems('ABB', 0);
  const answers = first.slice(0, 5).map((item) => ({
    base: item.base,
    correct: true,
    at: new Date(NOW - DAY).toISOString(),
  }));
  const second = labsParticipleItems('ABB', 0, answers, { now: NOW });
  for (const item of first.slice(0, 5)) {
    assert.ok(!second.some((next) => next.base === item.base), `${item.base} repeated after a right answer`);
  }
});

test('Verb forms is no longer a grammar step; the full drill and its counter stay in Practice (task 49 · 7.28)', () => {
  const at = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  assert.doesNotMatch(at('components/b1b2/GrammarPractice.tsx'), /Verb forms|participle/i);
  assert.doesNotMatch(at('lib/curriculum/learner-grammar.ts'), /title: 'Verb forms'/);
  assert.match(at('components/b1b2/ParticipleLabs.tsx'), /api\/participle\/session/);
  assert.match(at('lib/b1b2/data.ts'), /participle/i, 'the counter still reads the saved review cards');
});

test('history is read from the learner\'s own existing attempt rows, never another learner\'s', () => {
  const source = readFileSync(new URL('../../lib/curriculum/participle-history.ts', import.meta.url), 'utf8');
  assert.match(source, /createServerSupabase/);
  assert.match(source, /from\('week_grammar_attempts'\)/);
  assert.match(source, /like\('item_id', 'pp-%'\)/);
  assert.match(source, /limit\(HISTORY_ROW_LIMIT\)/, 'the read is bounded');
  assert.doesNotMatch(source, /createAdminSupabase/, 'RLS decides whose attempts these are');
});

test('the labs session route ranks its round with the learner\'s attempts', () => {
  const route = readFileSync(new URL('../../src/app/api/participle/session/route.ts', import.meta.url), 'utf8');
  assert.match(route, /loadParticipleHistory/);
  assert.match(route, /labsParticipleItems\(group, offset, history\)/);
});

test('week verbs are derived from the week\'s own grammar items, for every authored week', () => {
  for (const week of details.weeks) {
    const bases = deriveWeekParticipleBases(week.grammar.practice.items);
    assert.ok(bases.length >= 2, `week ${week.number} should contribute verbs, got ${bases.join(',')}`);
    for (const base of bases) assert.ok(entry(base), `${base} must be a list verb`);
  }
  const week1 = deriveWeekParticipleBases(details.weeks[0].grammar.practice.items);
  assert.ok(week1.includes('know') && week1.includes('go') && week1.includes('make'));
});

test('derivation reads form boxes and bracket cues, and ignores the auxiliary "had"', () => {
  const bases = deriveWeekParticipleBases([
    { formBox: { verb: 'leave', continuous: false }, prompt: 'The train ___.', key: 'had left' },
    { prompt: 'Most people ___ (go) home.', key: 'had gone' },
    { formBox: { verb: 'learn', continuous: true }, prompt: 'Still ___ (learn).', key: 'has been learning' },
  ]);
  assert.deepEqual(bases, ['leave', 'go', 'learn']);
});

// ----------------------------------------------------------------- marking

test('choose is final on the first check, right or wrong', () => {
  const wrong = markParticipleAnswer(entry('go'), 'choose', 'went', 1);
  assert.equal(wrong.correct, false);
  assert.equal(wrong.final, true);
  assert.equal(wrong.retry, false);
  assert.equal(wrong.maxTries, 1);
  assert.equal(wrong.correctAnswer, 'gone');
  assert.ok(wrong.formBox);
  const right = markParticipleAnswer(entry('go'), 'choose', 'gone', 1);
  assert.equal(right.correct, true);
  assert.equal(right.final, true);
});

test('a wrong first typed try returns only the group hint — no answer, no forms', () => {
  for (const type of ['gap', 'fix']) {
    const result = markParticipleAnswer(entry('eat'), type, type === 'fix' ? 'Have you ate yet?' : 'ate', 1);
    assert.equal(result.retry, true, type);
    assert.equal(result.final, false, type);
    assert.equal(result.correctAnswer, null, type);
    assert.equal(result.correctSentence, null, type);
    assert.equal(result.formBox, null, type);
    assert.equal(result.reason, null, type);
    assert.equal(result.hint, 'Hint: this verb changes like go – went – gone. The participle often ends in -n.');
  }
});

test('the second wrong typed try is final and reveals the answer with the template feedback', () => {
  const result = markParticipleAnswer(entry('eat'), 'gap', 'ate', 2);
  assert.equal(result.final, true);
  assert.equal(result.reason, 'Nearly. Ate is the past simple. After have, use the participle: eaten. eat → ate → eaten.');
  assert.equal(result.correctSentence, 'Have you eaten yet?');
  assert.equal(result.formBox.forms, 'eat → ate → eaten');
  assert.match(result.formBox.like, /^be →/);
  assert.equal(result.formBox.sayIt.ipa, '/aɪv ˈiːtn/');
});

test('feedback templates match the teacher file for base, past, regularised and gotten', () => {
  assert.equal(
    participleFeedbackReason(entry('know'), 'know'),
    'Nearly. After had/have, use the past participle: known. know → knew → known.',
  );
  assert.equal(
    participleFeedbackReason(entry('write'), 'have wrote'),
    'Nearly. Wrote is the past simple. After have, use the participle: written. write → wrote → written.',
  );
  assert.equal(
    participleFeedbackReason(entry('know'), 'knowed'),
    'Nearly. Know is irregular: know → knew → known. Like: grow → grew → grown.',
  );
  assert.equal(
    participleFeedbackReason(entry('get'), 'gotten'),
    'Nearly. In British English we say got. get → got → got.',
  );
});

test('learnt and learned are both accepted; gotten is not; contractions count in fix it', () => {
  assert.equal(markParticipleAnswer(entry('learn'), 'gap', 'learnt', 1).correct, true);
  assert.equal(markParticipleAnswer(entry('learn'), 'gap', 'learned', 1).correct, true);
  assert.equal(markParticipleAnswer(entry('learn'), 'fix', "I've learned a lot of new words this week.", 1).correct, true);
  assert.equal(markParticipleAnswer(entry('get'), 'gap', 'gotten', 2).correct, false);
  assert.equal(markParticipleAnswer(entry('eat'), 'fix', 'Have you eaten yet?', 1).correct, true);
  assert.equal(markParticipleAnswer(entry('eat'), 'fix', 'have eaten', 1).correct, true);
  assert.equal(markParticipleAnswer(entry('eat'), 'fix', 'eaten', 1).correct, true);
  assert.equal(markParticipleAnswer(entry('show'), 'gap', 'showed', 1).correct, true);
});

test('a correct second try is final and marked with help; read gets its Say it note', () => {
  const helped = markParticipleAnswer(entry('eat'), 'gap', 'eaten', 2);
  assert.equal(helped.correct, true);
  assert.equal(helped.withHelp, true);
  const read = markParticipleAnswer(entry('read'), 'gap', 'red', 1);
  assert.equal(read.correct, false);
  const readRight = markParticipleAnswer(entry('read'), 'gap', 'read', 1);
  assert.equal(readRight.correct, true);
  assert.match(readRight.sayItNote, /present \/riːd\/, past and participle \/red\//);
});

// ------------------------------------------------------- mistake -> Review

function fakeCardClient() {
  const rows = [];
  const matches = (row, filters) => Object.entries(filters).every(([key, value]) => row[key] === value);
  return {
    rows,
    from(table) {
      assert.equal(table, 'error_review_cards');
      const filters = {};
      const builder = {
        select() { return this; },
        eq(key, value) { filters[key] = value; return this; },
        async maybeSingle() {
          return { data: rows.find((row) => matches(row, filters)) ?? null, error: null };
        },
        update(patch) {
          const updater = {
            eq(key, value) { filters[key] = value; return updater; },
            then(resolve, reject) {
              for (const row of rows) if (matches(row, filters)) Object.assign(row, patch);
              return Promise.resolve({ error: null }).then(resolve, reject);
            },
          };
          return updater;
        },
        async insert(row) {
          const duplicate = rows.some((existing) => existing.user_id === row.user_id
            && existing.category === row.category && existing.normalized_key === row.normalized_key);
          if (duplicate) return { error: { code: '23505', message: 'duplicate' } };
          rows.push({ id: `card-${rows.length}`, occurrence_count: 1, ...row });
          return { error: null };
        },
      };
      return builder;
    },
  };
}

test('a participle mistake creates one cloze card for that verb, in the verb\'s own example', async () => {
  const client = fakeCardClient();
  const outcome = await ensureParticipleReviewCard(client, 'learner', entry('eat'), { answer: 'ate' });
  assert.deepEqual(outcome, { created: true, existing: false, skipped: false });
  assert.equal(client.rows.length, 1);
  const [card] = client.rows;
  assert.equal(card.normalized_key, 'participle:eat');
  assert.equal(card.category, 'tense');
  assert.equal(card.card_format, 'cloze');
  assert.equal(card.prompt_sentence, 'Have you ___ (eat) yet?');
  assert.equal(card.corrected_sentence, 'Have you eaten yet?');
  assert.match(card.explanation, /Ate is the past simple/);
  assert.equal(participleCardBase(card), 'eat');
});

test('the same verb again raises occurrence_count instead of a second card, even at the cap', async () => {
  const client = fakeCardClient();
  await ensureParticipleReviewCard(client, 'learner', entry('eat'), {});
  const again = await ensureParticipleReviewCard(client, 'learner', entry('eat'), { newCardsInSession: 3 });
  assert.deepEqual(again, { created: false, existing: true, skipped: false });
  assert.equal(client.rows.length, 1);
  assert.equal(client.rows[0].occurrence_count, 2);
});

test('at most three new participle cards per session', async () => {
  const client = fakeCardClient();
  for (const base of ['eat', 'go', 'know']) {
    const outcome = await ensureParticipleReviewCard(client, 'learner', entry(base), { newCardsInSession: client.rows.length });
    assert.equal(outcome.created, true, base);
  }
  const fourth = await ensureParticipleReviewCard(client, 'learner', entry('write'), { newCardsInSession: 3 });
  assert.deepEqual(fourth, { created: false, existing: false, skipped: true });
  assert.equal(client.rows.length, 3);
});

test('the card a mistake builds directly is the gap shape with template feedback', () => {
  const card = participleReviewCard('learner', entry('know'), 'knowed');
  assert.equal(card.prompt_sentence, "I'd ___ (know) her for years before we worked together.");
  assert.match(card.explanation, /Know is irregular: know → knew → known\. Like: grow → grew → grown\./);
});

test('participleMistakeEntry spots slips in weekly answers and leaves other mistakes alone', () => {
  assert.equal(participleMistakeEntry('have know', 'I have known Maria since we were at school.')?.base, 'know');
  assert.equal(participleMistakeEntry('had went', 'Most people had gone home.')?.base, 'go');
  assert.equal(participleMistakeEntry('had knowed', 'I had known her for years.')?.base, 'know');
  // Right participle, wrong something else: not a participle slip.
  assert.equal(participleMistakeEntry('I have known Maria yesterday.', 'I have known Maria since we were at school.'), null);
  // A regular verb is not in the shared list.
  assert.equal(participleMistakeEntry('have moved', 'I have moved to Bristol.'), null);
});

// ------------------------------------------------------------------- secure

test('known well means a week or more until the next review, counted once per verb, labelled out of 80', () => {
  const cards = [
    { normalized_key: 'participle:eat', finished_at: '2026-01-08T00:00:00Z', mastered: true },
    { normalized_key: 'participle:go', finished_at: null, mastered: true },
    { normalized_key: 'participle:go', finished_at: '2026-01-09T00:00:00Z', mastered: true },
    { normalized_key: 'participle:know', finished_at: null, mastered: false, interval_days: 6 },
    { normalized_key: 'participle:see', finished_at: null, mastered: false, interval_days: 7 },
    { normalized_key: 'some other prompt', finished_at: '2026-01-09T00:00:00Z', mastered: true },
    { normalized_key: 'participle:notaverb', finished_at: '2026-01-09T00:00:00Z', mastered: true },
  ];
  assert.deepEqual([...secureParticipleVerbs(cards)].sort(), ['eat', 'go', 'see']);
  assert.equal(participleSecurityLabel(cards), 'Verb forms you know well: 3 of 80');
  assert.equal(participleSecurityLabel([]), 'Verb forms you know well: 0 of 80');
});

test('every verb\'s example round-trips through its three shapes', () => {
  for (const verb of PAST_PARTICIPLES) {
    const shapes = participleExampleShapes(verb);
    assert.equal(shapes.corrected, verb.example);
    assert.match(shapes.gap, /___/);
    assert.match(shapes.choose, /___/);
    assert.ok(shapes.fix.length > 0);
  }
});

// ---- "Fix the sentence": more than one correct answer ----

async function participleRoute({ signedIn = true, ...ai } = {}) {
  const check = fakeOpenAnswerCheck(ai);
  const inserted = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'learner' } : null } }) },
    from: (table) => ({ insert: async (row) => { inserted.push([table, row]); return { error: null }; } }),
  };
  const { POST } = await loadAppModule('src/app/api/participle/mark/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => db },
    '@/utils/supabase/admin': { createAdminSupabase: () => db },
    '@/lib/curriculum/participle-review-card.mjs': { ensureParticipleReviewCard: async () => { inserted.push(['card']); return { created: true, existing: false }; } },
    './open-answer-check': check.module,
    '@/lib/curriculum/week-access': weekAccessFor(1),
  });
  const post = async (answer, extra = {}) => (await POST({ json: async () => ({ base: 'cut', type: 'fix', week: 1, answer, ...extra }) }));
  return { post, inserted, ai: check.calls };
}

test('a participle Fix accepts other correct wording, and the AI knows what the item practises', async () => {
  const { post, inserted, ai } = await participleRoute({ verdict: AI_RIGHT });
  const { body } = await post("I've just cut my finger on this paper.");
  assert.deepEqual([body.correct, body.final, body.correctSentence], [true, true, null]);
  assert.equal(inserted[0][1].correct, true);
  assert.equal(ai.asked[0].exercise.practises, 'the past participle of "cut": cut');
});

test('good English without the participle is never wrong and uses no try', async () => {
  const { post, inserted } = await participleRoute({ verdict: AI_RIGHT });
  const { body } = await post('There is a small wound on my finger from this paper.');
  assert.equal(body.notice.message, 'This is correct English, but use the past participle here.');
  assert.deepEqual([body.notice.done, body.notice.correctSentence, 'correct' in body], [false, null, false]);
  assert.equal((await post('There is a small wound on my finger from this paper.', { again: true })).body.notice.done, true);
  assert.equal(inserted.length, 0);
});

test('a participle Fix nobody can check is unchecked: signed out, AI down or daily limit', async () => {
  for (const options of [{ signedIn: false }, { verdict: () => { throw new Error('down'); } }, { limit: 'day' }, { hasKey: false }]) {
    const { post, inserted, ai } = await participleRoute(options);
    const { status, body } = await post("I've just cut my finger on this paper.", { attempt: 2 });
    assert.equal(status, 200);
    assert.deepEqual([body.notice.message, body.notice.done, body.notice.correctSentence],
      ["We couldn't check your answer.", true, "I've cut my finger on this paper."]);
    assert.equal(inserted.length, 0, 'no mark, no Review card');
    if (options.signedIn === false) assert.equal(ai.charged, 0);
  }
});

test('every participle Fix sentence copied back is still wrong, with no AI', async () => {
  const { post, ai } = await participleRoute({ verdict: AI_RIGHT });
  for (const entry of PAST_PARTICIPLES) {
    const { body } = await post(participleExampleShapes(entry).fix, { base: entry.base });
    assert.equal(body.correct, false, entry.base);
  }
  assert.equal(ai.charged, 0);
});
