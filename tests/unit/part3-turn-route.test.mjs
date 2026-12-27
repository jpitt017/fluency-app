import { weekAccessFor } from '../helpers/week-access.mjs';
import test from 'node:test';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import * as learnerMessages from '../../lib/curriculum/learner-messages.mjs';
import * as deletionGeneration from '../../lib/b1b2/deletion-generation.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import { freshRecordingKeyId } from '../../lib/b1b2/recording-key.mjs';
import * as savedRecording from '../../lib/b1b2/saved-recording.mjs';
import * as part3 from '../../lib/b1b2/speaking-part3.mjs';
import { buildPartnerSystemPrompt } from '../../lib/b1b2/partner-prompt.mjs';
import { requestPartnerCompletion, requestPartnerWithFallback, PARTNER_MODEL, PARTNER_FALLBACK_MODEL } from '../../lib/b1b2/partner-completion.mjs';
import { safeChatReply } from '../../lib/b1b2/chat-language.mjs';
import * as partnerBehaviour from '../../lib/b1b2/part3-partner-behaviour.mjs';
import * as part3Feedback from '../../lib/b1b2/part3-feedback.mjs';
import * as partnerGuard from '../../lib/b1b2/part3-partner-guard.mjs';
import * as partnerReply from '../../lib/b1b2/part3-partner-reply.mjs';
import * as usageCosts from '../../lib/b1b2/ai-usage-costs.mjs';
import * as speakingFeedback from '../../lib/b1b2/speaking-feedback.mjs';
import { validDiscussAndDecide } from '../../lib/curriculum/discuss-decide.mjs';
import * as verbatimTranscription from '../../lib/b1b2/verbatim-transcription.mjs';
import * as learnerTranscription from '../../lib/b1b2/learner-transcription.mjs';

const USER = '11111111-1111-4111-8111-111111111111';
const GEN = '44444444-4444-4444-8444-444444444444';
// The fake allocator issues this UUIDv8 on the first allocate_recording_key call.
const TURN = 'f0000000-0000-8000-8000-000000000001';

function load(path, modules) {
  const source = readFileSync(path, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports, require: (name) => { if (name === '@/lib/curriculum/learner-messages.mjs') return learnerMessages; if (!(name in modules)) throw new Error(`Unexpected dependency ${name}`); return modules[name]; },
    process: { env: { GROQ_API_KEY: 'fake-key' } }, crypto: { randomUUID }, File, Blob, Date, Headers, console: { error() {} },
  });
  return exports.POST;
}

