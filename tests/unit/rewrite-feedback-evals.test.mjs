import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answersEquivalent } from '../../lib/b1b2/contractions.mjs';
import { missingOrExtraWord } from '../../lib/curriculum/answer-feedback.mjs';
import { correctionMatchesKey, correctSentenceFor, matchesRewriteAnswer, rewriteContentOmission } from '../../lib/curriculum/rewrite-feedback.mjs';
import { requiredFormFor } from '../../lib/curriculum/rewrite-requirements.mjs';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));
const items = new Map();
for (const week of details.weeks) {
  for (const item of week.grammar.practice.items) {
    if (item.step === 'Rewrite') items.set(item.id, item);
  }
}

/**
 * One row per Weeks 1–4 Rewrite item. `reordered` moves a time/place phrase
 * where the sentence has one; `contracted` is the natural full/contracted
 * counterpart; `missing` removes one word for the "Nearly" path; `wrong` uses a
 * different form for the wrong path.
 */
const cases = {
  'W1-R1': {
    reordered: "Since 2020, I've been learning English.",
    contracted: 'I have been learning English since 2020.',
    missing: "I've been learning English since 2020.",
    missingWord: 'been',
    wrong: 'I learned English since 2020.',
  },
  'W1-R2': {
    reordered: 'The film had already started when we arrived.',
    missing: 'When we arrived, the film had already started.',
    missingWord: 'already',
    wrong: 'When we arrived, the film started.',
  },
  'W1-R3': {
    reordered: 'I saw an accident while I was walking home.',
    missing: 'While I was walking home, I saw an accident.',
    missingWord: 'was',
    wrong: 'While I walked home, I saw an accident.',
  },
  'W2-R1': {
    contracted: 'I am going to find a new flat.',
    missing: "I'm going to find a new flat.",
    missingWord: 'going',
    wrong: 'I found a new flat.',
  },
  'W2-R2': {
    reordered: "As soon as I finish work, I'll phone you.",
    contracted: 'I will phone you as soon as I finish work.',
    missing: "I'll phone you as soon as I finish work.",
    missingWord: 'finish',
    wrong: 'I phone you after I finished work.',
  },
  'W2-R3': {
    reordered: "I'm meeting Ana at 3 p.m. on Thursday.",
    contracted: 'I am meeting Ana on Thursday at 3 p.m.',
    missing: "I'm meeting Ana on Thursday at 3 p.m.",
    missingWord: 'meeting',
    wrong: 'I will meet Ana on Thursday at 3 p.m.',
  },
  'W3-R1': {
    contracted: 'You do not have to book a table.',
    missing: "You don't have to book a table.",
    missingWord: 'book',
    wrong: "You mustn't book a table.",
  },
  'W3-R2': {
    reordered: "Here, you mustn't smoke.",
    contracted: 'You must not smoke here.',
    missing: "You mustn't smoke here.",
    missingWord: 'here',
    wrong: 'You can smoke here.',
  },
  'W3-R3': {
    reordered: 'Here, could I sit?',
    missing: 'Could I sit here?',
    missingWord: 'sit',
    wrong: 'Could you sit here?',
  },
  'W4-R1': {
    reordered: 'In the 12th century, the castle was built.',
    missing: 'The castle was built in the 12th century.',
    missingWord: 'built',
    wrong: 'The castle is built in the 12th century.',
  },
  'W4-R2': {
    reordered: 'In this region, oranges are grown.',
    missing: 'Oranges are grown in this region.',
    missingWord: 'grown',
    wrong: 'Oranges were grown in this region.',
  },
  'W4-R3': {
    reordered: 'On the train, my wallet was stolen.',
    missing: 'My wallet was stolen on the train.',
    missingWord: 'stolen',
    wrong: 'My wallet is stolen on the train.',
  },
};

const removeWord = (sentence, word) => sentence.replace(new RegExp(`\\b${word}\\b`, 'i'), '').replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').trim();
const lowerNoStop = (sentence) => sentence.charAt(0).toLowerCase() + sentence.slice(1).replace(/[.!?]+$/, '');

test('future passive omissions never praise an adjective or an unknown form', () => {
  const requiredForm = 'past passive (was/were + past participle)';
  for (const [answer, candidate] of [
    ['The visitor was tired', 'The visitor was tired after the trip'],
    ['The market was in', 'The market was in the centre'],
    ['The market was strange', 'The market was strange yesterday'],
  ]) {
    assert.equal(rewriteContentOmission({ answer, candidates: [candidate], requiredForm }), null, answer);
  }
  for (const form of ['shown', 'showed']) {
    const result = rewriteContentOmission({ answer: `The film was ${form}`, candidates: [`The film was ${form} at the cinema`], requiredForm });
    assert.match(result?.message ?? '', new RegExp(`passive is right: was ${form}`));
  }
});

test('the eval covers every Weeks 1–4 Rewrite item and its required form', () => {
  assert.deepEqual([...items.keys()].sort(), Object.keys(cases).sort());
  for (const id of items.keys()) {
    assert.ok(requiredFormFor(id), `${id} needs a required form`);
  }
});

