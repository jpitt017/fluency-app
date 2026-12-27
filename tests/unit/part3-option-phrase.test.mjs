/**
 * Task 41 · item 1: option names are noun phrases or verb phrases, never a
 * noun with "-ing" added ("museuming", "beaching", "mountaining walk",
 * "fooding market"). Every option set a learner can meet is tested: the
 * authored Weeks 1–4 sets, the Labs sets for Weeks 1–32 and the theme-frame
 * sets for Weeks 1–32.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  OPTION_VERB_GERUNDS, optionPhrase, inventedOptionForms, repairInventedOptionForms,
} from '../../lib/b1b2/part3-option-phrase.mjs';
import { buildPart3Feedback, helpfulPart3Fallback } from '../../lib/b1b2/part3-feedback.mjs';
import { agreementReply } from '../../lib/b1b2/part3-partner-behaviour.mjs';
import { decisionChangeReply, regulatePartnerReply } from '../../lib/b1b2/part3-partner-guard.mjs';
import { weekDetails as details } from '../../lib/curriculum/content/week-details.mjs';
import { discussAndDecideForWeek, labDiscussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const syllabus = read('../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json');

/** Every Part 3 option set, labelled by where a learner meets it. */
export function allPart3OptionSets() {
  const sets = [];
  for (const week of details.weeks) {
    const part = week.speaking?.parts?.discussAndDecide;
    if (part?.options) sets.push({ label: `week page ${week.number ?? week.week}`, options: part.options, decisionTask: part.decisionTask ?? '' });
  }
  for (let n = 1; n <= 32; n++) {
    const lab = labDiscussAndDecideForWeek(n);
    if (lab) sets.push({ label: `labs week ${n}`, options: lab.options, decisionTask: lab.decisionTask });
    const theme = syllabus.weeks.find((week) => week.number === n)?.theme ?? '';
    const frame = discussAndDecideForWeek({ number: n, theme });
    if (frame) sets.push({ label: `theme frame week ${n}`, options: frame.options, decisionTask: frame.decisionTask });
  }
  return sets;
}

