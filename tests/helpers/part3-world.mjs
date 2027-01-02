/**
 * The real Part 3 code (both routes and every loader) on one small in-memory
 * database, for the tests about the two saved conversations of a week.
 *
 * `schema: 'old'` is the database before migration 0114: no `source` column and
 * only the four-argument reserve function. `schema: 'new'` is the one after it.
 * The fake applies no row security, so every owner filter must be in the app.
 */
import { randomUUID } from 'node:crypto';
import * as recordingKey from '../../lib/b1b2/recording-key.mjs';
import { groqClientModules } from './groq-client-modules.mjs';
import { loadAppModule } from './load-app-module.mjs';
import { weekAccessFor } from './week-access.mjs';

export const USER = '11111111-1111-4111-8111-111111111111';
export const OTHER = '22222222-2222-4222-8222-222222222222';
const GENERATION = '44444444-4444-4444-8444-444444444444';
const YEAR_AGO = () => new Date(Date.now() - 365.25 * 86_400_000).toISOString();

/** A small query builder: the filters, order and limit the app really uses. */
function query(rows, missingColumn) {
  const tests = [];
  const orders = [];
  let limit = Infinity;
  let one = null;
  let error = null;
  const names = (column) => { if (column === missingColumn) error = { code: '42703', message: `column ${column} does not exist` }; };
  const run = () => {
    if (error) return { data: null, error };
    let data = rows.filter((row) => tests.every((matches) => matches(row)));
    for (const { column, up } of [...orders].reverse()) data = [...data].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (up ? 1 : -1));
    data = data.slice(0, limit).map((row) => structuredClone(row));
    return one ? { data: data[0] ?? null, error: null } : { data, error: null };
  };
  const where = (column, matches) => { names(column); tests.push(matches); return chain; };
  const chain = {
    select(columns = '*') { columns.split(',').forEach((column) => names(column.trim())); return chain; },
    eq: (column, value) => where(column, (row) => row[column] === value),
    is: (column, value) => where(column, (row) => (row[column] ?? null) === value),
    in: (column, values) => where(column, (row) => values.includes(row[column])),
    gte: (column, value) => where(column, (row) => row[column] >= value),
    not: () => chain,
    contains: (column, part) => where(column, (row) => Object.entries(part).every(([key, value]) => row[column]?.[key] === value)),
    order(column, options) { orders.push({ column, up: options?.ascending !== false }); return chain; },
    limit(count) { limit = count; return chain; },
    maybeSingle() { one = true; return chain; },
    single() { one = true; return chain; },
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return chain;
}