for (const [id, row] of Object.entries(cases)) {
  const item = items.get(id);
  const candidates = [item.key, ...(item.accepted ?? [])].filter((value) => typeof value === 'string');

  test(`${id}: key, lowercase/no full stop, and contracted/uncontracted variants are correct offline`, () => {
    assert.equal(matchesRewriteAnswer(candidates, item.key), true, 'key');
    assert.equal(matchesRewriteAnswer(candidates, lowerNoStop(item.key)), true, 'lowercase and no final full stop');
    if (row.contracted) {
      assert.equal(matchesRewriteAnswer(candidates, row.contracted), true, 'contracted/uncontracted variant');
      assert.equal(answersEquivalent(item.key, row.contracted), true);
    }
    if (row.reordered) {
      assert.equal(matchesRewriteAnswer(candidates, row.reordered), true, 'reordered time/place phrase');
    }
    for (const accepted of item.accepted ?? []) {
      if (typeof accepted === 'string') assert.equal(matchesRewriteAnswer(candidates, accepted), true, accepted);
    }
  });

  test(`${id}: a missing word is Nearly, not wrong`, () => {
    const answer = removeWord(row.missing, row.missingWord);
    assert.notEqual(answer, row.missing);
    assert.equal(matchesRewriteAnswer(candidates, answer), false);
    const near = missingOrExtraWord(answer, candidates);
    assert.equal(near?.kind, 'missing');
    assert.equal(near?.word, row.missingWord);
    // The correction stays on the authored key, which is in the required form.
    const correction = correctSentenceFor({ key: item.key, accepted: item.accepted, context: { prompt: item.prompt } });
    assert.equal(correctionMatchesKey(item, correction), true);
    assert.equal(correctionMatchesKey(item, answer), false);
  });

  test(`${id}: a wrong form is wrong and its correction uses the required form`, () => {
    assert.equal(matchesRewriteAnswer(candidates, row.wrong), false);
    assert.equal(missingOrExtraWord(row.wrong, candidates), null, 'a different form is not a one-word slip');
    const correction = correctSentenceFor({ key: item.key, accepted: item.accepted, context: { prompt: item.prompt } });
    assert.equal(correctionMatchesKey(item, correction), true);
    assert.equal(correctionMatchesKey(item, row.wrong), false, 'the wrong form must not be used as the correction');
    assert.match(correction, /[.!?]$/);
  });
}

test('every current Rewrite can name omitted content only when its target form remains', () => {
  const incomplete = {
    'W1-R1': "I've been learning since 2020.",
    'W1-R2': 'When we arrived, film had already started.',
    'W1-R3': 'While I was walking, I saw an accident.',
    'W2-R1': "I'm going to find a new.",
    'W2-R2': "I'll phone you as soon as I finish.",
    'W2-R3': "I'm meeting Ana.",
    'W3-R1': "You don't have to book.",
    'W3-R2': "You mustn't smoke.",
    'W3-R3': 'Could I sit?',
    'W4-R1': 'The castle was built.',
    'W4-R2': 'Oranges are grown.',
    'W4-R3': 'My wallet was stolen.',
  };
  for (const [id, answer] of Object.entries(incomplete)) {
    const item = items.get(id);
    const result = rewriteContentOmission({ answer, candidates: [item.key, ...(item.accepted ?? [])], requiredForm: requiredFormFor(id) });
    assert.ok(result, `${id}: ${answer}`);
    assert.match(result.message, /add the rest of the sentence/);
    assert.ok(!result.message.includes(item.key), `${id} must not reveal the whole key`);
    if (id !== 'W3-R2') { // "here" is content, not part of mustn't + verb.
      const coreMissing = removeWord(cases[id].missing, cases[id].missingWord);
      assert.equal(rewriteContentOmission({ answer: coreMissing, candidates: [item.key, ...(item.accepted ?? [])], requiredForm: requiredFormFor(id) }), null, `${id}: missing ${cases[id].missingWord} must not be called correct grammar`);
    }
  }
});

test('W2-R3 stays present continuous: a lowercase 3pm answer is correct and never becomes will', () => {
  const item = items.get('W2-R3');
  const candidates = [item.key, ...(item.accepted ?? [])];
  const answer = "i'm meeting Ana on Thursday at 3pm";
  assert.equal(matchesRewriteAnswer(candidates, answer), true);
  assert.equal(correctionMatchesKey(item, 'I will meet Ana on Thursday at 3 p.m.'), false);
  const correction = correctSentenceFor({ key: item.key, accepted: item.accepted, context: { prompt: item.prompt } });
  assert.equal(correction, "I'm meeting Ana on Thursday at 3 p.m.");
});

test('the model prompt carries the key, required form, and the do-not-change-form rule', () => {
  const source = readFileSync(new URL('../../lib/b1b2/week-sentence-feedback.ts', import.meta.url), 'utf8');
  assert.match(source, /Required form: \$\{context\.requiredForm/);
  assert.match(source, /Answer key: \$\{context\.key/);
  assert.match(source, /Accepted answers: \$\{\(context\.accepted/);
  assert.match(source, /A sentence that uses that required form correctly with the same meaning is correct/);
  assert.match(source, /Never replace a correctly used required form with a different form/);
  assert.match(source, /must match the key or one of the accepted answers after normalising capitals, contractions and the final full stop/);
});

test('the two live wrong Rewrite answers are equivalent under the shared rules (read-only audit)', () => {
  // Read-only count on project ebzmkhrssgnzmixfsuso: these were the only two
  // weeks 1–4 Rewrite rows stored as wrong. Both are correct under the rules.
  const liveRows = [
    { id: 'W1-R2', answer: 'when we arrived the film had already started' },
    { id: 'W2-R3', answer: "i'm meeting Ana on Thursday at 3pm" },
  ];
  for (const row of liveRows) {
    const item = items.get(row.id);
    const candidates = [item.key, ...(item.accepted ?? [])].filter((value) => typeof value === 'string');
    assert.equal(matchesRewriteAnswer(candidates, row.answer), true, `${row.id}: ${row.answer}`);
    assert.equal(correctionMatchesKey(item, row.answer), true, `${row.id}: correction guard`);
  }
});
