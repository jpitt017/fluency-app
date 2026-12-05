import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PAST_PARTICIPLES,
  acceptedParticipleForms,
  participleFor,
  validatePastParticiples,
} from '../../lib/curriculum/past-participles.mjs';
import {
  buildParticipleItem,
  deriveWeekParticipleBases,
  labsParticipleItems,
  markParticipleAnswer,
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

// ------------------------------------------------------------------- items

test('gap fill blanks the participle in the verb\'s own example and cues the base', () => {
  const item = buildParticipleItem(entry('eat'), 'gap', 0);
  assert.equal(item.prompt, 'Have you ___ (eat) yet?');
  assert.equal(item.options, undefined);
  assert.doesNotMatch(item.prompt, /\beaten\b/);
});

test('choose offers the verb\'s distinct forms, rotated deterministically', () => {
  const first = buildParticipleItem(entry('go'), 'choose', 0);
  const again = buildParticipleItem(entry('go'), 'choose', 0);
  assert.deepEqual(first, again);
  assert.deepEqual([...first.options].sort(), ['go', 'gone', 'went']);
  assert.equal(first.prompt, "He's ___ to the shops. He'll be back soon.");
  const rotated = buildParticipleItem(entry('go'), 'choose', 1);
  assert.notDeepEqual(rotated.options, first.options);
  assert.deepEqual([...rotated.options].sort(), ['go', 'gone', 'went']);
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
    assert.equal(result.hint, 'Hint: this verb is in the A–B–C group. The participle often ends in -n.');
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

test('secure means finished in Review, counted once per verb, labelled out of 80', () => {
  const cards = [
    { normalized_key: 'participle:eat', finished_at: '2026-01-08T00:00:00Z', mastered: true },
    { normalized_key: 'participle:go', finished_at: null, mastered: true },
    { normalized_key: 'participle:go', finished_at: '2026-01-09T00:00:00Z', mastered: true },
    { normalized_key: 'participle:know', finished_at: null, mastered: false },
    { normalized_key: 'some other prompt', finished_at: '2026-01-09T00:00:00Z', mastered: true },
    { normalized_key: 'participle:notaverb', finished_at: '2026-01-09T00:00:00Z', mastered: true },
  ];
  assert.deepEqual([...secureParticipleVerbs(cards)].sort(), ['eat', 'go']);
  assert.equal(participleSecurityLabel(cards), 'Verb forms: 2 of 80 secure');
  assert.equal(participleSecurityLabel([]), 'Verb forms: 0 of 80 secure');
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
