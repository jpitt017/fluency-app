// The Week 5 grammar, "Modals of deduction" and "Reported statements": complete,
// still a draft, and never in the browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditWeekContent } from '../../scripts/check-week-content.mjs';
import { BROWSER_CONTENT } from '../../scripts/build-browser-content.mjs';
import { grammarSentences } from '../../lib/curriculum/content/grammar-sentences.mjs';
import { listeningSupport } from '../../lib/curriculum/content/listening-support.mjs';
import { readingSupport } from '../../lib/curriculum/content/reading-support.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { typedGrammarContentIssues } from '../../lib/curriculum/grammar-marking-content.mjs';
import { isTwoTryGrammarItem, markFixedGrammarAnswer, projectLearnerGrammar } from '../../lib/curriculum/grammar-marking.mjs';
import { ipaNotationIssues, respellingIssues, sayItIssues } from '../../lib/curriculum/ipa-notation.mjs';
import { auditGrammarItem } from '../../lib/curriculum/learner-feedback-check.mjs';
import { learnerGrammarPraise } from '../../lib/curriculum/learner-grammar-reasons.mjs';
import { splitNotice } from '../../lib/curriculum/notice-forms.mjs';
import { usesOtherForm } from '../../lib/curriculum/open-answer.mjs';
import { learnerSayItChecks } from '../../lib/curriculum/say-it.ts';
import { canViewWeek, getWeekContentStatus } from '../../lib/curriculum/week-content-status.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const json = (file) => JSON.parse(read(file));
const FOLDER = 'supabase-b1-b2/content/curriculum';
const { grammar } = weekDetails.weeks.find((week) => week.number === 5);
const { items } = grammar.practice;
const support = grammarSentences.weeks.find((week) => week.week === 5);
const find = (id) => items.find((item) => item.id === `W5-${id}`);
const right = (id, answer) => markFixedGrammarAnswer(find(id), answer);
const typed = items.filter((item) => item.step !== 'Use it' && !item.options.length);
const choices = items.filter((item) => item.options.length);