/** Exercise the real turn route with an isolated in-memory RPC/storage/provider. */
function fixture(options = {}) {
  const turns = new Map();
  const objects = new Map();
  const metadata = new Map();
  const events = [];
  let allocated = 0;
  const serverClient = {
    auth: { getUser: async () => ({ data: { user: options.user === null ? null : { id: USER } }, error: null }) },
  };
  const admin = {
    async rpc(name, args) {
      events.push([name, args]);
      if (name === 'allocate_recording_key') {
        if (options.keyError) return { data: null, error: { message: 'allocator offline' } };
        return { data: `f0000000-0000-8000-8000-${String(++allocated).padStart(12, '0')}`, error: null };
      }
      if (name === 'reserve_speaking_part3_turn') {
        if (options.reserveError) return { data: null, error: { message: 'limit reached' } };
        const path = `${args.p_user_id}/part3/${args.p_week_number}/${args.p_turn_id}.${args.p_extension}`;
        const row = { id: args.p_turn_id, user_id: args.p_user_id, week_number: args.p_week_number,
          turn_index: options.nextIndex ?? turns.size + 1, recording_path: path, extension: args.p_extension, status: 'uploading' };
        turns.set(args.p_turn_id, row);
        return { data: { turnId: args.p_turn_id, weekNumber: args.p_week_number, turnIndex: row.turn_index, path,
          ...(options.turnsUsed ? { turnsUsed: options.turnsUsed } : {}) }, error: null };
      }
      if (name === 'finish_speaking_part3_upload') {
        const row = turns.get(args.p_turn_id);
        if (!row || row.user_id !== args.p_user_id || row.status !== 'uploading') return { data: false, error: null };
        row.status = args.p_success ? 'ready' : 'failed';
        if (args.p_success) { row.transcript = args.p_transcript; row.reply = args.p_reply; }
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    storage: { from(bucket) {
      assert.equal(bucket, 'speaking-recordings');
      return {
        async upload(path, file, opts) {
          events.push(['upload', path, opts]);
          if (options.uploadError) return { error: { message: 'lost acknowledgement', status: 500 } };
          objects.set(path, file); metadata.set(path, opts.metadata);
          return { error: null };
        },
        // Like the real library, info() gives camelCase names back.
        async info(path) { return { data: { metadata: Object.fromEntries(Object.entries(metadata.get(path) ?? {}).map(([key, value]) => [key.replace(/[-_][a-z]/gi, (part) => part[1].toUpperCase()), value])) }, error: null }; },
        async remove(paths) { events.push(['remove', ...paths]); for (const path of paths) objects.delete(path); return { error: null }; },
      };
    } },
    from(table) {
      if (table === 'speaking_part3_turns') {
        const query = { select: () => query, eq: () => query, order: () => query,
          limit: async () => ({ data: [...turns.values()].filter((row) => row.status === 'ready').reverse(), error: null }), then: (resolve) => resolve({ data: [...turns.values()], error: null }) };
        return query;
      }
      assert.equal(table, 'profiles');
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data_deletion_generation: GEN, data_deletion_completed_at: null }, error: null }) }) }) };
    },
  };
  class FakeGroq {
    audio = { transcriptions: { create: async (params) => {
      events.push(['whisper', params.model, params.response_format]);
      if (options.providerError) throw new Error('private provider detail');
      return { text: options.transcript ?? 'I think the first option is best because it is cheap.', segments: [{ start: 0, end: 2 }] };
    } } };
    chat = { completions: { create: async (params) => {
      events.push(['chat', params.model, params.messages[0].content.includes('Discuss-and-decide task:'), params.messages]);
      if (options.primaryChatFails && params.model === PARTNER_MODEL) throw new Error('primary unavailable');
      return { choices: [{ message: { content: options.reply ?? 'What about the second option? It is faster.' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } };
    } } };
  }
  const modules = {
    'next/server': { NextRequest: class {}, NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200, headers: init.headers ?? {} }) } },
    ...groqClientModules(FakeGroq),
    '@/utils/supabase/server': { createServerSupabase: async () => serverClient },
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': deletionGeneration,
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/b1b2/recording-key.mjs': { freshRecordingKeyId },
    '@/lib/b1b2/saved-recording.mjs': savedRecording,
    '@/lib/b1b2/speaking-part3.mjs': part3,
    '@/lib/b1b2/partner-prompt.mjs': { buildPartnerSystemPrompt },
    '@/lib/b1b2/partner-completion.mjs': { requestPartnerCompletion, requestPartnerWithFallback, PARTNER_MODEL, PARTNER_FALLBACK_MODEL },
    '@/lib/b1b2/chat-language.mjs': { safeChatReply },
    '@/lib/b1b2/part3-partner-behaviour.mjs': partnerBehaviour,
    '@/lib/b1b2/part3-feedback.mjs': part3Feedback,
    // Task 34c · D1–D6: the same partner guardrails the route applies.
    '@/lib/b1b2/part3-partner-guard.mjs': partnerGuard,
    '@/lib/b1b2/part3-partner-reply.mjs': partnerReply,
    // Task 34c · E2: Part 3 is charged per conversation, not per turn.
    '@/lib/b1b2/ai-usage-costs.mjs': usageCosts,
    // Task 34c · E1: the under-two-second guard reads the same fluency helper.
    '@/lib/b1b2/speaking-feedback.mjs': speakingFeedback,
    '@/lib/b1b2/prompt-guard': {
      sanitizeLearnerText: (value, max) => ({ text: String(value ?? '').trim().slice(0, max) }),
      wrapLearnerSubmission: (text) => `<learner_submission>${text}</learner_submission>`,
    },
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async (_client, endpoint, units) => {
      events.push(['guard', endpoint, units]);
      return options.denyQuota
        ? { allowed: false, response: { status: 429, body: { error: 'Daily limit reached.' } } }
        : { allowed: true, userId: USER, headers: { 'X-AI-Units-Charged': String(units) } };
    } },
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async () => ({ status: 503, errorMessage: 'redacted', response: { status: 503, body: { error: 'Please try again.' } } }) },
    // These tests use Weeks 7 and 9, which are drafts, so the caller is staff.
    '@/lib/curriculum/week-access': weekAccessFor(options.currentWeek ?? 32, options.role ?? 'teacher'),
    '@/lib/curriculum/current-week': { currentLearnerWeek: async () => 9 },
    '@/lib/curriculum/discuss-decide.mjs': { validDiscussAndDecide },
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription,
    // Task 47: the shared provider path; `options.gemini` turns Gemini on with a fake fetch.
    '@/lib/b1b2/learner-transcription.mjs': options.gemini ? {
      ...learnerTranscription,
      transcribeLearnerAudio: (args) => learnerTranscription.transcribeLearnerAudio({
        ...args,
        env: { TRANSCRIPTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'fake-gemini-key' },
        fetchImpl: async (url, init) => {
          events.push(['gemini', JSON.parse(init.body).generationConfig.temperature]);
          return options.gemini(url, init);
        },
        log: (entry) => events.push(['transcription-log', entry]),
      }),
    } : learnerTranscription,
  };
  return { turns, objects, events, POST: load('src/app/api/speaking/part3/turn/route.ts', modules) };
}

