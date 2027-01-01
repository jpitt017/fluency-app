// Task 44: the writing pipeline keeps one checked edit for each error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TASK44_FIXTURES, W1, W2, W3, P1 } from '../fixtures/writing/task44.mjs';
import * as F5 from '../fixtures/writing/task34_f5.mjs';
import { applyWritingEdits, collectWritingEdits, draftProgress, rankWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { orderedStrengths, sentenceBoundaryCorrections, targetWordFeedback } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { validateWritingFeedback, buildWritingSystemPrompt, writingLengthLine } from '../../lib/b1b2/feedback-schema.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { sanitizeLearnerText } from '../../lib/b1b2/prompt-guard.ts';
import { writingLabWordRange } from '../../lib/curriculum/writing-lab-tasks.mjs';
import { scoreWriting, writingTables } from '../../scripts/real-model-eval/writing-score.mjs';
import { containsPhrase, matchExpected, outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';

const paragraphs = (text) => text.split('\n\n').length;
const sentencesOf = (text) => text.match(/[^.!?\n]+[.!?]*/g).map((value) => value.trim()).filter(Boolean);
const areas = (score) => Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language']
  .map((key) => [key, { score, strength: '', improvement: '' }]));
const collect = (text, proposals = [], options = {}) => collectWritingEdits(text, proposals, {
  boundaries: sentenceBoundaryCorrections(text), ...options,
});
/** A model that rewrites each wrong sentence whole, with one vague reason. */
const wholeSentenceRewrites = ({ text, expected }) => sentencesOf(text).flatMap((sentence) => {
  let fixed = sentence;
  for (const { wrong, accepted } of expected) fixed = fixed.replace(wrong, accepted[0]);
  return fixed === sentence ? [] : [{
    original: sentence, corrected_sentence: fixed, explanation: 'Check the verbs and the spelling.', error_category: 'tense', severity: 'moderate',
  }];
});
/** A verifier that agrees with everything, or refuses what `refuse` names. */
const verifier = (refuse = () => false) => {
  const calls = [];
  return { calls, chat: { completions: { create: async (params) => {
    const input = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
    calls.push(input);
    return { choices: [{ message: { content: JSON.stringify({ edits: input.edits.map((edit) => refuse(edit)
      ? { id: edit.id, original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'no' }
      : { id: edit.id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' }) }) } }], usage: {} };
  } } } };
};

for (const fixture of TASK44_FIXTURES) {
  test(`1, 4 and 11: ${fixture.id} (week ${fixture.week}) keeps every edit of a rewritten sentence`, () => {
    for (const { wrong } of fixture.expected) assert.ok(fixture.text.includes(wrong), `fixture text has "${wrong}"`);
    const { accepted } = collect(fixture.text, wholeSentenceRewrites(fixture), { weekNumber: fixture.week });
    const { text: better, complete } = applyWritingEdits(fixture.text, accepted);
    assert.equal(complete, true);
    const missed = matchExpected(better, fixture.expected).filter(({ found }) => !found).map(({ wrong }) => wrong);
    assert.deepEqual(missed, []);
    if (fixture.perfect) assert.deepEqual(accepted, []);
    assert.equal(paragraphs(better), paragraphs(fixture.text));
    for (const phrase of fixture.mustNotChange ?? []) assert.ok(containsPhrase(better, phrase), phrase);
    for (const line of fixture.ownLines ?? []) assert.ok(better.split('\n').includes(line), `"${line}" keeps its own line`);
    const ignored = (fixture.ignore ?? []).map((wrong) => ({ wrong, accepted: [], ignore: true }));
    assert.deepEqual(outsideExpectedEdits(fixture.text, better, [...fixture.expected, ...ignored]), []);
    for (const edit of accepted) assert.ok(edit.explanation, `${edit.original} has a reason`);
  });
}

test('1: a refused edit removes only itself, never the rest of its sentence', async () => {
  const text = 'The bigest chalenge I face was the langage of the office.';
  const raw = { areas: areas(3), corrections: [
    { original: text, corrected_sentence: 'The biggest challenge I faced was the language in the office.', explanation: 'Fix it.', error_category: 'tense', severity: 'major' },
  ] };
  const { validated, trace } = await verifiedWritingFeedback(verifier((edit) => /\bin\b/.test(edit.corrected)), raw, text, { weekNumber: 1 });
  assert.equal(validated.corrected, 'The biggest challenge I faced was the language of the office.');
  assert.doesNotMatch(JSON.stringify(trace), /challenge|office/i, 'the log has counts and reasons, no learner text');
});

test('2 and 15: the note lists every misspelling once, one word for each pair', () => {
  const out = validateWritingFeedback({ areas: areas(3), corrections: [] }, W2.text, { weekNumber: 2 });
  for (const pair of ["'gole' → 'goal'", "'carear' → 'career'", "'mony' → 'money'", "'clinick' → 'clinic'", "'experiense' → 'experience'", "'exans' → 'exams'"]) {
    assert.equal(out.closingNote.split(pair).length, 2, pair);
  }
  assert.doesNotMatch(out.closingNote, /gole carear|full stop|capital/i);
});

test('2: an irregular past is taught as a verb form, not spelled as another word', () => {
  const { accepted } = collect('She telled us the news and my hands hurted. I have choosed the red one.', [], {});
  assert.deepEqual(accepted.map((edit) => [edit.original, edit.corrected_sentence, edit.error_category]),
    [['She telled', 'She told', 'tense'], ['hands hurted', 'hands hurt', 'tense'], ['have choosed', 'have chosen', 'tense']]);
  assert.deepEqual(collect('I left it beside my bed and planted a seed.').accepted, []);
});

test('5 and 6: no praise beside a fix, and a target phrase with an error still counts', () => {
  const out = validateWritingFeedback({ areas: areas(3), corrections: [] }, W1.text, { weekNumber: 1, targetLinkers: ['since then', 'eventually'] });
  for (const { strength } of Object.values(out.areas)) assert.doesNotMatch(strength, /since then|eventually|bigest|I find/i);
  const report = targetWordFeedback(W1.text, W1.keywords, out.allCorrections, { correctedText: out.corrected });
  assert.deepEqual(report.missing, []);
  assert.match(report.message, /You used 'face a challenge' — check the form: the biggest challenge I faced/);
});

test('7: three fixes, the week structure first and never "everyday" before a verb', () => {
  const { accepted } = collect(W1.text, [], { weekNumber: 1 });
  const top = rankWritingEdits(W1.text, accepted, { weekNumber: 1 });
  assert.equal(top.length, 3);
  assert.ok(top.some((edit) => edit.corrected_sentence === "I've made"), JSON.stringify(top.map((edit) => edit.original)));
  assert.ok(top.every((edit) => edit.kind === 'words' && edit.ruleId !== 'every-day-adverb'));
  assert.equal(new Set(top.map((edit) => edit.original)).size, 3);
});

test('8: the length line reads the range it is given', () => {
  const tip = (text, wordRange) => validateWritingFeedback({ areas: areas(4), corrections: [] }, text, { weekNumber: 1, wordRange }).wordCountTip;
  assert.equal(tip(W1.text, [120, 150]), null, '137 words is inside 120–150');
  const extra = Array.from({ length: 38 }, () => 'very').join(' ');
  const long = W1.text.replace('Life was quiet', `Life was ${extra} quiet`);
  assert.equal(tip(long, [120, 150]), '175 words — the target is 120–150. Try cutting one sentence.');
  assert.equal(tip(W1.text, [100, 120]), '137 words — the target is 100–120. Try cutting one sentence.', 'another range, another message');
  assert.equal(tip(W1.text, [150, 180]), '137 words — the target is 150–180. Try adding one more detail.');
  assert.equal(tip(long, undefined), null, 'no authored range, no line');
  assert.equal(writingLengthLine(150, [120, 150]), null);
});

test('8: the range comes from the curriculum for the weekly and the lab tasks', () => {
  const bank = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', 'utf8'));
  const tasks = bank.tasks ?? Object.values(bank).flat();
  for (const task of tasks.filter((item) => item?.id && item.wordRange)) assert.deepEqual(writingLabWordRange(task.id), task.wordRange, task.id);
  assert.equal(writingLabWordRange('no-such-task'), null);
  const route = readFileSync('src/app/api/writing/correct/route.ts', 'utf8');
  assert.match(route, /\? weekTask\.writingWords/);
  assert.match(route, /writingLabWordRange\(body\.labTaskId\)/);
  assert.match(buildWritingSystemPrompt('British', undefined, 'B1', false, [101, 119]), /101–119/);
  const lab = readFileSync('components/labs/WritingLab.tsx', 'utf8');
  assert.doesNotMatch(lab, /100–120|120–150|warnOver/, 'no fixed range in the writing lab');
});

test('4 and 17: line breaks survive the input guard and four paragraphs are not "needs work"', () => {
  assert.equal(sanitizeLearnerText(W3.text, 5000, { keepLineBreaks: true }).text, W3.text);
  const out = validateWritingFeedback({ areas: areas(2), corrections: [] }, W3.text, { weekNumber: 3, wordRange: [120, 150] });
  // Paragraphs alone are worth a 3, never a 4; a real 4 or 5 stays.
  assert.equal(out.areas.organisation.score, 3);
  const strong = validateWritingFeedback({ areas: areas(5), corrections: [] }, W3.text, { weekNumber: 3, wordRange: [120, 150] });
  assert.equal(strong.areas.organisation.score, 5);
  assert.equal(out.corrected, W3.text);
});

test('18 and 20: a correct text gets no edits, no notes and no length line', () => {
  for (const fixture of [W3, P1]) {
    const out = validateWritingFeedback({ areas: areas(5), corrections: [] }, fixture.text, { weekNumber: fixture.week });
    assert.deepEqual(out.allCorrections, []);
    assert.equal(out.closingNote, null);
  }
});

test('19: the week’s own linker is praised before a minor word', () => {
  const out = validateWritingFeedback({ areas: areas(5), corrections: [] }, W3.text, { weekNumber: 3, targetLinkers: ['in fact', 'apart from that'] });
  const strengths = Object.values(out.areas).map((area) => area.strength).join(' ');
  assert.match(strengths, /In fact|Apart from that/);
  assert.doesNotMatch(strengths, /“before”/i);
});

test('14: a greeting, a sign-off and a name are never sentences', () => {
  const text = 'Dear Sam,\n\nI like your column.\n\nBest wishes,\nAlex';
  const out = validateWritingFeedback({ areas: areas(5), corrections: [
    { original: 'Best wishes,\nAlex', corrected_sentence: 'Best wishes, Alex.', explanation: 'Use a full stop.', error_category: 'punctuation', severity: 'minor' },
  ] }, text, { weekNumber: 2 });
  assert.equal(out.corrected, text);
  assert.equal(out.closingNote, null);
});

test('22: Draft 2 counts every kept edit and never repeats a fixed one', () => {
  const first = collect(W1.text, [], { weekNumber: 1 }).accepted;
  const better = applyWritingEdits(W1.text, first).text;
  const second = better.replace('Eventually, I found', 'Eventually, I find');
  const progress = draftProgress(W1.text, second, first);
  assert.equal(progress.message, `You fixed ${first.length - 1} of ${first.length}. Still check: 'I find' → 'I found'.`);
  assert.equal(draftProgress(W1.text, better, first).fixed, first.length);
  const again = collect(second, [
    { original: 'I had never lived', corrected_sentence: 'I had not lived', explanation: 'Use not.', error_category: 'tense', severity: 'moderate' },
  ], { weekNumber: 1, settled: first.map((edit) => edit.corrected_sentence) });
  assert.deepEqual(again.accepted.map((edit) => edit.original), ['I find']);
});

test('23: American spelling is a British tip, not an error', () => {
  const text = 'I painted my apartment a new color. Then we watched a movie in the center.';
  const out = validateWritingFeedback({ areas: areas(5), corrections: [
    { original: 'a new color', corrected_sentence: 'a new colour', explanation: 'Use British spelling.', error_category: 'spelling', severity: 'minor' },
  ] }, text, { weekNumber: 4 });
  assert.deepEqual(out.allCorrections, []);
  assert.equal(out.corrected, text);
  assert.equal(out.areas.language.score, 5);
  assert.match(out.taskTips.join(' '), /In British English: .*flat.*colour.*film.*centre/);
});

test('12: the evaluation scores the learner route output and reports what it drops', () => {
  const run = (corrections) => validateWritingFeedback({ areas: areas(4), corrections }, W1.text, { weekNumber: 1, wordRange: [120, 150] });
  const score = scoreWriting(W1, run([]));
  assert.equal(score.found, 18);
  assert.deepEqual([score.untouched, score.protectedChanges, score.duplicates, score.paragraphsKept], [[], [], 0, true]);
  const nothing = scoreWriting(W1, { correctedAvailable: true, corrected: W1.text.replace(/\n\n/g, ' '), corrections: [], allCorrections: [], areas: areas(1) });
  assert.equal(nothing.found, 0);
  assert.ok(nothing.untouched.length >= 10);
  assert.equal(nothing.paragraphsKept, false);
  const table = writingTables([{ run: 1, trace: [{ dropped: { overlap: 2 } }], ...score }, { run: 2, id: 'W1', error: '429' }], 2);
  assert.match(table, /\| W1 \| 18\/18 \| error \(429\) \|/);
  assert.match(table, /overlap 2/);
});

test('12: the writing evaluation is a manual workflow run with the key from GitHub secrets', () => {
  const workflow = readFileSync('.github/workflows/real-model-eval.yml', 'utf8');
  assert.match(workflow, /writing_only:/);
  assert.match(workflow, /if: \$\{\{ inputs\.writing_only && !inputs\.providers \}\}\n\s+env:\n\s+GROQ_API_KEY: \$\{\{ secrets\.GROQ_API_KEY \}\}/);
  for (const file of ['run-writing.mjs', 'run.mjs']) {
    assert.match(readFileSync(`scripts/real-model-eval/${file}`, 'utf8'), /await proposeWritingFeedback\(client/, `${file} uses the route's own calls`);
  }
});

const pairs = (text, proposals) => collect(text, proposals).accepted;

test('1: a broken model pair never doubles a word or a "to"', () => {
  const text = 'We post fast. If we would think first, we make fewer mistakes. I was tired of sit all day.';
  const kept = pairs(text, [
    { original: 'If we would', corrected_sentence: 'If we think', explanation: 'Use the present after if.', error_category: 'conditional', severity: 'moderate' },
    { original: 'tired of', corrected_sentence: 'tired of to', explanation: 'The infinitive needs to.', error_category: 'other', severity: 'moderate' },
    { original: 'tired of sit', corrected_sentence: 'tired of sitting', explanation: 'Use -ing after of.', error_category: 'other', severity: 'moderate' },
  ]);
  const better = applyWritingEdits(text, kept).text;
  assert.doesNotMatch(better, /think think|of to/);
  assert.match(better, /tired of sitting/);
});

test('1: two changes on each side of a comma stay two pairs', () => {
  const text = 'Make a list. If you will buy only those things, you spend much less.';
  const kept = pairs(text, [{
    original: 'If you will buy only those things, you spend much less.', corrected_sentence: 'If you buy only those things, you will spend much less.',
    explanation: "Use the present in the 'if' clause and 'will' in the main clause.", error_category: 'conditional', severity: 'moderate',
  }]);
  assert.equal(kept.length, 2);
  assert.match(applyWritingEdits(text, kept).text, /If you buy only those things, you will spend much less\./);
});

test('3: a present -s repair inside a past story is made in the past', () => {
  const text = 'When we started running together, she always make me go out.';
  const [edit] = pairs(text, [{ original: 'always make me', corrected_sentence: 'always makes me', explanation: 'Add -s.', error_category: 'subject_verb', severity: 'moderate' }]);
  assert.equal(edit.corrected_sentence, 'always made');
  assert.match(edit.explanation, /past simple: made/);
  const [now] = pairs('Every day she make me go out.', [{ original: 'she make', corrected_sentence: 'she makes', explanation: 'Add -s.', error_category: 'subject_verb', severity: 'moderate' }]);
  assert.match(now.corrected_sentence, /makes$/);
});

test('7: each pair says enough on its own and its reason names the rule', () => {
  const show = (text, original, corrected_sentence, explanation = 'Check this part.') => pairs(text, [{ original, corrected_sentence, explanation, error_category: 'other', severity: 'moderate' }])[0];
  for (const [text, original, fixed, pair, reason] of [
    ['The food was nice. We avoid to shop late.', 'avoid to shop', 'avoid shopping', 'avoid to shop → avoid shopping', /After avoid, use the -ing form/],
    ['The staff made us to feel welcome.', 'made us to feel', 'made us feel', 'us to feel → us feel', /After make or let/],
    ['We need to collect informations about it.', 'informations', 'information', 'collect informations → collect information', /uncountable/],
    ['I buy less snacks now.', 'less snacks', 'fewer snacks', null, /fewer (?:with things you can count|before a plural noun)/],
  ]) {
    const edit = show(text, original, fixed, original === 'less snacks' ? 'Use fewer before a plural noun like snacks.' : undefined);
    if (pair) assert.ok(`${edit.original} → ${edit.corrected_sentence}`.endsWith(pair), `${edit.original} → ${edit.corrected_sentence}`);
    assert.match(edit.explanation, reason);
  }
});

test('19: the same words are never praised twice', () => {
  const area = (strength) => ({ strength });
  assert.deepEqual(orderedStrengths({
    language: area('You use “Since then” correctly.'), organisation: area('You use “Since then” to link your ideas.'),
    content: area('You mention “part of almost everything we do” in your answer.'),
    communicative_achievement: area('You address the reader with “Technology is part of almost everything”.'),
  }), ['You use “Since then” correctly.', 'You mention “part of almost everything we do” in your answer.']);
});

test('2: a British word stays British inside a larger fix', () => {
  const change = (text, original, corrected_sentence) => applyWritingEdits(text, pairs(text, [{ original, corrected_sentence, explanation: 'Use the -ing form after this verb.', error_category: 'other', severity: 'moderate' }])).text;
  assert.equal(change('Then they would practise to send emails.', 'practise to send', 'practice sending'), 'Then they would practise sending emails.');
  assert.doesNotMatch(change('My favourite colour are blue.', 'My favourite colour are blue', 'My favorite color is blue'), /favorite|color\b/);
});

test('20: a perfect text stays perfect when the model misreads half a sentence', () => {
  const fix = (original, corrected_sentence, explanation) => ({ original, corrected_sentence, explanation, error_category: 'sentence structure', severity: 'moderate' });
  const half = "because it's remarkably loud and disturbs the neighbours.";
  for (const proposal of [
    fix(half, 'It is remarkably loud and disturbs the neighbours.', "A sentence cannot begin with 'because' as a standalone clause."),
    fix(half, `**Because**${half.slice(7)}`, 'A sentence must start with a capital letter.'),
    fix(half, `Because${half.slice(7)}`, 'A sentence must start with a capital letter.'),
  ]) assert.deepEqual(pairs(W3.text, [proposal]), [], proposal.corrected_sentence);
  assert.deepEqual(pairs(P1.text, [fix('rather than instead of them', 'rather than them', "Leave out 'instead of'; it is redundant.")]), []);
});

test('1: a linking word can still be corrected, and bold marks never reach Better', () => {
  const better = (text, original, corrected_sentence) => applyWritingEdits(text, pairs(text, [{ original, corrected_sentence, explanation: 'Use this word after this verb or noun.', error_category: 'preposition', severity: 'moderate' }])).text;
  assert.equal(better('It depends of the weather.', 'depends of', 'depends **on**'), 'It depends on the weather.');
  assert.equal(better('I stayed because the rain.', 'because the rain', 'because of the rain'), 'I stayed because of the rain.');
});

test('1: a base verb after to or a modal never becomes a past form', () => {
  const change = (text, original, corrected_sentence) => pairs(text, [{ original, corrected_sentence, explanation: 'Use the past simple.', error_category: 'tense', severity: 'moderate' }]);
  assert.deepEqual(change('I used to walk to school.', 'walk', 'walked'), []);
  assert.deepEqual(change('I used to walk to school.', 'used to walk', 'used to walked'), []);
  assert.deepEqual(change('She could go home early.', 'could go', 'could went'), []);
  assert.equal(change('Yesterday we walk home.', 'we walk', 'we walked').length, 1);
});

test('4 and 20: refused proposals never hide the Better text of a perfect draft', () => {
  const fix = (original, corrected_sentence, error_category, explanation) => ({ original, corrected_sentence, error_category, explanation, severity: 'moderate' });
  const half = "because it's remarkably loud and disturbs the neighbours.";
  for (const [fixture, proposals] of [
    [W3, [
      fix('moving in this Saturday', 'moving in on this Saturday', 'preposition', "Use 'on' before a specific day."),
      fix(half, 'It is remarkably loud and disturbs the neighbours.', 'sentence fragment', "A sentence cannot begin with 'because' as a standalone clause."),
      fix(half, `**Because**${half.slice(7)}`, 'sentence structure', 'A sentence must start with a capital letter.'),
    ]],
    [P1, [
      fix('My family were delighted', 'My family was delighted', 'subject_verb', "Collective nouns like 'family' take a singular verb."),
      fix('rather than instead of them', 'rather than them', 'collocation', "Leave out 'instead of'; it is redundant."),
    ]],
  ]) for (const corrections of [...proposals.map((item) => [item]), proposals]) {
    const out = validateWritingFeedback({ areas: areas(5), corrections }, fixture.text, { weekNumber: fixture.week });
    const label = corrections.map((item) => item.corrected_sentence).join(' + ');
    assert.deepEqual(out.allCorrections, [], label);
    assert.equal(out.correctedAvailable, true, label);
    assert.equal(out.corrected, fixture.text.trim(), label);
  }
});

test('1 and 4: neighbouring edits never borrow the same word, so Better is always built', () => {
  const fix = (original, corrected_sentence) => ({ original, corrected_sentence, explanation: `Use ${corrected_sentence} here.`, error_category: 'tense', severity: 'moderate' });
  const apart = (text, edits) => {
    const sorted = [...edits].sort((a, b) => a.at - b.at);
    for (let i = 1; i < sorted.length; i += 1) assert.ok(sorted[i].at >= sorted[i - 1].end, `${sorted[i - 1].original} | ${sorted[i].original}`);
    assert.equal(applyWritingEdits(text, edits).complete, true);
  };
  const reason = 'Use which for things; the participle of build is built.';
  const kept = collect(F5.text, [{ ...fix('who was builded', 'which was built'), explanation: reason }], { weekNumber: 4 }).accepted;
  apart(F5.text, kept);
  const better = applyWritingEdits(F5.text, kept).text;
  assert.match(better, /the big cathedral, which was built in/);
  // Every pair of one-word fixes that stand one word apart, in every fixture.
  for (const { text, expected } of TASK44_FIXTURES) {
    apart(text, pairs(text, wholeSentenceRewrites({ text, expected })));
    apart(text, pairs(text, expected.map(({ wrong, accepted }) => fix(wrong, accepted[0]))));
  }
});

test('1: two alternative fixes for one phrase are never mixed', () => {
  const text = 'They have less time for speak with their friends.';
  const fix = (original, corrected_sentence) => ({ original, corrected_sentence, explanation: 'Use the correct verb form after time.', error_category: 'preposition', severity: 'moderate' });
  const proposals = [
    fix('for speak with their friends', 'to speak with their friends'),
    fix('less time for speak with their friends', 'less time for speaking with their friends'),
  ];
  for (const list of [proposals, [...proposals].reverse()]) {
    assert.match(applyWritingEdits(text, pairs(text, list)).text, /time (?:to speak|for speaking) with/);
  }
  // One proposal that makes both changes keeps both.
  const both = 'She depends of go there by car.';
  assert.equal(applyWritingEdits(both, pairs(both, [fix('depends of go there', 'depends on going there')])).text, 'She depends on going there by car.');
});