test('33 items in the same steps as Weeks 1–4, with 11 choices, 20 typed answers and 2 own sentences', () => {
  const steps = (list) => Object.fromEntries([...Map.groupBy(list, (item) => item.step.replace(/ \(.*/, ''))].map(([step, group]) => [step, group.length]));
  assert.deepEqual(steps(items), { Meaning: 3, Complete: 8, Choose: 6, Fix: 3, Rewrite: 3, Light: 3, 'Use it': 2, Review: 2, Extra: 3 });
  assert.deepEqual([choices.length, typed.length], [11, 20]);
  assert.equal(new Set(items.map((item) => item.id)).size, 33);
  assert.deepEqual(items.filter((item) => item.step.startsWith('Review')).map((item) => item.step), ['Review (Week 3)', 'Review (Week 4)']);
  assert.ok(typed.every(isTwoTryGrammarItem) && !choices.some(isTwoTryGrammarItem));
});

test('each item follows the content rules, and each rule has its examples', () => {
  assert.deepEqual(typedGrammarContentIssues({ weeks: [{ number: 5, grammar }] }), []);
  for (const item of items.filter((entry) => entry.step !== 'Use it')) {
    assert.deepEqual(auditGrammarItem(item), []);
    assert.ok(item.reason.split(/\s+/).length >= 8, `${item.id}: the reason is long enough`);
    if (item.step !== 'Meaning') assert.ok(grammar.ruleExamples[item.rule]?.length, `${item.id}: ${item.rule}`);
    for (const option of item.options) if (option !== item.key) assert.ok(item.whyNot[option], `${item.id}: ${option}`);
  }
  assert.deepEqual(Object.keys(grammar.ruleExamples).filter((rule) => !items.some((item) => item.rule === rule)), []);
});

test('the content check finds nothing missing in the grammar', () => {
  // The check looks inside a week only when its words exist, so an empty list stands in for them.
  const audit = auditWeekContent({
    syllabus: { weeks: [{ number: 5 }] },
    statuses: { weeks: [{ week: 5, status: 'draft' }] },
    details: { ...weekDetails, weeks: [{ number: 5, grammar, vocabulary: { core: [], collocations: [], optional: [] } }] },
    vocabulary: { weeks: [{ week: 5 }] },
    reading: readingSupport,
    listening: listeningSupport,
    inputReasons: json('lib/curriculum/input-reasons.json'),
    inputDetailReview: json('lib/curriculum/input-detail-review.json'),
  });
  assert.deepEqual(audit.missing.filter(({ section }) => /grammar/i.test(section)), []);
  assert.ok(audit.missing.length > 0, 'the check did look inside the week');
});

test('one right option; every accepted answer is right and gets a plain note', () => {
  for (const item of choices) for (const option of item.options) assert.equal(markFixedGrammarAnswer(item, option), option === item.key, `${item.id}: ${option}`);
  for (const item of typed) for (const answer of [item.key, ...item.accepted]) {
    assert.equal(markFixedGrammarAnswer(item, answer), true, `${item.id}: ${answer}`);
    // A guess with must is never called "have to or must for an obligation".
    assert.doesNotMatch(learnerGrammarPraise(item, answer), /obligation|ability|not allowed/, `${item.id}: ${answer}`);
  }
});

test('might, may and could are all right for something possible; cannot and can’t are the same', () => {
  for (const [id, verb] of [['VF2', 'know'], ['VF3', 'be waiting'], ['G3', 'want'], ['E3', 'be']]) {
    for (const modal of ['might', 'may', 'could']) assert.equal(right(id, `${modal} ${verb}`), true, `${id}: ${modal}`);
  }
  for (const [id, rest] of [['G2', 'know'], ['G5', 'be working'], ['E2', 'be']]) {
    for (const cant of ["can't", 'can’t', 'cannot']) assert.equal(right(id, `${cant} ${rest}`), true, `${id}: ${cant}`);
  }
});

test('Fix: the short correction and the whole text are right; the mistake is not', () => {
  for (const answer of ['must be', 'Your grandmother must be very proud of you']) assert.equal(right('F1', answer), true, answer);
  for (const modal of ["can't", 'cannot', "couldn't", 'might not', 'may not']) for (const answer of [`${modal} be`, `This ${modal} be the right street.`, `This ${modal} be the right street. The map says Mill Road, but the sign says Hill Road.`]) assert.equal(right('F2', answer), true, answer);
  for (const answer of ['it must be', 'I think it must be in the car.', 'I think that it must be in the car.', 'I think my umbrella must be in the car.']) assert.equal(right('F3', answer), true, answer);
  for (const [id, answer] of [['F1', 'must to be'], ['F2', "mustn't be"], ['F3', 'must be'], ['F3', 'I think must be in the car.']]) assert.equal(right(id, answer), false, answer);
});

test('the present after said is right when the fact can still be true', () => {
  assert.equal(right('L2', 'had'), true);
  assert.equal(right('L2', 'has'), true);
  assert.match(find('L2').acceptedWhy.has, /correct/);
  assert.equal(right('L2', 'have'), false);
});

test('good English in another form than the gap asks for is not a mistake', () => {
  const others = {
    VF1: ['might be', 'may be', 'could be', 'have to be'], VF2: ['must know'], VF3: ['must be waiting'], G1: ['has to be'], G2: ["couldn't know", 'could not know'],
    G4: ['might be cooking', 'may be cooking', 'could be cooking'], G5: ["couldn't be working", 'might not be working', 'may not be working'],
    L2: ['had got', 'has got'], E1: ['might be', 'may be', 'could be', 'has to be'], E2: ["couldn't be", 'might not be', 'may not be'],
  };
  for (const [id, answers] of Object.entries(others)) for (const answer of answers) {
    assert.equal(usesOtherForm(find(id), answer), true, `${id}: ${answer}`);
    assert.equal(right(id, answer), false, `${id}: ${answer} is not the form of this gap`);
  }
  for (const [id, answer] of [['VF1', 'must to be'], ['VF3', 'could waiting'], ['G1', 'might be'], ['G1', "can't be"], ['E3', 'must be'], ['L2', 'have']]) {
    assert.equal(usesOtherForm(find(id), answer), false, `${id}: ${answer}`);
  }
});

test('past deduction is one note, with no exercise and no scored form', () => {
  const past = /\b(?:must|might|may|could|can't) have (?:\+|\w+(?:ed|en|ne|ft)\b)/;
  assert.equal(grammar.learnIt.filter((form) => past.test(JSON.stringify(form))).length, 1);
  assert.doesNotMatch(JSON.stringify([items, grammar.practice.notice, support]), past);
});

test('Learn it: seven marked forms, each with a box, and a picture that fits a guess', () => {
  const { text, forms } = grammar.practice.notice;
  assert.equal(splitNotice(text, forms).filter((part) => part.form).length, 7);
  const names = grammar.learnIt.map((form) => form.form);
  for (const { form } of forms) assert.ok(names.includes(form), form);
  const pictures = read('components/b1b2/FormPicture.tsx');
  for (const { form, picture, use } of grammar.learnIt) {
    assert.ok(pictures.includes(`'${picture}'`) || /^question$/.test(picture), picture);
    assert.notEqual(picture, 'required', `${form}: "necessary" is for a rule`);
    assert.doesNotMatch(use, /\.$/);
  }
  // Week 3 keeps its own picture for a rule with must.
  assert.match(pictures, /required: \{ text: 'You need to do it\.', Icon: CircleAlert, words: 'necessary' \}/);
  assert.ok(!JSON.stringify(weekDetails.weeks.filter((week) => week.number < 5)).match(/almost-sure|maybe-true|reported-words/));
});

test('Say it: six lines and two hearing checks, all with audio, and no address gives an answer away', () => {
  assert.equal(grammar.sayIt.length, 6);
  for (const entry of grammar.sayIt) assert.deepEqual(sayItIssues(entry), [], entry.written);
  const all = weekDetails.weeks.flatMap((week) => week.grammar.sayIt);
  assert.deepEqual(respellingIssues(all), []);
  assert.ok(grammar.sayIt.some((entry) => /must be/.test(entry.written)) && grammar.sayIt.some((entry) => /can't be/.test(entry.written)));
  assert.equal(grammar.sayItChecks.length, 2);
  for (const check of grammar.sayItChecks) assert.ok(check.options.includes(check.answer) && check.audioText.toLowerCase().includes(check.answer), check.id);
  const sent = learnerSayItChecks(grammar.sayItChecks, 5);
  assert.deepEqual(sent.map((check) => check.audioUrl), ['W5-S1', 'W5-S2'].map((id) => `/api/week/grammar/say-it-audio?week=5&id=${id}`));
  for (const check of sent) assert.deepEqual(Object.keys(check).sort(), ['audioUrl', 'id', 'options', 'question']);
  assert.doesNotMatch(JSON.stringify(grammar), /https?:/);
});

test('weak be and me need no stress mark; a strong word without its mark is still found', () => {
  assert.deepEqual(ipaNotationIssues('/ɪt ˈmʌs bi ˈleɪt/'), []);
  assert.deepEqual(ipaNotationIssues('/hiː ˈtəʊld mi/'), []);
  for (const word of ['mʌs', 'leɪt', 'kɑːnt', 'təʊld', 'biː', 'miː', 'bɪzi', 'miːt', 'biːn', 'mɪs']) {
    assert.equal(ipaNotationIssues(`/ɪt ${word} bi/`).length, 1, word);
    assert.deepEqual(ipaNotationIssues(`/ɪt ˈ${word} bi/`), [], word);
  }
});

test('Use it: each task has its help, no name in the examples, and its target check', () => {
  const own = items.filter((item) => item.step === 'Use it');
  assert.deepEqual(support.items.map((item) => item.id), own.map((item) => item.id));
  assert.deepEqual(support.items.map((item) => item.targetCheck), ['deduction-with-reason', 'reported-statement']);
  assert.deepEqual(support.items[1].examples, ['My friend told me that she wanted a dog. She said that her flat was too small.']);
  for (const item of support.items) assert.ok(item.pattern && item.starters.length === 3 && item.examples.length === 1);
});

test('no scored sentence is copied from the reading, the listening or the Week 5 plan', () => {
  const plain = (text) => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ');
  const texts = [weekDetails.reading.weeks.find((week) => week.week === 5).text, weekDetails.listening.weeks.find((week) => week.week === 5).script, read('docs/plans/week-5-plan.md')].map(plain);
  for (const item of items.filter((entry) => !['Meaning', 'Use it'].includes(entry.step))) {
    const sentences = [item.prompt.replace(/_{2,}(?: \([^)]*\))?/g, String(item.key)), item.prompt, String(item.key)].flatMap((text) => text.split(/(?<=[.!?]) /)).map(plain).filter((text) => text.trim().split(' ').length >= 4);
    for (const sentence of sentences) for (const text of texts) assert.ok(!text.includes(sentence.trim()), `${item.id}: ${sentence}`);
  }
});

// ---------------------------------------------------------- draft and browser

test('Week 5 is a draft: the grammar marking routes are closed to learners', async () => {
  assert.equal(getWeekContentStatus(5), 'draft');
  assert.equal(canViewWeek('learner', 5), false);
  assert.equal(canViewWeek(null, 5), false);
  const query = new Proxy({}, { get: (_, method) => (method === 'then' ? (resolve) => resolve({ data: { current_week: 5, placement_result: null, role: 'learner' }, error: null }) : () => query) });
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'someone' } }, error: null }) }, from: () => query, rpc: () => query };
  for (const [route, body] of [
    ['grammar/mark', { itemId: 'W5-C1', id: 'W5-C1', answer: 'must', answers: { 'W5-C1': 'must' } }],
    ['grammar/say-it-check', { id: 'W5-S1', answer: 'it must be' }],
    ['sentence', { itemId: 'W5-U1', kind: 'grammar', skill: 'grammar', id: 'W5-U1', answer: 'It must be a new neighbour.' }],
  ]) {
    const { POST } = await loadAppModule(`src/app/api/week/${route}/route.ts`, {
      'next/server': { NextResponse: Response },
      '@/utils/supabase/server': { createServerSupabase: async () => client },
      '@/utils/supabase/admin': { createAdminSupabase: () => client },
    });
    const response = await POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ week: 5, ...body }) }));
    assert.deepEqual([response.status, await response.json()], [403, { error: 'This week is not open yet.' }], route);
  }
});

