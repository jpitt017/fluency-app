import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UPDATE_PASSWORD_PATH } from '../../lib/auth/email-links.mjs';
import { weeklyWritingState } from '../../lib/curriculum/week-done.mjs';
import { addTeacherActivity, finishedWeeks, lastActiveText, weeksFinishedText } from '../../lib/b1b2/teacher-activity.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('1: the Terms say the pilot is free, and every other section stays', () => {
  const terms = read('src/app/terms/page.tsx');
  assert.match(terms, /Fluency Studio is free during the pilot\. There is no payment\./);
  assert.doesNotMatch(terms, /Stripe|subscription|membership|billing|billed/i);
  for (const heading of ['1. Agreement to Terms', '2. Free Pilot', '3. AI-Generated Content &amp; Limitations', '4. User Conduct']) {
    assert.ok(terms.includes(heading), heading);
  }
  assert.match(terms, /<strong>Adults only:<\/strong>/);
});

const privacy = read('src/app/privacy/page.tsx');

test('2: Privacy says how the 18+ confirmation really works in the pilot', () => {
  assert.match(privacy, /we make your account for you\. Before you get pilot access, your teacher confirms that you are 18 or over\./);
  assert.match(privacy, /a message asks you to confirm that you are 18 or over, and we save the date/);
  assert.doesNotMatch(privacy, /When you sign up, you confirm/);
  // What the page promises is what the code does: the age check is saved before access is given.
  const route = read('src/app/api/teacher/pilot/route.ts');
  assert.ok(route.indexOf('teacherAdultConfirmationMetadata(user.id)') < route.indexOf("rpc('teacher_set_pilot'"));
  assert.match(read('lib/auth/adult-confirmation.mjs'), /adult_confirmed_by: teacherId/);
});

test('2: Privacy repeats only what Groq says about Zero Data Retention', () => {
  assert.match(privacy, /&ldquo;Zero Data Retention&rdquo; setting has been on for our account since 24 December 2026/);
  assert.match(privacy, /Groq says that, with this setting on, it does not keep the text or audio we send/);
  assert.match(privacy, /Groq still keeps information about how much we use its service/);
  assert.match(privacy, /it may have to keep data if the law says so/);
  assert.doesNotMatch(privacy, /Groq (?:never|will never)/);
});

test('2: Privacy says Stripe is not used, in sections 2, 3 and 5', () => {
  const section = (from, to) => privacy.slice(privacy.indexOf(from), to ? privacy.indexOf(to) : undefined);
  assert.match(section('2. How We Use', '3. Sub-Processors'), /we do not use Stripe during the pilot/);
  assert.match(section('3. Sub-Processors', 'Speech recordings and'), /<strong>Stripe:<\/strong> Not used during the pilot/);
  assert.match(section('5. Your EU'), /Stripe is not used during the pilot/);
  assert.equal(privacy.match(/Stripe/g).length, 3, 'every mention is one of these');
  assert.doesNotMatch(privacy, /billing|active Stripe/i);
});

test('2: Privacy has the right to complain and the private backups, with no invented period or legal reason', () => {
  assert.match(privacy, /complain to a data protection authority\. In Spain, this is the Agencia Española de Protección de Datos \(AEPD\)/);
  assert.match(privacy, /href="https:\/\/www\.aepd\.es"/);
  const backups = privacy.slice(privacy.indexOf('<strong>Private backups:</strong>')).split('</li>')[0];
  assert.match(backups, /may also keep private backups of the app&apos;s data for safety/);
  assert.doesNotMatch(backups, /\d|days|weeks|months|year/);
  assert.doesNotMatch(privacy, /legal basis|legitimate interest|lawful basis/i);
});

