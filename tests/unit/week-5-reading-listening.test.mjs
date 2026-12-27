// The Week 5 reading and listening: complete, still a draft, and never in the
// browser. The speaking and writing of Week 5 are not written yet. The grammar
// and the vocabulary have their own tests, week-5-grammar and week-5-vocabulary.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditWeekContent } from '../../scripts/check-week-content.mjs';
import { BROWSER_CONTENT } from '../../scripts/build-browser-content.mjs';
import { listeningSupport } from '../../lib/curriculum/content/listening-support.mjs';
import { readingSupport } from '../../lib/curriculum/content/reading-support.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { inputFeedback } from '../../lib/curriculum/input-feedback.mjs';
import { markInputAnswer, projectInputQuestions } from '../../lib/curriculum/input-marking.mjs';
import { containsPrivateField, markReadingGloss, projectReadingSupport } from '../../lib/curriculum/reading-support.mjs';
import { projectSupport } from '../../lib/curriculum/listening-support.mjs';
import { canViewWeek, getWeekContentStatus, isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const FOLDER = 'supabase-b1-b2/content/curriculum';
const byWeek = (list) => list.find((entry) => entry.week === 5);
const reasons = json('lib/curriculum/input-reasons.json');
const reasonOf = (id) => reasons.items.find((item) => item.id === id);
const wordsIn = (text) => text.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;

const reading = byWeek(weekDetails.reading.weeks);
const listening = byWeek(weekDetails.listening.weeks);
const SKILLS = [
  { skill: 'reading', letter: 'R', source: reading.text, questions: reading.questions, support: byWeek(readingSupport.weeks) },
  { skill: 'listening', letter: 'L', source: listening.script, questions: listening.questions, support: byWeek(listeningSupport.weeks) },
];
/** The right answer as the learner gives it: the note after True or False is not part of it. */
const answerOf = (item) => (item.options.length && !item.options.includes(item.key) ? /^(True|False) \(/.exec(item.key)[1] : item.key);

// The 15 cards of docs/plans/week-5-plan.md, section 3. Their deck comes later.
const CARDS = ['password', 'delete', 'install', 'virus', 'attach', 'scam', 'trick', 'warn', 'convince', 'log in', 'click on a link', 'switch off', 'run out of', 'get rid of', 'turn out'];

test('the texts have the agreed length, counting only what learners read or hear', () => {
  // Not the title, or the lines with a name and a time.
  const posts = reading.text.split('\n').slice(1).filter((line) => !/^\w+ \(.*[ap]\.m\.\)$/.test(line));
  assert.equal(wordsIn(posts.join('\n')), 290);
  assert.equal(byWeek(readingSupport.weeks).wordCount, 290);
  const lines = listening.script.split('\n\n');
  assert.ok(lines.every((line) => /^(?:Kirsty|Gareth|Denise): /.test(line)), 'every line has its speaker');
  assert.equal(wordsIn(lines.map((line) => line.replace(/^\w+: /, '')).join('\n')), 346);
});

test('each text has 10 questions, in order, with 2 language questions and one True or False', () => {
  for (const { letter, questions } of SKILLS) {
    assert.deepEqual(questions.map((item) => item.id), ['G1', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'I1', 'X1', 'X2'].map((id) => `${letter}5-${id}`));
    assert.deepEqual(questions.map((item) => item.step), ['Gist', ...Array(6).fill('Detail'), 'Attitude', 'Language', 'Language']);
    assert.equal(questions.filter((item) => item.options[0] === 'True').length, 1);
  }
  // Not always False, so a learner cannot guess.
  assert.deepEqual(SKILLS.map(({ questions }) => answerOf(questions.find((item) => item.options[0] === 'True'))), ['True', 'False']);
});

test('every question has a reason and an exact quote, and its file entry matches', () => {
  for (const { skill, source, questions } of SKILLS) for (const item of questions) {
    const entry = reasonOf(item.id);
    assert.deepEqual([entry.week, entry.skill, entry.question, entry.key], [5, skill, item.question, item.key]);
    assert.ok(source.includes(entry.sourceLine), `${item.id}: the quote is in the text`);
    assert.ok(wordsIn(entry.reason) >= 8 && wordsIn(entry.reason) <= 25, `${item.id}: ${wordsIn(entry.reason)} words`);
  }
});

test('the content check finds nothing missing in the reading and listening', () => {
  // The check looks inside a week only when its grammar and words exist, so an
  // empty week with the planned cards stands in for them here.
  const audit = auditWeekContent({
    syllabus: { weeks: [{ number: 5 }] },
    statuses: { weeks: [{ week: 5, status: 'draft' }] },
    details: { ...weekDetails, weeks: [{ number: 5, vocabulary: { core: CARDS.map((target) => ({ target })), collocations: [], optional: [] } }] },
    vocabulary: { weeks: [{ week: 5 }] },
    reading: readingSupport,
    listening: listeningSupport,
    inputReasons: reasons,
    inputDetailReview: json('lib/curriculum/input-detail-review.json'),
  });
  const mine = audit.missing.filter(({ section }) => /reading|listening|Gist|text-dependent|rule 2\.[12]/i.test(section));
  assert.deepEqual(mine, []);
  assert.ok(audit.missing.some(({ section }) => section === 'grammar sayIt'), 'the check did look inside the week');
});

test('each text has its before and after tasks, explained words and four word checks', () => {
  for (const { source, support } of SKILLS) {
    const lower = source.toLowerCase();
    assert.equal(support.glosses.length, 6);
    assert.equal(support.glossCheck.length, 4);
    for (const { tap } of support.glosses) assert.ok(lower.includes(tap.toLowerCase()), `"${tap}" is in the text`);
    for (const entry of support.cardWords) assert.ok(lower.includes((entry.text ?? entry).toLowerCase()), `"${entry.text ?? entry}" is in the text`);
    assert.ok(support.before && support.after);
  }
  // The false friend is in the key word's note and the word check, not in the translation.
  const { glosses, keyWords, glossCheck } = byWeek(readingSupport.weeks);
  assert.equal(glosses.find(({ tap }) => tap === 'embarrassed').es, 'avergonzado/a');
  assert.match(keyWords.find(({ word }) => word === 'embarrassed').note, /embarazada/);
  assert.match(glossCheck.find(({ target }) => target === 'embarrassed').feedback, /embarazada/);
});

test('right answers are marked right, and every other option wrong', () => {
  for (const { questions } of SKILLS) for (const item of questions) {
    assert.equal(markInputAnswer(item, answerOf(item)).correct, true, item.id);
    for (const option of item.options) assert.equal(markInputAnswer(item, option).correct, option === answerOf(item), `${item.id}: ${option}`);
  }
  for (const content of [readingSupport, listeningSupport]) byWeek(content.weeks).glossCheck.forEach(({ answerIndex, options }, index) => {
    options.forEach((option, place) => assert.equal(markReadingGloss(content, 5, `gloss-5-${index + 1}`, option).correct, place === answerIndex, option));
  });
});

test('typed answers: capital letters, a full stop and "a trick" are accepted; the first wrong try is not final', () => {
  const find = (id) => SKILLS.flatMap(({ questions }) => questions).find((item) => item.id === id);
  for (const answer of ['trick', 'Trick', 'TRICK.', 'trick.', 'a trick', 'A trick.', ' a  trick ']) assert.equal(markInputAnswer(find('R5-X2'), answer).correct, true, answer);
  for (const answer of ['scam', 'tricks me', 'message']) assert.equal(markInputAnswer(find('R5-X2'), answer).correct, false, answer);
  for (const answer of ['be wondering', 'Be wondering.']) assert.equal(markInputAnswer(find('L5-X2'), answer).correct, true, answer);
  for (const answer of ['wondering', 'to be wondering', 'be wonder']) assert.equal(markInputAnswer(find('L5-X2'), answer).correct, false, answer);
  const tryAgain = (item, answer, tries) => inputFeedback({ item, marked: markInputAnswer(item, answer), answer, tries });
  assert.equal(tryAgain(find('R5-X2'), 'scam', 1).retry, true);
  assert.equal(tryAgain(find('R5-X2'), 'scam', 2).retry, false);
  assert.equal(tryAgain(find('R5-D4'), 'delete the message', 1).retry, false, 'a choice is final on the first check');
});

test('no web address, and Weeks 1–4 come from their own files, unchanged', () => {
  const second = ['weeks-05-08-details', 'reading-support-weeks-05-08', 'listening-support-weeks-05-08'].map((file) => json(`${FOLDER}/${file}.json`));
  assert.doesNotMatch(JSON.stringify(second), /https?:|www\.|\.(?:com|co|org|net|uk|es|info)\b/i);
  const early = (list) => list.filter((entry) => (entry.week ?? entry.number) <= 4);
  const details = json(`${FOLDER}/weeks-01-04-details.json`);
  assert.deepEqual(early(weekDetails.weeks), details.weeks);
  assert.deepEqual(Object.keys(weekDetails.weeks.find((week) => week.number === 5)), ['number', 'grammar', 'vocabulary', 'linkers'], 'Week 5 has no speaking or writing yet');
  for (const skill of ['reading', 'listening']) assert.deepEqual(early(weekDetails[skill].weeks), details[skill].weeks);
  assert.deepEqual(early(readingSupport.weeks), json(`${FOLDER}/reading-support-weeks-01-04.json`).weeks);
  assert.deepEqual(early(listeningSupport.weeks), json(`${FOLDER}/listening-support-weeks-01-04.json`).weeks);
});

// ---------------------------------------------------------- draft and browser

test('Week 5 is a draft: learners cannot see it, and the answer check is closed', async () => {
  assert.equal(getWeekContentStatus(5), 'draft');
  assert.equal(isLearnerVisibleWeek(5), false);
  assert.equal(canViewWeek(5, 'learner'), false);
  assert.equal(canViewWeek(5, null), false);
  // A learner who has finished Week 4 has 5 as the stored week.
  const query = new Proxy({}, { get: (_, method) => (method === 'then' ? (resolve) => resolve({ data: { current_week: 5, placement_result: null, role: 'learner' }, error: null }) : () => query) });
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'someone' } }, error: null }) }, from: () => query };
  for (const [route, bodies] of [
    ['input/mark', [{ skill: 'reading', itemId: 'R5-D4', id: 'R5-D4', answer: 'contact the shop' }, { skill: 'listening', itemId: 'L5-X2', id: 'L5-X2', answer: 'be wondering' }]],
    ['reading/gloss', [{ itemId: 'gloss-5-1', id: 'gloss-5-1', answer: 'pregnant' }]],
  ]) {
    const { POST } = await loadAppModule(`src/app/api/week/${route}/route.ts`, {
      'next/server': { NextResponse: Response },
      '@/utils/supabase/server': { createServerSupabase: async () => client },
      '@/utils/supabase/admin': { createAdminSupabase: () => client },
    });
    for (const body of bodies) {
      const response = await POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ week: 5, ...body }) }));
      assert.deepEqual([response.status, await response.json()], [403, { error: 'This week is not open yet.' }], route);
    }
  }
});