test('no file that a browser component loads holds a Week 5 grammar text or answer', () => {
  const strings = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? [...Object.keys(value), ...Object.values(value).flatMap(strings)] : []);
  // The frame of the practice (steps, item format) is the same in every week.
  const shared = new Set(strings(weekDetails.weeks.filter((week) => week.number < 5)));
  const week5 = strings([grammar, support]).filter((text) => text.split(/\s+/).length >= 4 && !shared.has(text));
  assert.ok(week5.length > 150, `${week5.length} texts`);
  const files = new Set(browserComponents());
  for (const file of files) for (const next of imports(file)) files.add(next);
  for (const file of files) {
    assert.doesNotMatch(String(file), /weeks-05-08/);
    const code = readFileSync(file, 'utf8').replace(/\\(['"])/g, '$1');
    assert.deepEqual(week5.filter((text) => code.includes(text)), [], String(file));
  }
  for (const [file, build] of Object.entries(BROWSER_CONTENT)) {
    const built = JSON.stringify(build()).replace(/\\(['"])/g, '$1');
    assert.deepEqual(week5.filter((text) => built.includes(text)), [], file);
  }
});

test('what a page gets before the answers holds no answer, reason or hint', () => {
  const sent = JSON.stringify(projectLearnerGrammar(grammar.practice));
  for (const item of items) for (const note of [item.reason, item.hint, ...Object.values(item.whyNot ?? {})]) if (note) assert.ok(!sent.includes(JSON.stringify(note)), `${item.id}: ${note}`);
  assert.doesNotMatch(sent, /"(?:key|accepted|acceptedWhy|whyNot|reason|hint)":/);
});

test('Weeks 1–4 come from their own files, unchanged', () => {
  assert.deepEqual(weekDetails.weeks.filter((week) => week.number < 5), json(`${FOLDER}/weeks-01-04-details.json`).weeks);
  assert.deepEqual(grammarSentences.weeks.filter((week) => week.week < 5), json(`${FOLDER}/grammar-use-it-support-weeks-01-04.json`).weeks);
});
