// Week 5 reading and listening: complete, correct, and still closed to learners.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditWeekContent } from '../../scripts/check-week-content.mjs';
import { BROWSER_CONTENT } from '../../scripts/build-browser-content.mjs';
import { glossOverlapIssues, wordsToKnowCardIssues } from '../../lib/curriculum/content-rules.mjs';
import { listeningSupport } from '../../lib/curriculum/content/listening-support.mjs';
import { readingSupport } from '../../lib/curriculum/content/reading-support.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { choiceFeedbackLines } from '../../lib/curriculum/input-choice-feedback.mjs';
import { inputFeedback } from '../../lib/curriculum/input-feedback.mjs';
import { markInputAnswer, projectInputQuestions } from '../../lib/curriculum/input-marking.mjs';
import { projectSupport } from '../../lib/curriculum/listening-support.mjs';
import { projectReadingSupport } from '../../lib/curriculum/reading-support.mjs';
import { canViewWeek, isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const json = (file) => JSON.parse(read(file));
const FOLDER = 'supabase-b1-b2/content/curriculum';
const reasons = json('lib/curriculum/input-reasons.json');
const reviews = json('lib/curriculum/input-detail-review.json');
const ofWeek5 = (list) => list.find((entry) => entry.week === 5);
const WEEK = {
  reading: { task: ofWeek5(weekDetails.reading.weeks), support: ofWeek5(readingSupport.weeks) },
  listening: { task: ofWeek5(weekDetails.listening.weeks), support: ofWeek5(listeningSupport.weeks) },
};
const SKILLS = Object.keys(WEEK);
const question = (id) => SKILLS.flatMap((skill) => WEEK[skill].task.questions).find((item) => item.id === id);
const words = (text) => text.split(/\s+/).filter(Boolean).length;
/** The 15 cards of the Week 5 plan. They are not in the course files yet. */
const CARDS = ['password', 'delete', 'install', 'virus', 'attach', 'scam', 'trick', 'warn', 'convince', 'log in',
  'click on a link', 'switch off', 'run out of', 'get rid of', 'turn out'];

// ------------------------------------------------------------------- complete

test('each text has the planned length, without names and times', () => {
  const post = /^\w+ \([^)]*[ap]\.m\.\)$/;
  const lines = WEEK.reading.task.text.split('\n').slice(1).filter((line) => line && !post.test(line));
  assert.equal(lines.length, 5, 'one post, three replies and one last post');
  const count = words(lines.join(' '));
  assert.ok(count >= 270 && count <= 300, `reading: ${count} words`);
  assert.equal(WEEK.reading.support.wordCount, count);
  const turns = WEEK.listening.task.script.split('\n\n');
  assert.deepEqual([...new Set(turns.map((turn) => /^(\w+): /.exec(turn)?.[1]))], ['Kirsty', 'Gareth', 'Denise'], 'every line has its speaker');
  const spoken = words(turns.map((turn) => turn.replace(/^\w+: /, '')).join(' '));
  assert.ok(spoken >= 310 && spoken <= 360, `listening: ${spoken} words`);
});

test('each text has 1 gist, 6 detail, 1 attitude and 2 language questions, in the usual IDs', () => {
  for (const skill of SKILLS) {
    const { questions } = WEEK[skill].task;
    assert.deepEqual(questions.map((item) => item.step), ['Gist', ...Array(6).fill('Detail'), 'Attitude', 'Language', 'Language']);
    const letter = skill === 'reading' ? 'R' : 'L';
    assert.deepEqual(questions.map((item) => item.id), ['G1', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'I1', 'X1', 'X2'].map((id) => `${letter}5-${id}`));
    assert.equal(questions.filter((item) => item.options.length === 0).length, 1, 'one typed answer');
  }
});

test('the content check finds nothing missing in the Week 5 reading and listening', () => {
  // The check stops at a week with no grammar or vocabulary yet, so it gets an
  // empty one here. Only the reading and listening findings count.
  const audit = auditWeekContent({
    syllabus: { weeks: [{ number: 5 }] },
    statuses: { weeks: [{ week: 5, status: 'draft' }] },
    details: { ...weekDetails, weeks: [{ number: 5, grammar: { practice: { items: [] } }, vocabulary: { core: CARDS.map((target) => ({ target })) } }] },
    vocabulary: { weeks: [{ week: 5 }] },
    reading: readingSupport, listening: listeningSupport, inputReasons: reasons, inputDetailReview: reviews,
  });
  const about = ({ section }) => /reading|listening|Gist|text-dependent|content rule 2\.[12]/i.test(section);
  assert.deepEqual(audit.missing.filter(about), []);
  assert.deepEqual(audit.errors, []);
  assert.ok(audit.missing.some(({ section }) => section === 'grammar sayIt'), 'the check did run');
});