function turnRequest(extras = {}) {
  const values = new Map([
    ['audio', new File(['not real audio'], 'turn.webm', { type: 'audio/webm' })],
    ['weekNumber', extras.weekNumber ?? '7'],
    ['messages', JSON.stringify(extras.messages ?? [{ role: 'assistant', content: 'Which option first?' }])],
    ['discuss', JSON.stringify(extras.discuss ?? {
      topic: 'Week 7: Media habits',
      options: ['one', 'two', 'three', 'four', 'five'],
      decisionTask: 'Agree on the best way to spend free time.',
    })],
    ['targetPhrase', ''],
    ['saveKey', extras.saveKey ?? null], ['again', extras.again ? '1' : null],
  ]);
  if (extras.noAudio) values.delete('audio');
  return {
    headers: new Headers({
      'x-fluency-data-owner': USER,
      'x-fluency-data-generation': GEN,
      'x-fluency-upload-epoch-explicit': '1',
    }),
    formData: async () => ({ get: (key) => values.get(key) ?? null }),
  };
}

test('a spoken turn is reserved, transcribed, answered, uploaded and finalised in order', async () => {
  const { POST, events, turns, objects } = fixture();
  const res = await POST(turnRequest());
  assert.equal(res.status, 200);
  assert.equal(res.body.turnId, TURN);
  assert.equal(res.body.href, `/api/speaking/part3/recording/${TURN}`);
  assert.equal(res.body.transcript, 'I think the first option is best because it is cheap.');
  assert.equal(res.body.reply, 'What about the second option? It is faster.');
  assert.equal(res.body.turnIndex, 1);
  assert.ok(!JSON.stringify(res.body).includes(`${USER}/part3/`), 'the browser never receives the Storage key');
  assert.ok(!JSON.stringify(res.body).includes('.webm'), 'no file extension leaks into the response');

  const order = events.map((e) => e[0]);
  const guardAt = order.indexOf('guard');
  const reserveAt = order.indexOf('reserve_speaking_part3_turn');
  const whisperAt = order.indexOf('whisper');
  const chatAt = order.indexOf('chat');
  const uploadAt = order.indexOf('upload');
  const finishAt = order.findIndex((n) => n === 'finish_speaking_part3_upload');
  assert.ok(guardAt >= 0 && guardAt < reserveAt, 'quota guard precedes the reservation');
  // Task 34c · E2: a Part 3 conversation is charged once, on its first turn.
  assert.deepEqual(events[guardAt].slice(1), ['/api/speaking/evaluate', 4], 'one charge for the whole conversation, on the first turn');
  assert.ok(reserveAt < whisperAt && whisperAt < chatAt && chatAt < uploadAt && uploadAt < finishAt);

  const reserve = events[reserveAt][1];
  assert.deepEqual({ p_user_id: reserve.p_user_id, p_week_number: reserve.p_week_number, p_turn_id: reserve.p_turn_id, p_extension: reserve.p_extension },
    { p_user_id: USER, p_week_number: 7, p_turn_id: TURN, p_extension: 'webm' });
  const upload = events[uploadAt];
  assert.equal(upload[1], `${USER}/part3/7/${TURN}.webm`);
  assert.equal(upload[2].contentType, 'audio/webm');
  assert.equal(upload[2].upsert, false);
  assert.equal(upload[2].metadata.data_deletion_generation, GEN);
  assert.equal(upload[2].metadata.data_deletion_client, 'v1');
  const finish = events[finishAt][1];
  assert.equal(finish.p_success, true);
  assert.equal(finish.p_transcript, res.body.transcript);
  assert.equal(finish.p_reply, res.body.reply);
  assert.equal(turns.get(TURN).status, 'ready');
  assert.ok(objects.has(`${USER}/part3/7/${TURN}.webm`));
  assert.match(res.headers['cache-control'], /no-store/);
  assert.equal(res.headers['X-AI-Units-Charged'], '4');
});