test('3: a signed-in learner has a "Change my password" link that opens the form', () => {
  assert.match(
    read('components/b1b2/AppHeader.tsx'),
    /\{summary\.signedIn && \(\s*<Link href=\{UPDATE_PASSWORD_PATH\}[^>]*>\s*Change my password\s*<\/Link>/,
  );
  assert.equal(UPDATE_PASSWORD_PATH, '/login?mode=update-password');
  // The login page sends signed-in people away, except to this form.
  assert.match(read('src/app/login/page.tsx'), /viewer\.signedIn && params\.mode !== 'update-password'/);
  assert.match(read('src/app/login/LoginForm.tsx'), /supabase\.auth\.updateUser\(\{ password \}\)/);
});

/** A tiny stand-in for the database client: filters, order, limit and range. */
function fakeAdmin(tables, failing = []) {
  const calls = [];
  return {
    calls,
    from(table) {
      calls.push(table);
      let rows = [...(tables[table] ?? [])];
      const result = () => (failing.includes(table) ? { data: null, error: { message: 'offline' } } : { data: rows, error: null });
      const query = {
        select: () => query,
        in: (column, values) => { rows = rows.filter((row) => values.includes(row[column])); return query; },
        eq: (column, value) => { rows = rows.filter((row) => row[column] === value); return query; },
        not: (column) => { rows = rows.filter((row) => row[column] != null); return query; },
        order: (column, options) => { if (options?.ascending === false) rows.sort((a, b) => String(b[column]).localeCompare(String(a[column]))); return query; },
        limit: (count) => { rows = rows.slice(0, count); return query; },
        range: (from, to) => { rows = rows.slice(from, to + 1); return query; },
        then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
      };
      return query;
    },
  };
}

test('4: a week is finished with speaking, writing, and reading or listening, in any of the 32 weeks', () => {
  assert.deepEqual(finishedWeeks({ speaking: [32, 1, 2, 3, 1], writing: [1, 2, 32], input: [1, 3, 32, 32] }), [1, 32]);
  assert.deepEqual(finishedWeeks({ speaking: [33], writing: [33], input: [33] }), []);
});

const minimum = () => 120;
const LONG_ENOUGH = 'word '.repeat(60);

test('4: the teacher page gets the newest day and the finished weeks of each learner', async () => {
  const admin = fakeAdmin({
    // 23:30 in London on 23 December is already 24 December in Madrid.
    week_grammar_attempts: [{ user_id: 'a', created_at: '2026-12-23T23:30:00Z' }, { user_id: 'a', created_at: '2026-12-01T10:00:00Z' }],
    week_output_submissions: [
      { user_id: 'a', week_number: 1, skill: 'speaking' }, { user_id: 'a', week_number: 17, skill: 'speaking' },
      { user_id: 'b', week_number: 1, skill: 'speaking' }, { user_id: 'b', week_number: 1, skill: 'writing' },
    ],
    writing_submissions: [
      { id: '1', user_id: 'a', week_number: 1, body: LONG_ENOUGH, status: 'evaluated', created_at: '2026-12-02T10:00:00Z' },
      { id: '2', user_id: 'a', week_number: 17, body: LONG_ENOUGH, status: 'evaluated', created_at: '2026-12-03T10:00:00Z' },
      { id: '3', user_id: 'b', week_number: 1, status: 'draft', created_at: '2026-12-04T10:00:00Z' },
    ],
    week_input_submissions: [
      { user_id: 'a', week_number: 1, skill: 'reading' }, { user_id: 'a', week_number: 17, skill: 'listening' },
      { user_id: 'b', week_number: 1, skill: 'reading' },
    ],
  });
  const [a, b, c] = await addTeacherActivity(admin, [
    { user_id: 'a', last_active_on: '2026-12-20' }, { user_id: 'b', last_active_on: '2026-12-22' }, { user_id: 'c', last_active_on: null },
  ], minimum);
  assert.equal(a.last_active_day, '2026-12-24');
  assert.deepEqual(a.weeks_finished, [1, 17]);
  assert.equal(b.last_active_day, '2026-12-22', 'the profile date still counts');
  assert.deepEqual(b.weeks_finished, [], 'a writing marker with no checked text is not a finished task');
  assert.equal(c.last_active_day, null);
});

test('4: a weekly text counts for the teacher exactly when it counts for the learner, in all 32 weeks', async () => {
  const all = Array.from({ length: 32 }, (_, index) => index + 1);
  // Every week has its own minimum here, so a fixed number would fail.
  const minWordsFor = (week) => 100 + week;
  const needed = (week) => Math.ceil(minWordsFor(week) / 2);
  const text = (user_id, week, words) => ({ id: `${user_id}${week}`, user_id, week_number: week, body: 'word '.repeat(words), status: 'evaluated', created_at: '2026-12-25T10:00:00Z' });
  const users = ['enough', 'short', 'before', 'marker'];
  const writing_submissions = all.flatMap((week) => [text('enough', week, needed(week)), text('short', week, needed(week) - 1), text('before', week, 5)]);
  const marks = all.flatMap((week) => ['before', 'marker'].map((user_id) => ({ user_id, week_number: week, skill: 'writing' })));
  const admin = fakeAdmin({
    writing_submissions,
    week_output_submissions: [...marks, ...users.flatMap((user_id) => all.map((week) => ({ user_id, week_number: week, skill: 'speaking' })))],
    week_input_submissions: users.flatMap((user_id) => all.map((week) => ({ user_id, week_number: week, skill: 'reading' }))),
  });
  const seen = Object.fromEntries((await addTeacherActivity(admin, users.map((user_id) => ({ user_id })), minWordsFor))
    .map((learner) => [learner.user_id, learner]));
  assert.deepEqual(seen.enough.weeks_finished, all, 'half of the minimum counts');
  assert.deepEqual(seen.short.weeks_finished, [], 'one word fewer does not');
  assert.deepEqual(seen.before.weeks_finished, all, 'a short text marked done before the rule stays done');
  assert.deepEqual(seen.marker.weeks_finished, [], 'a marker with no text is still not work');
  // The same answers as the learner's own page.
  for (const user_id of users) for (const week of all) {
    const learnerSees = weeklyWritingState(writing_submissions.filter((row) => row.user_id === user_id), week, {
      minWords: minWordsFor(week), marked: marks.some((row) => row.user_id === user_id && row.week_number === week),
    }).done;
    assert.equal(seen[user_id].weeks_finished.includes(week), learnerSees, `${user_id}, week ${week}`);
  }
  assert.doesNotMatch(JSON.stringify(seen), /word/, 'the text itself never reaches the page');
  assert.match(read('src/app/teacher/page.tsx'), /addTeacherActivity\(createAdminSupabase\(\), learners, weeklyWritingMinimum\)/);
  assert.match(read('lib/curriculum/week-progress.ts'), /weeklyWritingState\(writingRows, week, \{\s*minWords: weeklyWritingMinimum\(week\)/);
});

test('4: a quiet learner is found even when others have hundreds of newer rows', async () => {
  const busy = Array.from({ length: 600 }, () => ({ user_id: 'busy', created_at: '2026-12-24T10:00:00Z' }));
  const admin = fakeAdmin({ week_grammar_attempts: [...busy, { user_id: 'quiet', created_at: '2026-12-05T10:00:00Z' }] });
  const [, quiet] = await addTeacherActivity(admin, [{ user_id: 'busy' }, { user_id: 'quiet' }], minimum);
  assert.equal(quiet.last_active_day, '2026-12-05');
});

test('4: rows after the first 1,000 count too', async () => {
  const filler = Array.from({ length: 1000 }, () => ({ user_id: 'a', week_number: 2, skill: 'reading' }));
  const admin = fakeAdmin({
    week_output_submissions: [{ user_id: 'b', week_number: 1, skill: 'speaking' }],
    writing_submissions: [{ id: '1', user_id: 'b', week_number: 1, body: LONG_ENOUGH, status: 'evaluated', created_at: '2026-12-02T10:00:00Z' }],
    week_input_submissions: [...filler, { user_id: 'b', week_number: 1, skill: 'reading' }],
  });
  const [, b] = await addTeacherActivity(admin, [{ user_id: 'a' }, { user_id: 'b' }], minimum);
  assert.deepEqual(b.weeks_finished, [1]);
});

test('4: a failed read says "Not available", never "None yet"', async () => {
  const quietConsole = console.error;
  console.error = () => {};
  try {
    const [learner] = await addTeacherActivity(fakeAdmin({}, ['week_speaking_takes', 'week_input_submissions']), [{ user_id: 'a', last_active_on: '2026-12-20' }], minimum);
    assert.equal(lastActiveText(learner.last_active_day), 'Not available');
    assert.equal(weeksFinishedText(learner.weeks_finished), 'Not available');
    const [noKey] = await addTeacherActivity(null, [{ user_id: 'a' }], minimum);
    assert.equal(weeksFinishedText(noKey.weeks_finished), 'Not available');
  } finally { console.error = quietConsole; }
  assert.equal(lastActiveText('2026-12-24'), '24 December 2026');
  assert.equal(lastActiveText(null), 'No activity yet');
  assert.equal(weeksFinishedText([1, 2, 4]), '1, 2 and 4');
  assert.equal(weeksFinishedText([]), 'None yet');
});

test('4: the page reads this only after the teacher check, and shows both on the card and in the details', () => {
  const page = read('src/app/teacher/page.tsx');
  assert.ok(page.indexOf('if (!authorized)') < page.indexOf('await addTeacherActivity('));
  const client = read('components/b1b2/TeacherConsoleClient.tsx');
  for (const who of ['learner', 'selected']) {
    assert.ok(client.includes(`lastActiveText(${who}.last_active_day)`));
    assert.ok(client.includes(`weeksFinishedText(${who}.weeks_finished)`));
  }
});

test('5: Privacy describes the report email as it really is', () => {
  assert.match(privacy, /Sends us an email when someone sends a report\. The email has only the type of report, the page it is about and a link to our private list of reports\./);
  assert.match(privacy, /It does not have your message, your writing, your transcripts or your email address\./);
  const email = read('lib/issues/email.ts');
  assert.match(email, /text: `Type: \$\{label\}\\nPage: \$\{page\}\\n\\nView issues: \$\{url\}`/);
  assert.doesNotMatch(email, /report\.(?:message|last_answer|user_id)/);
});