const GERUNDS = new Set(Object.values(OPTION_VERB_GERUNDS));
const ADDED_WORDS = new Set(['the', 'whether', 'should']);
const words = (text) => String(text).toLowerCase().normalize('NFC').match(/[\p{L}'’-]+/gu) ?? [];

test('the Week 2 options are used as noun phrases, never with -ing added', () => {
  assert.equal(optionPhrase('beach'), 'the beach');
  assert.equal(optionPhrase('museum'), 'the museum');
  assert.equal(optionPhrase('mountain walk'), 'the mountain walk');
  assert.equal(optionPhrase('food market'), 'the food market');
  assert.equal(optionPhrase('historic town'), 'the historic town');
  // Verb phrases become -ing phrases only through the checked table.
  assert.equal(optionPhrase('chat to neighbours'), 'chatting to neighbours');
  assert.equal(optionPhrase('Book a café for lunch'), 'booking a café for lunch');
  assert.equal(optionPhrase('Try it for one week and then decide'), 'trying it for one week and then deciding');
  assert.equal(optionPhrase('Spend a little money on a good tool or book'), 'spending a little money on a good tool or book');
  // Debate questions and determiner phrases.
  assert.equal(optionPhrase('should school start later'), 'whether school should start later');
  assert.equal(optionPhrase('a phone with a big screen'), 'a phone with a big screen');
  assert.equal(optionPhrase('cleaning rota'), 'the cleaning rota');
});

test('all 32 weeks: an option that starts with a verb never gets "the" in front', () => {
  assert.equal(optionPhrase('block unknown callers'), 'blocking unknown callers');
  assert.equal(optionPhrase('install a security app from the official app store'), 'installing a security app from the official app store');
  assert.equal(optionPhrase('call the family before she pays for anything'), 'calling the family before she pays for anything');
  // The full list of options that get "the": each one was read and is a noun phrase.
  const withThe = new Set(allPart3OptionSets().flatMap(({ options }) => options).filter((option) => optionPhrase(option).startsWith('the ') && !option.startsWith('the ')));
  assert.deepEqual([...withThe].sort(), [
    'city museum', 'cleaning rota', 'coastal walk', 'countryside village', 'grilled fish with vegetables', 'group chat',
    'guest rules', 'old castle', 'quiet hours', 'shared food budget', 'street market',
  ]);
});

test('the -ing table holds only real, hand-checked verb forms', () => {
  for (const [verb, gerund] of Object.entries(OPTION_VERB_GERUNDS)) {
    assert.match(gerund, /^[a-z]+ing$/, verb);
    assert.ok(gerund.startsWith(verb.slice(0, 2)), `${verb} → ${gerund}`);
  }
});

test('all 32 weeks: an option phrase adds no word that is not in the option, the checked table or an article', () => {
  const sets = allPart3OptionSets();
  assert.ok(sets.length >= 68, `expected every set, got ${sets.length}`);
  const weeksCovered = new Set(sets.filter((set) => set.label.startsWith('labs')).map((set) => set.label));
  assert.equal(weeksCovered.size, 32);
  for (const { label, options } of sets) {
    for (const option of options) {
      const phrase = optionPhrase(option);
      const own = new Set(words(option));
      for (const word of words(phrase)) {
        assert.ok(own.has(word) || GERUNDS.has(word) || ADDED_WORDS.has(word), `${label}: "${option}" → "${phrase}" invents "${word}"`);
      }
      assert.deepEqual(inventedOptionForms(phrase, options), [], `${label}: "${phrase}"`);
    }
  }
});

test('all 32 weeks: partner fallbacks, summaries and Try next time never invent an -ing word', () => {
  const learnerTurns = [
    'I think it is a good idea because everyone can enjoy it.',
    'We already spoke about that. Can you add some ideas?',
    'Why do you think that?',
    'Can we choose two today?',
  ];
  for (const { label, options, decisionTask } of allPart3OptionSets()) {
    const texts = [];
    const history = [];
    for (const turn of learnerTurns) {
      texts.push(helpfulPart3Fallback({ learnerTurn: turn, options, history }));
      history.push({ role: 'user', content: turn }, { role: 'assistant', content: texts.at(-1) });
    }
    texts.push(agreementReply({ transcript: `Yes, let's agree on ${options[0]} and ${options[1]}.`, options, decisionTask }) ?? '');
    texts.push(decisionChangeReply({ transcript: `Actually, I prefer ${options[2]} now.`, messages: [{ role: 'assistant', content: `So, shall we go with ${options[0]}?` }], options }) ?? '');
    texts.push(regulatePartnerReply({ reply: 'Okay.', messages: history, learnerTurn: "Let's finish.", options }));
    const feedback = buildPart3Feedback({
      conversation: [
        { role: 'user', content: `I think ${options[0]} is good.` },
        { role: 'assistant', content: 'Why?' },
        { role: 'user', content: `Maybe ${options[1]} is better for everyone.` },
      ],
      options,
    });
    texts.push(feedback.phraseLine, feedback.nextStep, feedback.discourseTip, feedback.strength);
    for (const text of texts) {
      assert.deepEqual(inventedOptionForms(text, options), [], `${label}: ${text}`);
      for (const word of words(text).filter((item) => item.endsWith('ing'))) {
        const allowed = GERUNDS.has(word) || options.some((option) => words(option).includes(word))
          || learnerTurns.some((turn) => words(turn).includes(word))
          || ['something', 'interesting', 'relaxing', 'thing', 'feeling', 'everything', 'nothing', 'anything', 'during'].includes(word);
        assert.ok(allowed, `${label}: invented "${word}" in "${text}"`);
      }
    }
  }
});

test('invented option forms from the 16 Dec Week 2 conversation are found and repaired', () => {
  const options = ['beach', 'museum', 'mountain walk', 'food market', 'historic town'];
  const live = 'I think museuming is a good option because there is plenty to see. What about beaching, mountaining walk or the fooding market?';
  assert.deepEqual(inventedOptionForms(live, options).map((hit) => hit.found.toLowerCase()), ['beaching', 'museuming', 'mountaining', 'fooding']);
  assert.equal(
    repairInventedOptionForms(live, options),
    'I think the museum is a good option because there is plenty to see. What about the beach, the mountain walk or the food market?',
  );
  // Real verb forms are never touched.
  assert.deepEqual(inventedOptionForms('Walking and shopping are fun.', ['coastal walk', 'shop there every week']), []);
});
