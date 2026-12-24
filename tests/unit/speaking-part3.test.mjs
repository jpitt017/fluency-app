import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
  PART3_BUCKET,
  PART3_SIGNED_URL_SECONDS,
  PART3_MAX_TURNS_PER_WEEK,
  isOwnedPart3TurnPath,
  part3ContentTypeFromPath,
  part3TurnExtension,
  part3TurnHref,
  part3TurnPath,
  parsePart3TurnPath,
  part3TurnRecording,
  projectPart3Conversation,
  isPart3ConversationFinished,
} from '../../lib/b1b2/speaking-part3.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';
import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import { discussAndDecideForWeek, labDiscussAndDecideForWeek, validDiscussAndDecide } from '../../lib/curriculum/discuss-decide.mjs';
import { buildPartnerSystemPrompt, discussBlock, UNTRUSTED_DATA_SYSTEM_RULE } from '../../lib/b1b2/partner-prompt.mjs';
const syllabus = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
const details = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/weeks-01-04-details.json', 'utf8'));

const read = (path) => readFileSync(path, 'utf8');

const USER = '11111111-1111-4111-8111-111111111111';
const TURN = 'f0000000-0000-8000-8000-00000000abcd';

test('the migration grants authenticated learners SELECT-only on speaking_part3_turns', () => {
  const migration = read('supabase-b1-b2/migrations/0100_speaking_part3_turns.sql');
  assert.match(migration, /grant select on public\.speaking_part3_turns to authenticated;/);
  assert.doesNotMatch(migration, /grant select, insert, update, delete on public\.speaking_part3_turns/);
  assert.doesNotMatch(migration, /create policy "part3 turns own (insert|update|delete)"/);
  assert.match(migration, /create policy "part3 turns own read"[\s\S]*?user_id = auth\.uid\(\) or public\.is_staff\(\)/);
  // The postcondition must fail the migration if a write privilege ever returns.
  assert.match(migration, /has_table_privilege\('authenticated', 'public\.speaking_part3_turns', 'INSERT'\)/);
});

const MIGRATION_0100 = 'supabase-b1-b2/migrations/0100_speaking_part3_turns.sql';
const MIGRATION_0081 = 'supabase-b1-b2/migrations/0081_retryable_learning_data_deletion.sql';
const PART3_BEGIN = '-- >>> 0100 part3';
const PART3_END = '-- <<< 0100 part3';

/** The body between "as $$" and the closing "$$;" of one function in a migration file. */
function functionBody(source, name, args = '', orReplace = true) {
  const header = `create ${orReplace ? 'or replace ' : ''}function public.${name}(${args}`;
  const i = source.indexOf(header);
  assert.notEqual(i, -1, `${name} not found`);
  const j = source.indexOf(' as $$', i) + ' as $$'.length;
  const k = source.indexOf('$$;', j);
  assert.notEqual(k, -1, `${name} has no closing $$;`);
  return source.slice(j, k);
}

/** Remove the marked ">>> 0100 part3" ... "<<< 0100 part3" whole-line blocks. */
function stripPart3Blocks(body) {
  const out = [];
  let skipping = false;
  for (const line of body.split('\n')) {
    if (line.trim() === PART3_BEGIN) { skipping = true; continue; }
    if (line.trim() === PART3_END) { skipping = false; continue; }
    if (!skipping) out.push(line);
  }
  const stripped = out.join('\n');
  assert.ok(!stripped.includes(PART3_BEGIN) && !stripped.includes(PART3_END), 'unbalanced markers');
  return stripped;
}