test('words to know, explained words and card words do not repeat each other', () => {
  const week = { week: 5, detail: { vocabulary: { core: CARDS.map((target) => ({ target })) } }, reading: WEEK.reading.support, listening: WEEK.listening.support };
  assert.deepEqual([...glossOverlapIssues(week), ...wordsToKnowCardIssues(week)], []);
  for (const skill of SKILLS) {
    const { support } = WEEK[skill];
    assert.equal(support.glosses.length, 6);
    assert.equal(support.glossCheck.length, 4);
  }
});

test('every explained word and card word is marked in its text, and the text stays the same', () => {
  const { text } = WEEK.reading.task;
  const { script } = WEEK.listening.task;
  const reading = projectReadingSupport(readingSupport, 5, { text }).text;
  const listening = projectSupport(listeningSupport, 5, { script }).transcript;
  assert.equal(reading.map((part) => part.text).join(''), text);
  assert.equal(listening.map((part) => part.text).join(''), script);
  for (const [parts, support, card] of [[reading, WEEK.reading.support, (entry) => entry.text], [listening, WEEK.listening.support, (entry) => entry]]) {
    for (const { tap } of support.glosses) assert.ok(parts.some((part) => part.gloss === tap), tap);
    for (const entry of support.cardWords) assert.ok(parts.some((part) => part.card === card(entry)), card(entry));
  }
});

// -------------------------------------------------------- the teacher's changes

test('questions, options and reasons call the message on Nuria\'s phone "the message"', () => {
  const list = reasons.items.filter((item) => item.week === 5 && item.skill === 'reading');
  const shown = [...WEEK.reading.task.questions.flatMap((item) => [item.question, ...item.options]), ...list.map((item) => item.reason)];
  assert.equal(shown.length, 10 + 26 + 10);
  assert.deepEqual(shown.filter((line) => /\btexts?\b/i.test(line)), []);
  assert.ok(WEEK.reading.support.glosses.some((gloss) => gloss.tap === 'text'), '"text" is still an explained word');
});

test('L5-D5 has no option that is partly true', () => {
  assert.deepEqual([...question('L5-D5').options].sort(), [
    "Her neighbour's phone was connected to her speaker.", 'She was having a birthday party.', 'Someone had set a timer on her speaker.',
  ]);
  assert.match(reasons.items.find((item) => item.id === 'L5-D5').reason, /timer was Kirsty's idea about Gareth's speaker/);
});

test('typed answers: "a trick" is right too, and capitals or a full stop never matter', () => {
  const right = (id, answers) => { for (const answer of answers) assert.equal(markInputAnswer(question(id), answer).correct, true, `${id}: ${answer}`); };
  const wrong = (id, answers) => { for (const answer of answers) assert.equal(markInputAnswer(question(id), answer).correct, false, `${id}: ${answer}`); };
  right('R5-X2', ['trick', 'Trick', 'TRICK.', 'trick.', 'a trick', 'A trick', 'A Trick.', ' a  trick ']);
  wrong('R5-X2', ['scam', 'the word', 'today', 'warned']);
  right('L5-X2', ['be wondering', 'Be wondering', 'BE WONDERING.', 'be wondering.']);
  wrong('L5-X2', ['wonder', 'be wonder', 'to be wondering', 'wondering']);
});

// --------------------------------------------------------- marking and feedback

test('one right option for every choice, and the feedback shows the reason and one quote', () => {
  for (const skill of SKILLS) for (const item of WEEK[skill].task.questions) {
    const authored = reasons.items.find((entry) => entry.id === item.id);
    assert.deepEqual([authored.week, authored.skill, authored.question], [5, skill, item.question], item.id);
    if (item.options.length) assert.equal(item.options.filter((option) => markInputAnswer(item, option).correct).length, 1, item.id);
    const marked = inputFeedback({ item, marked: { correct: true, reason: null }, answer: '', tries: 1, authoredReason: authored.reason, sourceLine: authored.sourceLine });
    const shown = choiceFeedbackLines(marked);
    assert.equal(shown.length, 2, item.id);
    assert.equal(shown[0], authored.reason, 'the reason is shown as the teacher wrote it');
    assert.equal(shown[1].toLowerCase(), `“${authored.sourceLine.toLowerCase()}”`);
  }
});

