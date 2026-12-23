import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { distinctLines, oneRule, SHOW_BOTH, SHOW_REASON } from '../../lib/curriculum/feedback-lines.mjs';
import { splitNotice } from '../../lib/curriculum/notice-forms.mjs';
import { learnerSayItChecks } from '../../lib/curriculum/say-it.ts';
import { hasSoundSymbols, respelledSoundText } from '../../lib/b1b2/sound-symbol-text.mjs';
import { SOUND_RULES } from '../../lib/b1b2/speaking-feedback.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const { weeks } = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const pronunciation = JSON.parse(read('supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json'));
const SYMBOLS = /[ˈˌəɪʊæʌɒɔɜɑθðʃʒŋː]/;

test('wrong-answer feedback gives one rule once, and both notes only where they differ', () => {
  assert.deepEqual(oneRule('W1-C1', 'The rule.', 'Why not.'), { reason: 'The rule.', whyNot: null });
  assert.deepEqual(oneRule('W1-other', 'The rule.', 'Why not.'), { reason: 'Why not.', whyNot: null });
  assert.deepEqual(oneRule('W2-C8', 'The rule.', 'Why not.'), { reason: 'The rule.', whyNot: 'Why not.' });
  assert.deepEqual(oneRule('W1-other', 'The rule.', null), { reason: 'The rule.', whyNot: null });
  const ids = new Set(weeks.flatMap((week) => week.grammar.practice.items.map((item) => item.id)));
  for (const id of [...SHOW_REASON, ...SHOW_BOTH]) assert.ok(ids.has(id), `${id} is still an item`);
});

test('a run-time line that repeats an earlier one is dropped; a new point is kept', () => {
  assert.deepEqual(distinctLines(['Use the past simple with ago.', 'With ago, use the past simple.', 'Add a full stop.', null, '']),
    ['Use the past simple with ago.', 'Add a full stop.']);
});

test('7.52: every marked form is in the See it text, in order, and nothing is lost', () => {
  for (const week of weeks) {
    const { text, forms } = week.grammar.practice.notice;
    const parts = splitNotice(text, forms);
    assert.equal(parts.map((part) => part.text).join(''), text, `week ${week.number}`);
    assert.equal(parts.filter((part) => part.form).length, forms.length, `week ${week.number}: every form found`);
  }
});

test('7.28: every Learn it box has a pattern, a picture and an example', () => {
  const picture = read('components/b1b2/FormPicture.tsx');
  for (const week of weeks) for (const form of week.grammar.learnIt) {
    assert.ok(form.pattern && form.picture && form.example, `week ${week.number}: ${form.form}`);
    assert.ok(picture.includes(form.picture), `${form.picture} is drawn`);
    // The box adds the full stop itself.
    assert.doesNotMatch(form.use, /\.$/, form.form);
  }
});