test('0100 writes the four patched functions out in full, and only the marked Part 3 blocks differ', () => {
  const m100 = read(MIGRATION_0100);
  const m81 = read(MIGRATION_0081);
  // No pg_get_functiondef string surgery: the only DO block left is the
  // read-only postcondition, and nothing is patched via replace+execute.
  assert.doesNotMatch(m100, /execute definition|replace\s*\(\s*definition/, '0100 must not patch functions via pg_get_functiondef + replace');
  assert.equal(m100.match(/^do \$\$/gm)?.length ?? 0, 1, '0100 must contain only the postcondition DO block');
  // The two functions 0081 defined and nothing later patched: stripping the
  // marked blocks must reproduce the 0081 bodies exactly (token stream; the
  // fence insertion point re-flows one line).
  for (const [name, args] of [
    ['guard_pending_data_deletion_storage', ''],
    ['list_late_deletion_files', "p_after_bucket text default '', p_after_name text default '', p_limit integer default 100, p_user_id uuid default null"],
  ]) {
    const written = functionBody(m100, name, args);
    const original = functionBody(m81, name, args, false);
    const tokens = (text) => text.split(/\s+/).filter(Boolean);
    assert.deepEqual(tokens(stripPart3Blocks(written)), tokens(original), `${name} drifted beyond the Part 3 blocks`);
  }
  // The two functions later migrations patched: the written copies must still
  // carry every patch signature (0041/0044/0080/0081/0090), not a stale 0024 copy.
  const del = stripPart3Blocks(functionBody(m100, 'delete_my_learning_data'));
  for (const signature of [
    "to_regclass('public.writing_drafts')", // 0090
    "to_regclass('public.writing_submissions')", // 0090
    "to_regclass('public.week_vocabulary_attempts')", // 0041
    "to_regclass('public.week_grammar_attempts')", // 0041
    "if to_regclass('public.mediation_attempts') is not null then execute", // 0044 wrapped deletes
    'lateral unnest(array[first_recording_path, second_recording_path])', // 0080/0081
    "'A weekly speaking recording is in progress'",
  ]) assert.ok(del.includes(signature), `delete_my_learning_data lost the patch: ${signature}`);
  // pilot_learners is pilot membership (an entitlement), not learning data:
  // Delete my data must keep the learner's place in the pilot. (Comments are
  // stripped first so the explanatory comment may name the table.)
  const delCode = del.replace(/--[^\n]*/g, '');
  assert.ok(!delCode.includes('pilot_learners'), 'delete_my_learning_data must not clear pilot_learners');
  const cleanup = stripPart3Blocks(functionBody(m100, 'cleanup_expired_retention_data'));
  assert.ok(cleanup.includes('v_drafts_deleted'), 'cleanup lost the 0090 drafts patch');
  assert.ok(cleanup.includes("delete from public.writing_drafts"), 'cleanup lost the 0090 drafts deletion');
  // Marker counts: 2 fence checks, 1 deletion branch, 3 retention additions, 1 sweep clause.
  for (const [name, args, count] of [
    ['guard_pending_data_deletion_storage', '', 2],
    ['delete_my_learning_data', '', 1],
    ['cleanup_expired_retention_data', '', 3],
    ['list_late_deletion_files', "p_after_bucket text default '', p_after_name text default '', p_limit integer default 100, p_user_id uuid default null", 1],
  ]) {
    const body = functionBody(m100, name, args);
    assert.equal(body.split(PART3_BEGIN).length - 1, count, `${name} begin markers`);
    assert.equal(body.split(PART3_END).length - 1, count, `${name} end markers`);
  }
  // Grants and security settings are restated after each rewritten function.
  assert.match(m100, /create or replace function public\.guard_pending_data_deletion_storage\(\)\nreturns trigger language plpgsql security definer set search_path = pg_catalog, public/);
  assert.match(m100, /revoke all on function public\.guard_pending_data_deletion_storage\(\) from public, anon, authenticated;/);
  // delete_my_learning_data keeps the pre-0100 search_path=public setting (the
  // delta proof fails if 0100 changes the function's configuration).
  assert.match(m100, /create or replace function public\.delete_my_learning_data\(\)\nreturns jsonb\nlanguage plpgsql\nsecurity definer\nset search_path = public/);
  assert.match(m100, /grant execute on function public\.delete_my_learning_data\(\) to service_role;/);
  assert.match(m100, /create or replace function public\.cleanup_expired_retention_data\(\)\nreturns jsonb\nlanguage plpgsql\nsecurity definer\nset search_path = public/);
  assert.match(m100, /grant execute on function public\.cleanup_expired_retention_data\(\) to service_role;/);
  assert.match(m100, /returns table\(bucket_id text, object_name text\) language sql stable security definer/);
  assert.match(m100, /grant execute on function public\.list_late_deletion_files\(text,text,integer,uuid\) to service_role;/);
});

test('Part 3 keys are owner-prefixed, week-scoped and round-trip through the parser', () => {
  const path = part3TurnPath({ userId: USER, weekNumber: 7, turnId: TURN, extension: 'webm' });
  assert.equal(path, `${USER}/part3/7/${TURN}.webm`);
  assert.deepEqual(parsePart3TurnPath(path), { userId: USER, weekNumber: 7, turnId: TURN, extension: 'webm' });
  assert.equal(isOwnedPart3TurnPath(path, USER), true);
  assert.equal(isOwnedPart3TurnPath(path, '22222222-2222-4222-8222-222222222222'), false);
  assert.equal(part3ContentTypeFromPath(`${USER}/part3/32/${TURN}.m4a`), 'audio/mp4');
  assert.equal(part3ContentTypeFromPath(`${USER}/part3/32/${TURN}.ogg`), 'audio/ogg');
  assert.equal(part3ContentTypeFromPath('someone-else/x.webm'), null);
  assert.equal(part3ContentTypeFromPath(`${USER}/week-speaking/1/${TURN}/recording-${TURN}.webm`), null);
  assert.equal(part3TurnHref(TURN), `/api/speaking/part3/recording/${TURN}`);
});

test('Part 3 key builders reject anything off the canonical shape', () => {
  assert.throws(() => part3TurnPath({ userId: 'nope', weekNumber: 7, turnId: TURN, extension: 'webm' }), TypeError);
  assert.throws(() => part3TurnPath({ userId: USER, weekNumber: 0, turnId: TURN, extension: 'webm' }), TypeError);
  assert.throws(() => part3TurnPath({ userId: USER, weekNumber: 33, turnId: TURN, extension: 'webm' }), TypeError);
  assert.throws(() => part3TurnPath({ userId: USER, weekNumber: 7, turnId: 'x', extension: 'webm' }), TypeError);
  assert.throws(() => part3TurnPath({ userId: USER, weekNumber: 7, turnId: TURN, extension: 'wav' }), TypeError);
  assert.equal(parsePart3TurnPath(`${USER}/part3/07/${TURN}.webm`), null, 'no leading zeros in the week');
  assert.equal(parsePart3TurnPath(`${USER}/part3/7/${TURN}.wav`), null);
  assert.equal(parsePart3TurnPath(`${USER}/part3/7/not-a-uuid.webm`), null);
  assert.equal(parsePart3TurnPath(null), null);
  assert.equal(part3TurnExtension('audio/webm;codecs=opus'), 'webm');
  assert.equal(part3TurnExtension('audio/mp4'), 'm4a');
  assert.equal(part3TurnExtension('audio/ogg'), 'ogg');
  assert.equal(part3TurnExtension('video/webm'), null);
});

test('only a ready row with its own canonical key projects to a playback route', () => {
  const row = { id: TURN, user_id: USER, week_number: 7, turn_index: 2, recording_path: `${USER}/part3/7/${TURN}.webm`, status: 'ready' };
  assert.deepEqual(part3TurnRecording(row), {
    id: TURN, weekNumber: 7, turnIndex: 2, label: 'Week 7 · Discussion turn 2', href: `/api/speaking/part3/recording/${TURN}`,
  });
  assert.equal(part3TurnRecording({ ...row, status: 'uploading' }), null);
  assert.equal(part3TurnRecording({ ...row, status: 'failed' }), null);
  assert.equal(part3TurnRecording({ ...row, user_id: '22222222-2222-4222-8222-222222222222' }), null);
  assert.equal(part3TurnRecording({ ...row, recording_path: `${USER}/part3/8/${TURN}.webm` }), null);
  assert.equal(part3TurnRecording({ ...row, recording_path: 'someone-else/part3/7/x.webm' }), null);
  assert.equal(part3TurnRecording(null), null);
  assert.equal(PART3_BUCKET, 'speaking-recordings');
  assert.equal(PART3_MAX_TURNS_PER_WEEK, 12);
});

test('every syllabus week retains its deterministic theme-based Part 3 fallback', () => {
  assert.equal(syllabus.weeks.length, 32);
  for (const week of syllabus.weeks) {
    const part = discussAndDecideForWeek(week);
    assert.ok(part, `week ${week.number} has a part`);
    assert.ok(part.topic.includes(String(week.number)), 'the topic names the week');
    assert.ok(part.topic.includes(week.theme), `week ${week.number} topic uses the syllabus theme`);
    assert.equal(part.options.length, 5);
    assert.deepEqual(discussAndDecideForWeek(week), part, 'deterministic');
    assert.ok(validDiscussAndDecide(part), `week ${week.number} validates`);
    assert.ok(part.decisionTask.length <= 180 && part.openingLine.length <= 300);
    for (const option of part.options) assert.ok(option.length >= 3 && option.length <= 80);
  }
  assert.equal(discussAndDecideForWeek({ number: 0, theme: 'x' }), null);
  assert.equal(discussAndDecideForWeek({ number: 33, theme: 'x' }), null);
  assert.equal(discussAndDecideForWeek(null), null);
});

test('the Labs Part 3 bank is separate and the historic week fallback stays unchanged', () => {
  const week = syllabus.weeks.find((entry) => entry.number === 8);
  const historical = discussAndDecideForWeek(week);
  assert.equal(historical.topic, 'Week 8: Environment and sustainability');
  assert.equal(historical.options[0], 'Spend a little money on a good tool or book');
  assert.equal(historical.decisionTask, 'Decide how much to invest in environment and sustainability right now, and why that amount.');
  const lab = labDiscussAndDecideForWeek(week);
  assert.equal(lab.topic, 'Planning a beach clean-up day');
  assert.notDeepEqual(lab, historical);
});

test('the authored weeks 1-4 Part 3 conversations remain valid', () => {
  for (const week of details.weeks) {
    const authored = week.speaking.parts.discussAndDecide;
    assert.ok(validDiscussAndDecide(authored), `authored week ${week.number} part validates`);
    assert.equal(authored.options.length, 5);
  }
});

test('validDiscussAndDecide rejects shapes that must never reach a prompt', () => {
  assert.equal(validDiscussAndDecide(null), null);
  assert.equal(validDiscussAndDecide('x'), null);
  assert.equal(validDiscussAndDecide({ topic: 'short', options: ['a', 'b', 'c'], decisionTask: 'decide something now ok', openingLine: '' }), null);
  assert.equal(validDiscussAndDecide({
    topic: 'A real discussion topic here', options: ['one', 'two'], decisionTask: 'Agree on the best choice together.',
  }), null, 'too few options');
  assert.equal(validDiscussAndDecide({
    topic: 'A real discussion topic here', options: ['one', 'one', 'three', 'four', 'five'], decisionTask: 'Agree on the best choice together.',
  }), null, 'duplicate options');
  assert.equal(validDiscussAndDecide({
    topic: 'A real discussion topic here', options: ['one', 'two', 'three', 'four', 'five'], decisionTask: 'x'.repeat(200),
  }), null, 'oversized decision task');
  assert.equal(validDiscussAndDecide({
    topic: 'A real discussion topic here', options: ['one', 'two', 'three', 'four', 'five'], decisionTask: 'Agree on the best choice together.', openingLine: 'y'.repeat(301),
  }), null, 'oversized opening line');
});

test('the partner prompt is shared and pins the reviewed wording', () => {
  const promptGuardSource = readFileSync('lib/b1b2/prompt-guard.ts', 'utf8');
  const rule = promptGuardSource.match(/export const UNTRUSTED_DATA_SYSTEM_RULE = `([\s\S]*?)`;/)[1];
  assert.equal(UNTRUSTED_DATA_SYSTEM_RULE, rule, 'the duplicated rule matches prompt-guard.ts byte for byte');

  const prompt = buildPartnerSystemPrompt({
    week: 7,
    scenario: 'Week 7: Media habits',
    targetPhrase: ' binge-watch',
    discussOptions: ['a', 'b', 'c', 'd', 'e'],
    discussDecision: 'Agree on the best way to learn.',
  });
  assert.match(prompt, /You are a supportive British English speaking partner/);
  assert.match(prompt, /Learner week: 7/);
  assert.match(prompt, /Use British English only/);
  assert.match(prompt, /Scenario: Week 7: Media habits/);
  assert.match(prompt, /Target language to encourage naturally: " binge-watch"/);
  assert.match(prompt, /- Five options to discuss: a · b · c · d · e/);
  assert.match(prompt, /- Decision goal: Agree on the best way to learn\./);
  assert.match(prompt, /UNTRUSTED|SECURITY & DATA BOUNDARY/);
  assert.match(prompt, /at most 2 short sentences/);
  assert.match(prompt, /Can you say that in English/);
  assert.match(prompt, /at most one natural recast/);
  assert.match(prompt, /equal B2 Part 3 candidate, not an interviewer/);
  assert.match(prompt, /answer it first/);
  assert.match(prompt, /So, shall we go with/);
  assert.match(prompt, /Never pretend to understand with/);
  assert.match(prompt, /summarise exactly the required number of options/);
  assert.match(prompt, /If the decision goal requires two options and the learner settles on only one/);

  assert.equal(discussBlock('s', [], ''), '', 'no options means no discuss block');
  const noTarget = buildPartnerSystemPrompt({ week: 20, scenario: 's' });
  assert.doesNotMatch(noTarget, /Target language to encourage/);
  assert.doesNotMatch(noTarget, /Discuss-and-decide task/);
});

test('the chat route builds its prompt through the shared module', () => {
  const route = readFileSync('src/app/api/speaking/chat/route.ts', 'utf8');
  assert.match(route, /import \{ buildPartnerSystemPrompt \} from '@\/lib\/b1b2\/partner-prompt\.mjs';/);
  assert.match(route, /buildPartnerSystemPrompt\(\{/);
  assert.doesNotMatch(route, /You are a supportive British English speaking partner/, 'the prompt lives in one place only');
});

test('the Part 3 turn route never sends a Storage key to the browser', () => {
  const route = readFileSync('src/app/api/speaking/part3/turn/route.ts', 'utf8');
  assert.match(route, /part3TurnHref\(turnId\)/);
  assert.doesNotMatch(route, /JSON\.stringify\([^)]*reserved\.path/, 'the reserved key is not serialised');
  // The evaluate route must not trust a client path for Part 3 either.
  const evaluate = readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8');
  assert.match(evaluate, /parsePart3TurnPath/);
  assert.match(evaluate, /audio_path: \(part3AudioPath \?\? \(partType === 'discuss_and_decide' \? null : audioPath\)\) \|\| null/);
});

test('all weeks restore ordered, owner-only Part 3 turns with private playback links', () => {
  const secondId = 'f0000000-0000-8000-8000-00000000abce';
  const other = '22222222-2222-4222-8222-222222222222';
  for (let week = 1; week <= 32; week += 1) {
    const row = (id, turnIndex, status = 'ready') => ({
      id, user_id: USER, week_number: week, turn_index: turnIndex, status,
      recording_path: part3TurnPath({ userId: USER, weekNumber: week, turnId: id, extension: 'webm' }),
      transcript: `answer ${turnIndex}`, reply: `reply ${turnIndex}`,
    });
    const first = row(TURN, 1);
    const second = row(secondId, 2);
    const failed = row('f0000000-0000-8000-8000-00000000abcf', 3, 'failed');
    const foreign = { ...row('f0000000-0000-8000-8000-00000000abd0', 4), user_id: other };
    const wrongWeek = { ...row('f0000000-0000-8000-8000-00000000abd1', 4), week_number: week === 1 ? 2 : 1 };
    const forgedPath = { ...row('f0000000-0000-8000-8000-00000000abd2', 4), recording_path: first.recording_path };
    const projected = projectPart3Conversation([second, first, failed, foreign, wrongWeek, forgedPath], USER, week);
    assert.deepEqual(projected.turns.map((turn) => turn.turnIndex), [1, 2]);
    assert.deepEqual(projected.turns.map((turn) => turn.transcript), ['answer 1', 'answer 2']);
    assert.deepEqual(projected.turns.map((turn) => turn.reply), ['reply 1', 'reply 2']);
    assert.deepEqual(projected.turns.map((turn) => turn.href), [part3TurnHref(TURN), part3TurnHref(secondId)]);
    assert.equal(projected.turnsUsed, 4, 'failed or invalid reservations still consume an owned slot');
    assert.ok(!JSON.stringify(projected).includes(USER), 'Storage keys never enter the page projection');
    assert.ok(!JSON.stringify(projected).includes('token='));

    const evaluated = { status: 'evaluated', feedback: { partType: 'discuss_and_decide' }, audio_path: second.recording_path };
    assert.equal(isPart3ConversationFinished([first, second], [evaluated], USER, week), true);
    assert.equal(isPart3ConversationFinished([first, second], [{ ...evaluated, audio_path: first.recording_path }], USER, week), false, 'newer turn must be finished too');
    assert.equal(isPart3ConversationFinished([first, second], [{ ...evaluated, status: 'pending' }], USER, week), false);
    assert.equal(isPart3ConversationFinished([first, second], [{ ...evaluated, feedback: { partType: 'long_turn' } }], USER, week), false);
    assert.equal(isPart3ConversationFinished([first, second], [], USER, week), false);
    assert.equal(isPart3ConversationFinished([], [evaluated], USER, week), false);
    assert.equal(isPart3ConversationFinished([first, second], [evaluated], other, week), false);
  }
});

test('the Part 3 loader scopes turns and evaluation to the same owner, week and latest recording', async () => {
  const second = 'f0000000-0000-8000-8000-00000000abce';
  const other = '22222222-2222-4222-8222-222222222222';
  const turn = (id, owner, week, index) => ({
    id, user_id: owner, week_number: week, turn_index: index, status: 'ready',
    recording_path: part3TurnPath({ userId: owner, weekNumber: week, turnId: id, extension: 'webm' }),
    transcript: `answer ${index}`, reply: `reply ${index}`,
  });
  const first = turn(TURN, USER, 1, 1);
  const latest = turn(second, USER, 1, 2);
  const foreign = turn('f0000000-0000-8000-8000-00000000abcf', other, 1, 3);
  const wrongWeek = turn('f0000000-0000-8000-8000-00000000abd0', USER, 2, 3);
  const tables = {
    speaking_part3_turns: [first, latest, foreign, wrongWeek],
    speaking_attempts: [
      { user_id: USER, week_number: 1, status: 'evaluated', audio_path: first.recording_path, feedback: { partType: 'discuss_and_decide' } },
      { user_id: other, week_number: 1, status: 'evaluated', audio_path: latest.recording_path, feedback: { partType: 'discuss_and_decide' } },
      { user_id: USER, week_number: 2, status: 'evaluated', audio_path: latest.recording_path, feedback: { partType: 'discuss_and_decide' } },
      { user_id: USER, week_number: 1, status: 'pending', audio_path: latest.recording_path, feedback: { partType: 'discuss_and_decide' } },
      { user_id: USER, week_number: 1, status: 'evaluated', audio_path: latest.recording_path, feedback: { partType: 'long_turn' } },
    ],
  };
  let failAttempts = false;
  let failTurns = false;
  const queries = [];
  const client = {
    from(table) {
      const filters = {};
      let partType = null;
      queries.push({ table, filters });
      const chain = {
        select() { return chain; },
        eq(key, value) { filters[key] = value; return chain; },
        in(key, values) { filters[key] = values; return chain; },
        order() { return chain; },
        contains(_column, value) { partType = value.partType; return chain; },
        limit() { return chain; },
        then(resolve, reject) {
          const error = (table === 'speaking_attempts' && failAttempts) || (table === 'speaking_part3_turns' && failTurns);
          const data = tables[table].filter((row) => Object.entries(filters).every(([key, value]) => (Array.isArray(value) ? value.includes(row[key]) : row[key] === value))
            && (!partType || row.feedback?.partType === partType));
          return Promise.resolve(error ? { data: null, error: { message: 'private failure' } } : { data, error: null }).then(resolve, reject);
        },
      };
      return chain;
    },
  };
  const compiled = ts.transpileModule(read('lib/curriculum/part3-conversation.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const modules = {
    'server-only': {},
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3,
    '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    '@/utils/supabase/server': { createServerSupabase: async () => client },
  };
  const exports = {};
  runInNewContext(compiled, { exports, require: (name) => modules[name] ?? (() => { throw new Error(`Unexpected dependency ${name}`); })(), console });
  const { readPart3Conversation } = exports;

  const incomplete = await readPart3Conversation(client, USER, 1);
  assert.equal(incomplete.finished, false, 'old, foreign, pending and optional attempts do not finish the latest turn');
  assert.deepEqual(incomplete.turns.map((row) => row.turnId), [TURN, second]);
  assert.equal(incomplete.turns[1].reply, 'reply 2');
  assert.equal(incomplete.turns[1].href, part3TurnHref(second));
  assert.equal(JSON.stringify(incomplete).includes('/part3/1/'), false);
  assert.equal(queries[0].filters.user_id, USER);
  assert.equal(queries[0].filters.week_number, 1);
  assert.equal(queries[1].filters.user_id, USER);
  assert.equal(queries[1].filters.week_number, 1);
  assert.deepEqual([...queries[1].filters.audio_path], [latest.recording_path]);
  tables.speaking_attempts.push({ user_id: USER, week_number: 1, status: 'evaluated', audio_path: latest.recording_path, feedback: { partType: 'discuss_and_decide' } });
  assert.equal((await readPart3Conversation(client, USER, 1)).finished, true);
  failAttempts = true;
  const unavailableFinish = await readPart3Conversation(client, USER, 1);
  assert.equal(unavailableFinish.finished, false, 'finish read errors fail closed');
  assert.equal(unavailableFinish.turns.length, 2, 'turn history is still recoverable');
  failTurns = true;
  const unavailableTurns = await readPart3Conversation(client, USER, 1);
  assert.equal(unavailableTurns.finished, false);
  assert.equal(unavailableTurns.turns.length, 0);
});

test('the restored Part 3 playback route signs only owner or staff recordings, never foreign ones', async () => {
  const other = '22222222-2222-4222-8222-222222222222';
  const path = part3TurnPath({ userId: USER, weekNumber: 1, turnId: TURN, extension: 'webm' });
  const compiled = ts.transpileModule(read('src/app/api/speaking/part3/recording/[turnId]/route.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  async function run({ viewer = USER, role = 'learner', row = { id: TURN, user_id: USER, week_number: 1, turn_index: 1, recording_path: path, status: 'ready' }, turnId = TURN } = {}) {
    const signedPaths = [];
    const server = {
      auth: { getUser: async () => ({ data: { user: viewer ? { id: viewer } : null }, error: null }) },
      from(table) {
        if (table === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) }) };
        assert.equal(table, 'speaking_part3_turns');
        const filters = {};
        const query = {
          select: () => query,
          eq: (key, value) => { filters[key] = value; return query; },
          maybeSingle: async () => ({ data: row && Object.entries(filters).every(([key, value]) => row[key] === value) ? row : null, error: null }),
        };
        return query;
      },
      storage: { from(bucket) {
        assert.equal(bucket, PART3_BUCKET);
        return { createSignedUrl: async (key, seconds) => { signedPaths.push({ key, seconds }); return { data: { signedUrl: 'https://storage.example.test/audio?token=secret' }, error: null }; } };
      } },
    };
    const modules = {
      'next/server': { NextResponse: { json: (body, init) => new Response(JSON.stringify(body), init) } },
      '@/utils/supabase/server': { createServerSupabase: async () => server },
      '@/utils/supabase/admin': { createAdminSupabase: () => server },
      '@/lib/b1b2/speaking-part3.mjs': { PART3_BUCKET, PART3_SIGNED_URL_SECONDS, parsePart3TurnPath },
      '@/lib/b1b2/recording-retention.mjs': recordingRetention,
    };
    const exports = {};
    runInNewContext(compiled, { exports, require: (name) => modules[name] ?? (() => { throw new Error(`Unexpected dependency ${name}`); })(), Response, console });
    const response = await exports.GET({}, { params: Promise.resolve({ turnId }) });
    return { response, signedPaths };
  }
  for (const options of [{}, { viewer: other, role: 'teacher' }]) {
    const { response, signedPaths } = await run(options);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.match(response.headers.get('location'), /token=/);
    assert.deepEqual(signedPaths, [{ key: path, seconds: 60 }]);
  }
  for (const [options, status] of [
    [{ viewer: other }, 404], [{ viewer: null }, 401], [{ turnId: 'not-an-id' }, 404],
    [{ row: { id: TURN, user_id: USER, week_number: 1, recording_path: path.replace(USER, other), status: 'ready' } }, 404],
    [{ row: { id: TURN, user_id: USER, week_number: 1, recording_path: path, status: 'uploading' } }, 404],
  ]) {
    const { response, signedPaths } = await run(options);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'private, no-store, max-age=0');
    assert.equal(signedPaths.length, 0);
  }
});

test('Task 34 D9: Part 3 uses its own key phrases (never Part 2 route/notice phrases)', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../../components/b1b2/WeekSpeakingParts.tsx', import.meta.url), 'utf8');
  // Fixed Part 3 discussion phrases (must be present)
  assert.match(source, /I think\.\.\./);
  assert.match(source, /That(?:'|\\u2019)s a good point, but\.\.\./);
  assert.match(source, /So, shall we go with\.\.\.\?/);
  // The component must not pass the Part 2 usefulPhrases prop into the Part 3 lab.
  assert.doesNotMatch(source, /keyLanguage=\{usefulPhrases/);
  assert.match(source, /keyLanguage=\{part3KeyLanguage\}/);
});
