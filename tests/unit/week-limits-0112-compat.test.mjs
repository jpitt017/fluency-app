// 0112 moves the week limit in the database from 1-4 to 1-32. Both
// rolling-deployment directions, without a database. The database itself is
// tested in tests/database/week-limits-0112.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { weekSpeakingRecordingPath } from '../../lib/b1b2/week-speaking-recordings.mjs';

const read = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const code = (sql) => sql.replace(/^\s*--.*$/gm, '');
const migration = code(read('supabase-b1-b2/migrations/0112_week_limits_1_32.sql'));
const undo = code(read('docs/rollouts/week-limits-0112-undo.sql'));
const json = (file) => JSON.parse(read(`supabase-b1-b2/content/curriculum/${file}`));

const TABLES = [
  'week_grammar_attempts', 'week_input_answers', 'week_sentence_practice', 'week_skill_completions',
  'week_speaking_attempts', 'week_speaking_checks', 'week_speaking_flows', 'week_speaking_takes', 'week_vocabulary_attempts',
];
const FUNCTIONS = ['claim_week_sentence_check', 'guard_week_speaking_storage_object', 'reserve_week_speaking_take'];

const user = '11111111-1111-4111-8111-111111111111';
const attempt = '22222222-2222-4222-8222-222222222222';
const take = '33333333-3333-4333-8333-333333333333';
const takePath = (week) => `${user}/week-speaking/${week}/${attempt}/recording-${take}.webm`;
// The address rule of 0080, and the same rule with the limit of 0112.
const oldRule = read('supabase-b1-b2/migrations/0080_week_speaking_feedback.sql').match(/v_pattern constant text := '([^']+)'/)[1];
const [, oldLimit, newLimit] = migration.match(/'(\/\[1-4\]\/)', '([^']+)'/);
const newRule = oldRule.replace(oldLimit, newLimit);
const accepts = (rule, path) => new RegExp(rule, 'i').test(path);

test('0112 and its undo name the nine tables and three functions, and nothing else changes', () => {
  for (const sql of [migration, undo]) {
    assert.deepEqual([...new Set(sql.match(/'week_[a-z_]+'/g))].map((name) => name.slice(1, -1)).sort(), TABLES);
    const signatures = [...sql.matchAll(/\('public\.([a-z_]+)\(/g)].map((match) => match[1]);
    assert.deepEqual(signatures.sort(), FUNCTIONS);
    assert.doesNotMatch(sql, /\b(?:grant|revoke|truncate|delete from|insert into|drop (?:table|policy|function|trigger|column)|create|enable|disable|commit|rollback)\b/i);
    assert.deepEqual([...new Set(sql.match(/\bupdate public\.\w+/g))].sort(), ['update public.syllabus_course', 'update public.syllabus_weeks']);
  }
});

test('the new address rule covers Weeks 1-32 exactly', () => {
  assert.notEqual(newRule, oldRule);
  for (let week = 0; week <= 330; week += 1) {
    assert.equal(accepts(oldRule, takePath(week)), week >= 1 && week <= 4, `old rule, Week ${week}`);
    assert.equal(accepts(newRule, takePath(week)), week >= 1 && week <= 32, `new rule, Week ${week}`);
  }
  for (const week of ['', '05', '5a', '1/2', '-1']) assert.ok(!accepts(newRule, takePath(week)), week);
});

test('old app, new database: every address that worked before still gets the same answer', () => {
  for (const week of [1, 2, 3, 4]) {
    assert.ok(accepts(newRule, takePath(week)));
    // The older kind of address was never under this rule, and still is not.
    const older = weekSpeakingRecordingPath({ userId: user, weekNumber: week, attemptId: attempt, takeNumber: 1 });
    assert.equal(accepts(newRule, older), accepts(oldRule, older));
  }
});

test('the can-do is the same in the syllabus, the Week 5 content and the migration', () => {
  const text = json('two-stage-syllabus.json').weeks.find((week) => week.number === 5).cefr.canDo;
  assert.equal(text, 'say how sure I am about what is happening, and report what others said');
  assert.equal(json('weeks-05-08-details.json').weeks.find((week) => week.number === 5).cefr.canDo, text);
  assert.ok(migration.includes(`v_new_can_do constant text := '${text}'`));
});

test('new app, old database: the app reads the can-do from the course file, not from the database copies', () => {
  for (const file of ['lib/curriculum/syllabus.ts', 'lib/curriculum/learner-week.ts', 'lib/curriculum/details.ts', 'src/app/week/[n]/page.tsx', 'src/app/curriculum/page.tsx']) {
    assert.doesNotMatch(read(file), /from\(\s*['"]syllabus_(?:weeks|course)['"]/, file);
  }
});