test('no file that a browser component loads holds a Week 5 text, question or answer', () => {
  const week5 = [
    ...[reading.text, listening.script].flatMap((text) => text.split(/\n+|(?<=[.!?]) /)),
    ...SKILLS.flatMap(({ questions, support }) => [
      ...questions.flatMap((item) => [item.question, ...item.options, item.key, reasonOf(item.id).reason, reasonOf(item.id).sourceLine]),
      ...support.glossCheck.flatMap((item) => [item.stem, ...item.options, item.feedback]),
      ...support.wordsToKnow.map((word) => word.meaning), ...support.glosses.map((gloss) => gloss.meaning), support.before, support.after,
    ]),
  // "It must be a scam." is also an example in the grammar checker, so finding it does not show a leak.
  ].filter((text) => wordsIn(text) >= 4 && text !== 'It must be a scam.');
  assert.ok(week5.length > 100, `${week5.length} texts`);
  const files = new Set(browserComponents());
  for (const file of files) for (const next of imports(file)) files.add(next);
  assert.ok(files.size > 50, `${files.size} browser files`);
  for (const file of files) {
    assert.doesNotMatch(String(file), /weeks-05-08|input-reasons|input-detail-review/);
    const code = readFileSync(file, 'utf8').replace(/\\(['"])/g, '$1');
    assert.deepEqual(week5.filter((text) => code.includes(text)), [], String(file));
  }
  for (const [file, build] of Object.entries(BROWSER_CONTENT)) {
    const built = JSON.stringify(build()).replace(/\\(['"])/g, '$1');
    assert.deepEqual(week5.filter((text) => built.includes(text)), [], file);
  }
});

test('what a page may get before the answers holds no answer, feedback or script', () => {
  const before = {
    reading: projectReadingSupport(readingSupport, 5, { text: reading.text }),
    listening: projectSupport(listeningSupport, 5, {}),
    questions: SKILLS.flatMap(({ questions }) => projectInputQuestions(questions)),
  };
  assert.equal(containsPrivateField(before), false);
  assert.ok(!JSON.stringify(before.questions).includes('accepted'));
  // The marked text is the same text, with every word to know and explained word found.
  assert.equal(before.reading.text.map((part) => part.text).join(''), reading.text);
  assert.ok(before.reading.wordsToKnow.every(({ term }) => before.reading.text.some((part) => part.known && part.text.toLowerCase() === term)));
});