export async function part3World({ schema = 'new' } = {}) {
  const tables = { speaking_part3_turns: [], speaking_attempts: [], profiles: [USER, OTHER].map((id) => ({ id, data_deletion_generation: GENERATION, data_deletion_completed_at: null })) };
  const files = new Map();
  const reserveCalls = [];
  const turns = tables.speaking_part3_turns;
  const world = { schema, tables, turns, files, reserveCalls, asked: [], user: USER, clock: Date.now() - 3_600_000 };
  const tick = () => new Date(world.clock += 1000).toISOString();

  /** The same rules as the two database functions. */
  function reserve(args) {
    const named = Object.keys(args).includes('p_source');
    if (named && world.schema === 'old') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.reserve_speaking_part3_turn(p_source, …) in the schema cache' } };
    if (named && (args.p_week_number < 5 || !['week', 'labs'].includes(args.p_source))) return { data: null, error: { code: 'P0001', message: 'Invalid Part 3 recording request' } };
    const same = turns.filter((row) => row.user_id === args.p_user_id && row.week_number === args.p_week_number && (!named || row.source === args.p_source));
    const used = same.filter((row) => row.created_at >= YEAR_AGO()).length;
    if (used >= 12) return { data: null, error: { code: 'P0001', message: 'Part 3 discussion limit reached for this week' } };
    const row = {
      id: args.p_turn_id, user_id: args.p_user_id, week_number: args.p_week_number, turn_index: Math.max(0, ...same.map((item) => item.turn_index)) + 1,
      status: 'uploading', recording_path: `${args.p_user_id}/part3/${args.p_week_number}/${args.p_turn_id}.${args.p_extension}`,
      transcript: null, reply: null, created_at: tick(), ...(world.schema === 'old' ? {} : { source: args.p_source ?? null }),
    };
    turns.push(row);
    return { data: { turnId: row.id, weekNumber: row.week_number, turnIndex: row.turn_index, path: row.recording_path, turnsUsed: used + 1 }, error: null };
  }

  const client = {
    auth: { getUser: async () => ({ data: { user: world.user ? { id: world.user } : null }, error: null }) },
    from(table) {
      const rows = tables[table] ?? [];
      const chain = query(rows, table === 'speaking_part3_turns' && world.schema === 'old' ? 'source' : undefined);
      if (table === 'speaking_part3_turns') world.asked.push(chain);
      return { ...chain, insert(row) {
        const saved = { id: randomUUID(), created_at: tick(), ...row };
        (tables[table] ??= []).push(saved);
        return query([saved]);
      } };
    },
    async rpc(name, args) {
      if (name === 'allocate_recording_key') return { data: randomUUID().replace(/^.(.{13})./, 'f$18'), error: null };
      if (name === 'evaluate_badges') return { data: [], error: null };
      if (name === 'reserve_speaking_part3_turn') { reserveCalls.push(args); return reserve(args); }
      if (name === 'finish_speaking_part3_upload') {
        const row = turns.find((item) => item.id === args.p_turn_id && item.user_id === args.p_user_id && item.status === 'uploading');
        if (!row) return { data: false, error: null };
        Object.assign(row, args.p_success ? { status: 'ready', transcript: args.p_transcript, reply: args.p_reply } : { status: 'failed' });
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    storage: { from: () => ({
      async upload(path, _file, options) { files.set(path, options.metadata ?? {}); return { error: null }; },
      async info(path) { return files.has(path) ? { data: { metadata: files.get(path) }, error: null } : { data: null, error: { message: 'not found' } }; },
      async remove(paths) { paths.forEach((path) => files.delete(path)); return { error: null }; },
      async createSignedUrls(paths) { return { data: paths.map((path) => ({ path, signedUrl: 'https://example.test/x', error: null })), error: null }; },
    }) },
  };
  let heard = '';
  class FakeGroq {
    audio = { transcriptions: { create: async () => ({ text: heard, segments: [{ start: 0, end: 4 }] }) } };
    chat = { completions: { create: async () => ({ choices: [{ message: { content: 'Why do you think so? I prefer the second one.' } }], usage: {} }) } };
  }
  const area = { mark: 4, score: 4, strength: 'Clear.', improvement: 'Add a reason.' };
  const validated = {
    corrections: [], repairedWords: [], strengths: [], improvements: [], tips: [], highlights: [], errorPatterns: [], targetChecklist: [], taskTips: [],
    areas: { grammar_and_vocabulary: area, discourse_management: area, interactive_communication: area, pronunciation: null }, feedback: 'Good work.', improvedResponse: '', cleanedTranscript: '',
  };
  const json = (body, init = {}) => ({ body, status: init.status ?? 200 });
  const stubs = {
    'next/server': { NextRequest: class {}, NextResponse: { json } },
    ...groqClientModules(FakeGroq),
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => client },
    // The real key check, with the fake allocator above.
    '@/lib/b1b2/recording-key.mjs': { ...recordingKey, freshRecordingKeyId: async () => randomUUID() },
    // Weeks after 4 are drafts, so the caller is staff, as in the preview.
    '@/lib/curriculum/week-access': weekAccessFor(32, 'teacher'),
    '@/lib/curriculum/current-week': { currentLearnerWeek: async () => 5 },
    '@/lib/curriculum/learner-week': { loadLearnerWeek: async () => null },
    '@/lib/curriculum/week-models': { recordWeekSubmission: async () => null, weeklyWritingMinimum: () => 60 },
    './week-models': { recordWeekSubmission: async () => null, weeklyWritingMinimum: () => 60 },
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
    '@/lib/curriculum/week-speaking-support': { speakingSupportConfig: () => null },
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => ({ allowed: true, userId: world.user, headers: {} }) },
    '@/lib/b1b2/feedback-schema': { persistLearnerErrors: async () => {} },
    '@/lib/b1b2/speaking-evaluation': { evaluateSpeakingTranscript: async () => ({ validated: structuredClone(validated), structure: null, cuePoints: [], cueChecklist: null, cacheHit: false, promptTokens: 0, completionTokens: 0 }) },
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async ({ error }) => { throw error; } },
  };
  process.env.GROQ_API_KEY ??= 'fake-key';
  const cache = new Map();
  const load = (file) => loadAppModule(file, stubs, cache);
  const turnRoute = await load('src/app/api/speaking/part3/turn/route.ts');
  const evaluateRoute = await load('src/app/api/speaking/evaluate/route.ts');
  const headers = (type) => new Headers({ 'content-type': type, 'x-fluency-data-owner': world.user, 'x-fluency-data-generation': GENERATION, 'x-fluency-upload-epoch-explicit': '1' });

  return Object.assign(world, {
    client,
    load,
    /** One recorded answer. `source` is what the page sends: 'labs' or nothing. */
    async say(text, { week = 5, source, saveKey, again, messages = [] } = {}) {
      heard = text;
      const form = new Map(Object.entries({
        audio: new File(['not real audio'], 'turn.webm', { type: 'audio/webm' }), weekNumber: String(week), messages: JSON.stringify(messages),
        ...(source === undefined ? {} : { source }), ...(saveKey ? { saveKey } : {}), ...(again ? { again: '1' } : {}),
      }));
      return turnRoute.POST({ headers: headers('multipart/form-data; boundary=x'), formData: async () => ({ get: (key) => form.get(key) ?? null }) });
    },
    /** "Finish and get feedback". */
    async finish({ week = 5, source, turnId } = {}) {
      const body = { transcript: 'I think the first one is the best choice for us.', weekNumber: week, source, partType: 'discuss_and_decide', part3TurnId: turnId, optionsList: [], conversation: [] };
      return evaluateRoute.POST({ headers: headers('application/json'), json: async () => structuredClone(body) });
    },
    async conversation(week = 5, options = undefined, user = world.user) {
      return (await load('lib/curriculum/part3-conversation.ts')).readPart3Conversation(client, user, week, options);
    },
  });
}