test('7.45: two quick checks a week; the browser never gets the answer, and a hearing check waits for its clip', () => {
  for (const week of weeks) {
    const checks = week.grammar.sayItChecks;
    assert.equal(checks.length, 2, `week ${week.number}`);
    for (const check of checks) assert.ok(check.options.includes(check.answer), check.id);
    for (const sent of learnerSayItChecks(checks, week.number)) assert.ok(!('answer' in sent) && !('audioText' in sent), sent.id);
    const withAudio = checks.map((check) => ({ ...check, audioUrl: '/a.mp3' }));
    assert.equal(learnerSayItChecks(withAudio, week.number).length, 2);
    const noClips = checks.map((check) => ({ ...check, audioUrl: null }));
    for (const sent of learnerSayItChecks(noClips, week.number)) assert.ok(!checks.find((check) => check.id === sent.id).audioText);
  }
  const route = read('src/app/api/week/grammar/say-it-check/route.ts');
  assert.match(route, /week\.number > currentWeek/);
  assert.doesNotMatch(route, /\.insert\(|\.upsert\(|createAdminSupabase/);
});

test('7.42: sound tips in speaking feedback use the Say it respellings, with symbols behind the button', () => {
  const tips = [
    ...SOUND_RULES.flatMap((rule) => [rule.label, rule.tip, ...Object.values(rule.tips ?? {})]),
    ...pronunciation.weeks.flatMap((week) => [week.tip, ...week.keyPhrases.flatMap((phrase) => [phrase.tip, phrase.weakForms])]),
  ];
  for (const tip of tips) {
    const shown = respelledSoundText(tip);
    assert.doesNotMatch(shown, SYMBOLS, tip);
    assert.doesNotMatch(shown, /HAFF|wuz|yoosta|workt|COMFtuhbul/, tip);
  }
  assert.equal(respelledSoundText("a weak 'tuh' sound: /tə/."), "a weak 'tuh' sound.");
  assert.equal(respelledSoundText('“was” is weak: /wəz/.'), "“was” is weak: 'wuhz'.");
  assert.equal(hasSoundSymbols('End with /d/.'), false);
  assert.doesNotMatch(read('components/b1b2/SpeakingFeedbackDetails.tsx'), /SoundSymbolText/);
});

test('the Week 3 question pattern also fits "Who takes the bins out?"', () => {
  const details = readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8');
  assert.ok(details.includes('"pattern": "question word + do / does + subject + verb · who (subject) + verb"'));
});

test('"comfortable" is respelt KUMF everywhere, never COMF', () => {
  for (const file of ['supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json', 'lib/b1b2/speaking-feedback.mjs']) {
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.ok(text.includes('KUMF-tuh-buhl'), file);
    assert.ok(!/COMF-/i.test(text), file);
  }
});

test('a wrong sentence for Spanish speakers always has its right version, never "Not …"', () => {
  let pairs = 0;
  for (const week of weeks) for (const { form, forSpanishSpeakers: note } of week.grammar.learnIt) {
    if (typeof note === 'string') assert.doesNotMatch(note, /^Not\b/, `${week.number} ${form}`);
    if (!Array.isArray(note)) continue;
    for (const { wrong, right } of note) {
      pairs += 1;
      assert.ok(wrong && right && wrong !== right, `${week.number} ${form}`);
      assert.match(`${wrong} ${right}`, /^[A-Z].*[.?] [A-Z].*[.?]$/);
    }
  }
  assert.equal(pairs, 13);
  const boxes = read('components/b1b2/LearnItBoxes.tsx');
  assert.match(boxes, /sr-only">Wrong: /);
  assert.match(boxes, /sr-only">Right: /);
});

test('the wording the teacher checked on 23 December stays as approved', () => {
  const box = (week, form) => weeks[week - 1].grammar.learnIt.find((entry) => entry.form.startsWith(form));
  assert.deepEqual(box(1, 'used to').forSpanishSpeakers, [{ wrong: 'When I was a child, I would live in Madrid.', right: 'When I was a child, I used to live in Madrid.' }]);
  assert.equal(weeks[0].grammar.learnIt.find((entry) => entry.form === 'Present perfect').use, 'A situation, change or experience up to now (since, for, ever, never)');
  assert.equal(weeks[1].grammar.sayIt[3].tip, '**we\'re** is one syllable: "weer". **were** is a different word: when it\'s weak, it sounds like "wuh".');
  assert.equal(box(3, 'Question forms').use, "Put do / does before the subject. Don't use do / does when who is the subject. Linkers: on the other hand, apart from that, in fact");
  assert.equal(box(4, 'by + agent').use, "Say who did it only when it's important");
  assert.equal(box(4, 'Comparatives').use, 'Compare two things (quieter), or say which one is top of a group (the busiest)');
  assert.deepEqual(box(4, 'Comparatives').forSpanishSpeakers.map(({ wrong }) => wrong), ["It's more cheap than the centre.", "It's the most big street."]);
});