test('trying to save a turn again gives back the saved turn, with no second turn and no new AI call', async () => {
  const f = fixture();
  const saveKey = randomUUID();
  const first = await f.POST(turnRequest({ saveKey }));
  const callsBefore = f.events.filter(([name]) => ['guard', 'whisper', 'chat', 'upload'].includes(name)).length;
  const again = await f.POST(turnRequest({ saveKey, again: true }));
  assert.equal(again.status, 200);
  for (const field of ['turnId', 'transcript', 'reply', 'href', 'turnsUsed']) assert.equal(again.body[field], first.body[field], field);
  assert.equal(f.turns.size, 1);
  assert.equal(f.events.filter(([name]) => ['guard', 'whisper', 'chat', 'upload'].includes(name)).length, callsBefore);
  // A different recording is a new turn.
  assert.notEqual((await f.POST(turnRequest({ saveKey: randomUUID(), again: true }))).body.turnId, first.body.turnId);
});

test('the partner prompt carries the sanitized discuss-and-decide block', async () => {
  const { POST, events } = fixture();
  await POST(turnRequest());
  const chat = events.find((e) => e[0] === 'chat');
  assert.equal(chat[2], true, 'the system prompt has the discuss block');
});

test('a Spanish recording gets an English translation prompt and is marked as not an English answer', async () => {
  const { POST, events } = fixture({
    transcript: 'Creo que no es el mejor momento.',
    reply: "Can you say that in English? Try: I don't think it's the best time.",
  });
  const res = await POST(turnRequest());
  assert.equal(res.status, 200);
  assert.equal(res.body.countsAsEnglish, false);
  assert.equal(res.body.reply, "Can you say that in English? Try: I don't think it's the best time.");
  const chat = events.find((event) => event[0] === 'chat');
  assert.match(chat[3][0].content, /If the learner speaks in Spanish or any other language/);
});

test('the learner can lead the discussion back to the food budget', async () => {
  const { POST, events } = fixture({ transcript: "Let's talk about the food budget.", reply: 'Let us talk about the food budget. How much should we spend?' });
  const response = await POST(turnRequest({ discuss: {
    topic: 'Making a shared flat work well',
    options: ['cleaning rota', 'quiet hours', 'shared food budget', 'guest rules', 'group chat'],
    decisionTask: 'Agree on the two most important.',
  } }));
  assert.equal(response.body.reply, 'Let us talk about the food budget. How much should we spend?');
  const chat = events.find((event) => event[0] === 'chat');
  assert.match(chat[3][0].content, /respond to their point, add a not-yet-discussed option when possible, and help compare options/);
});

test('the spoken route gives one natural recast and never talks about spelling', async () => {
  const dates = fixture({ transcript: "Let's go in end of June…", reply: 'June is the right spelling. Which week works?' });
  const dateReply = await dates.POST(turnRequest());
  assert.equal(dateReply.body.reply, 'At the end of June — good idea. Which week suits everyone?');
  assert.doesNotMatch(dateReply.body.reply, /spelling/i);
  assert.ok((dateReply.body.reply.match(/[.!?](?:\\s|$)/g) ?? []).length <= 2);

  const food = fixture({ transcript: 'one shot every week', reply: 'What do you mean?' });
  const foodReply = await food.POST(turnRequest({ discuss: {
    topic: 'Making a shared flat work well',
    options: ['cleaning rota', 'quiet hours', 'shared food budget', 'guest rules', 'group chat'],
    decisionTask: 'Agree on the two most important.',
  } }));
  assert.equal(foodReply.body.reply, 'One shop a week — good idea. Would that work for everyone?');
});