test('one True and one False, so a learner cannot guess from the pattern', () => {
  const keys = SKILLS.flatMap((skill) => WEEK[skill].task.questions).filter((item) => item.options[0] === 'True').map((item) => /^\w+/.exec(item.key)[0]);
  assert.deepEqual(keys.sort(), ['False', 'True']);
});

test('the page gets no answer, no reason and no accepted answer', () => {
  for (const skill of SKILLS) for (const shown of projectInputQuestions(WEEK[skill].task.questions)) {
    assert.deepEqual(Object.keys(shown).sort(), ['id', 'options', 'question']);
  }
});

// --------------------------------------------------------------------- closed

// The pull request that opens Week 5 changes this test on purpose.
test('Week 5 is still draft: learners cannot see it, teachers can', () => {
  assert.equal(json(`${FOLDER}/week-content-status.json`).weeks.find((row) => row.week === 5).status, 'draft');
  assert.equal(isLearnerVisibleWeek(5), false);
  assert.equal(canViewWeek('learner', 5), false);
  assert.equal(canViewWeek('teacher', 5), true);
});

for (const [route, body] of [
  ['input/mark', { skill: 'reading', id: 'R5-X2', answer: 'trick' }],
  ['input/mark', { skill: 'listening', id: 'L5-X2', answer: 'be wondering' }],
  ['input', { skill: 'reading' }],
  ['reading/gloss', { itemId: 'gloss-5-1', answer: 'pregnant' }],
  ['listening/gloss', { itemId: 'gloss-5-1', answer: 'gave him my bike' }],
]) {
  test(`${route} (${body.skill ?? 'words'}): a learner who has reached Week 5 gets no answer from it`, async () => {
    const query = new Proxy({}, { get: (_, method) => (method === 'then'
      ? (resolve) => resolve({ data: { current_week: 5, placement_result: null, role: 'learner' }, error: null }) : () => query) });
    const client = { auth: { getUser: async () => ({ data: { user: { id: 'someone' } }, error: null }) }, from: () => query };
    const { POST } = await loadAppModule(`src/app/api/week/${route}/route.ts`, {
      'next/server': { NextResponse: Response },
      '@/utils/supabase/server': { createServerSupabase: async () => client },
      '@/utils/supabase/admin': { createAdminSupabase: () => client },
    });
    const response = await POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ week: 5, ...body }) }));
    assert.deepEqual([response.status, await response.json()], [403, { error: 'This week is not open yet.' }]);
  });
}

/** Every text of Week 5, with the lines of the two long texts one by one. */
function texts(value) {
  if (typeof value === 'string') return value.split('\n');
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];
}

test('no text or answer of Week 5 is in a file that the browser loads', () => {
  // After a build, draft-week-bundle.test.mjs looks in the built scripts too.
  const files = new Set(browserComponents());
  for (const file of files) for (const next of imports(file)) files.add(next);
  const sources = [...files].map((file) => readFileSync(file, 'utf8')).concat(Object.values(BROWSER_CONTENT).map((build) => JSON.stringify(build())));
  assert.ok(sources.length > 50, 'the browser files were found');
  const mine = [WEEK, reasons.items.filter((item) => item.week === 5)].flatMap(texts).filter((text) => words(text) >= 4 && text !== 'approved by the teacher');
  assert.ok(mine.length > 150, `${mine.length} texts of Week 5`);
  assert.deepEqual([...new Set(mine)].filter((text) => sources.some((source) => source.includes(text) || source.includes(JSON.stringify(text).slice(1, -1)))), []);
});

test('Weeks 1–4 are exactly their own files, with Week 5 loaded beside them', () => {
  const early = (list) => list.filter((entry) => entry.week <= 4);
  const details = json(`${FOLDER}/weeks-01-04-details.json`);
  assert.deepEqual(weekDetails.weeks, details.weeks);
  assert.deepEqual(early(weekDetails.reading.weeks), details.reading.weeks);
  assert.deepEqual(early(weekDetails.listening.weeks), details.listening.weeks);
  assert.deepEqual(early(readingSupport.weeks), json(`${FOLDER}/reading-support-weeks-01-04.json`).weeks);
  assert.deepEqual(early(listeningSupport.weeks), json(`${FOLDER}/listening-support-weeks-01-04.json`).weeks);
  assert.equal(early(reasons.items).length, 80, 'reasons for 80 questions');
  assert.equal(early(reviews.items).length, 48, 'reviews of 48 detail questions');
});