test('an explicit agreement produces the final summary and ends the conversation', async () => {
  const { POST, events } = fixture({ transcript: "Yeah, let's agree on the beach." });
  const response = await POST(turnRequest({
    messages: [
      { role: 'assistant', content: 'At the end of June — good idea. Which week suits everyone?' },
    ],
    discuss: {
      topic: 'Planning a class day trip',
      options: ['beach', 'museum', 'mountain walk', 'food market', 'historic town'],
      decisionTask: 'Agree on one.',
    },
  }));
  assert.equal(response.status, 200);
  assert.equal(response.body.reply, "Great, we've agreed on the beach, at the end of June. Tap “Finish and get feedback” when you're ready.");
  assert.equal(response.body.countsAsEnglish, true);
  const followUp = await POST(turnRequest({
    messages: [
      { role: 'assistant', content: response.body.reply },
      { role: 'user', content: "Yeah, let's agree on the beach." },
    ],
  }));
  assert.equal(followUp.status, 409);
  assert.match(followUp.body.error, /already reached its decision/);
  assert.equal(events.filter((event) => event[0] === 'reserve_speaking_part3_turn').length, 1, 'no recording turn is reserved after agreement');
});

test('signed-out, missing audio and denied quota never reserve a key', async () => {
  const signedOut = fixture({ user: null });
  const unauth = await signedOut.POST(turnRequest());
  assert.equal(unauth.status, 401);
  assert.equal(signedOut.events.filter((e) => e[0] === 'reserve_speaking_part3_turn').length, 0);

  const noAudio = fixture();
  const missing = await noAudio.POST(turnRequest({ noAudio: true }));
  assert.equal(missing.status, 400);
  assert.equal(noAudio.events.some((e) => e[0] === 'reserve_speaking_part3_turn'), false);

  const denied = fixture({ denyQuota: true });
  const limited = await denied.POST(turnRequest());
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error, 'Daily limit reached.');
  assert.equal(denied.events.some((e) => e[0] === 'reserve_speaking_part3_turn'), false, 'no key is allocated when quota is denied');
  assert.equal(denied.events.some((e) => e[0] === 'upload'), false);
});

test('a failed reservation is a 409 and allocates nothing further', async () => {
  const { POST, events } = fixture({ reserveError: true });
  const res = await POST(turnRequest());
  assert.equal(res.status, 409);
  assert.equal(events.some((e) => e[0] === 'upload'), false);
});

test('an upload failure closes the reservation and removes the key', async () => {
  const { POST, events, turns, objects } = fixture({ uploadError: true });
  const res = await POST(turnRequest());
  assert.equal(res.status, 503);
  const finish = events.filter((e) => e[0] === 'finish_speaking_part3_upload').map((e) => e[1]);
  assert.deepEqual(finish.map((f) => f.p_success), [false], 'the finally block closes the reservation as failed');
  assert.equal(turns.get(TURN).status, 'failed');
  assert.equal(objects.has(`${USER}/part3/7/${TURN}.webm`), false);
  assert.ok(events.some((e) => e[0] === 'remove' && e[1] === `${USER}/part3/7/${TURN}.webm`));
});

test('undetected speech is a 400 and still closes the reservation', async () => {
  const { POST, events, turns } = fixture({ transcript: '' });
  const res = await POST(turnRequest());
  assert.equal(res.status, 400);
  // Task 34 B2: no-speech message is explicit and B1-B2 friendly.
  assert.match(res.body.error, /didn't hear enough/i);
  assert.equal(events.some((e) => e[0] === 'upload'), false, 'nothing is stored when there is no speech');
  const finish = events.filter((e) => e[0] === 'finish_speaking_part3_upload').map((e) => e[1]);
  assert.deepEqual(finish.map((f) => f.p_success), [false]);
  assert.equal(turns.get(TURN).status, 'failed');
});

test('a prompt-echo transcript is rejected as no speech and creates no turn', async () => {
  const { POST, events, turns } = fixture({ transcript: 'Do not add commentary.' });
  const res = await POST(turnRequest());
  assert.equal(res.status, 400);
  assert.match(res.body.error, /didn't hear enough/i);
  assert.equal(events.some((e) => e[0] === 'upload'), false, 'nothing is stored for a prompt echo');
  assert.equal(events.some((e) => e[0] === 'chat.completions.create'), false, 'echo is never sent to the partner');
  const finish = events.filter((e) => e[0] === 'finish_speaking_part3_upload').map((e) => e[1]);
  assert.deepEqual(finish.map((f) => f.p_success), [false]);
  assert.equal(turns.get(TURN).status, 'failed');
});

test('an invalid week falls back to the current learner week', async () => {
  const { POST, events } = fixture();
  const res = await POST(turnRequest({ weekNumber: '99' }));
  assert.equal(res.status, 200);
  assert.equal(res.body.weekNumber, 9);
  const reserve = events.find((e) => e[0] === 'reserve_speaking_part3_turn')[1];
  assert.equal(reserve.p_week_number, 9);
});

test('a generic fallback after a direct learner question triggers one retry and a specific recovery', async () => {
  const { POST, events } = fixture({ reply: 'I see. Could you tell me a little more?', transcript: 'What do you think?' });
  const response = await POST(turnRequest({ messages: [{ role: 'assistant', content: 'I think the first option could work.' }] }));
  assert.equal(response.status, 200);
  assert.equal(events.filter(([name]) => name === 'chat').length, 2, 'one original request and exactly one retry');
  const retry = events.filter(([name]) => name === 'chat')[1];
  assert.match(retry[3][0].content, /answering their question first/);
  assert.doesNotMatch(response.body.reply, /I see\. Could you tell me a little more/i);
  assert.match(response.body.reply, /I think .* because/);
});


test('turn uses 120B and automatically falls back to 20B on provider failure', async () => {
  const { POST, events } = fixture({ primaryChatFails: true });
  const res = await POST(turnRequest());
  assert.equal(res.status, 200);
  assert.deepEqual(events.filter(e => e[0] === 'chat').map(e => e[1]), [PARTNER_MODEL, PARTNER_FALLBACK_MODEL]);
});

// Task 47 · item 7: Part 3 uses the same provider path as every other part.
const geminiAnswer = (text, finishReason = 'STOP') => async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }) });

test('provider gemini: the partner receives Gemini\'s words (errors kept), Whisper runs alongside', async () => {
  const { POST, events } = fixture({ gemini: geminiAnswer('I think the first option are best because it is cheap.') });
  const res = await POST(turnRequest());
  assert.equal(res.status, 200);
  assert.equal(res.body.transcript, 'I think the first option are best because it is cheap.');
  const names = events.map((e) => e[0]);
  assert.ok(names.includes('gemini') && names.includes('whisper'), 'both providers are called');
  assert.ok(names.indexOf('chat') > names.indexOf('gemini'));
  const chat = events.find((e) => e[0] === 'chat');
  assert.match(chat[3].at(-1).content, /the first option are best/);
  const log = events.find((e) => e[0] === 'transcription-log')[1];
  assert.deepEqual([log.provider, log.reason], ['gemini', null]);
});

test('provider gemini: a bare <noise> answer falls back to Whisper for the partner', async () => {
  const { POST, events } = fixture({ gemini: geminiAnswer('<noise>') });
  const res = await POST(turnRequest());
  assert.equal(res.status, 200);
  assert.equal(res.body.transcript, 'I think the first option is best because it is cheap.');
  const log = events.find((e) => e[0] === 'transcription-log')[1];
  assert.deepEqual([log.provider, log.reason], ['whisper', 'bare_tag']);
});

test('a repeated week: turn 13 is the first of 12, not the last', async () => {
  // 0110 counts the turns itself.
  const counted = await fixture({ nextIndex: 13, turnsUsed: 1 }).POST(turnRequest());
  assert.deepEqual([counted.body.turnIndex, counted.body.turnsUsed, counted.body.turnsRemaining], [13, 1, 11]);
  // An older schema does not, so the route counts this week's turns.
  const older = await fixture({ nextIndex: 5 }).POST(turnRequest());
  assert.deepEqual([older.body.turnIndex, older.body.turnsUsed, older.body.turnsRemaining], [5, 1, 11]);
});
