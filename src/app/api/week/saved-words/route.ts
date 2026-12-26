import { NextResponse } from 'next/server';
import { AI_TIME_LIMITS, createGroqClient } from '@/lib/b1b2/groq-client';
import { z } from 'zod';
import { createServerSupabase } from '@/utils/supabase/server';
import { createAdminSupabase } from '@/utils/supabase/admin';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { unitsFor } from '@/lib/b1b2/ai-usage-costs.mjs';
import { createGroqJsonCompletion } from '@/lib/b1b2/groq-json';
import { logAiRequest } from '@/lib/b1b2/observability';
import { reportProviderFailure } from '@/lib/b1b2/provider-failure-response';
import { readWordMeaning, WORD_MEANING_MODEL, WORD_MEANING_SETTINGS, wordMeaningMessages } from '@/lib/b1b2/word-meaning-prompt.mjs';
import { LEARNER_MESSAGES } from '@/lib/curriculum/learner-messages.mjs';
import { checkWeekOpen } from '@/lib/curriculum/week-access';
import { loadLearnerWeek } from '@/lib/curriculum/learner-week';
import { courseText } from '@/lib/curriculum/course-text';
import { countSavedThisWeek, meaningForSavedWord, readSavedWord, removeSavedWord, savedWordView, saveWord } from '@/lib/curriculum/saved-words.mjs';

/**
 * Save a word from a course text (task 49 · 6.1–6.5).
 *
 *   save     the browser names a text and a word number, never a word
 *   look     read a saved word again; never asks the AI
 *   meaning  the stored meaning, the course's own, or one AI request (1 unit)
 *   remove   Undo, and Remove in My work
 *
 * A meaning is stored and sent only when the text's questions are finished, and
 * a word can be taken from a transcript only when that transcript is open.
 */
const ENDPOINT = '/api/week/saved-words';
/** The database accepts a fixed list of usage names; this one is for short checks. */
const QUOTA_ENDPOINT = '/api/review/check-rewrite';
const MODEL_ID = WORD_MEANING_MODEL;

const RequestSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('save'),
    week: z.number().int().min(1).max(32),
    skill: z.enum(['reading', 'listening']),
    position: z.number().int().min(0).max(5000),
  }),
  z.strictObject({ action: z.enum(['look', 'meaning', 'remove']), id: z.string().uuid() }),
]);

type Client = NonNullable<Awaited<ReturnType<typeof createServerSupabase>>>;

const reply = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const saveFailed = (status = 503) => reply({ error: LEARNER_MESSAGES.saveFailed }, status);

/** Are this text's questions finished? Null when the week has no such text. */
async function textFinished(week: number, skill: 'reading' | 'listening') {
  const content = await loadLearnerWeek(week);
  if (!content) return null;
  return skill === 'reading' ? content.readingSupport.questionsAnswered : content.listeningSupport.transcriptUnlocked;
}

/** One AI request for one word: a unit first, then the answer, checked. */
async function askForMeaning(client: Client, sentence: string, word: number) {
  const startedAt = Date.now();
  const log = { endpoint: ENDPOINT, model: MODEL_ID, statusCode: 200, inputChars: sentence.length, promptTokens: 0, completionTokens: 0, errorMessage: null as string | null };
  try {
    const guard = await enforceAiUsage(client, QUOTA_ENDPOINT, unitsFor(ENDPOINT));
    if (!guard.allowed) {
      log.statusCode = guard.response?.status ?? 503;
      return { problem: log.statusCode === 429 ? 'allowance' as const : 'failed' as const };
    }
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) throw Object.assign(new Error('GROQ_API_KEY is not configured'), { status: 401 });
    const completion = await createGroqJsonCompletion(createGroqClient({ apiKey, totalMs: AI_TIME_LIMITS.shortRequestMs }), {
      ...WORD_MEANING_SETTINGS, messages: wordMeaningMessages(sentence, word),
      accept: (parsed) => readWordMeaning(parsed, sentence, word) !== null,
    });
    log.model = completion.modelUsed;
    log.promptTokens = completion.promptTokens;
    log.completionTokens = completion.completionTokens;
    const answer = readWordMeaning(completion.parsed, sentence, word);
    if (answer) return answer;
    log.statusCode = 502;
    log.errorMessage = 'The meaning did not fit the sentence';
    return { problem: 'failed' as const };
  } catch (error) {
    // The word and its sentence are saved already; only the meaning is missing.
    const reported = await reportProviderFailure({ admin: client, endpoint: ENDPOINT, model: MODEL_ID, error, workSaved: true });
    log.statusCode = 503;
    log.errorMessage = reported.errorMessage;
    return { problem: 'failed' as const };
  } finally {
    await logAiRequest(client, { ...log, latencyMs: Date.now() - startedAt }, true);
  }
}

export async function POST(request: Request) {
  const client = await createServerSupabase();
  const user = client ? (await client.auth.getUser()).data.user : null;
  if (!client || !user) return reply({ error: 'Sign in to save words.' }, 401);
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return saveFailed(400);
  const body = parsed.data;

  if (body.action === 'remove') {
    const removed = await removeSavedWord(client, body.id);
    if (!removed.supported) return reply({ supported: false });
    if (!removed.ok) return saveFailed();
    return reply({ supported: true, removed: removed.removed, count: await countSavedThisWeek(client, user.id) });
  }

  const admin = createAdminSupabase();
  if (!admin) {
    console.error('[saved-words] admin client is not configured');
    return saveFailed();
  }

  if (body.action === 'save') {
    const { week, skill, position } = body;
    const access = await checkWeekOpen({ client, userId: user.id, week });
    if (!access.ok) return access.status === 403 ? reply({ error: access.error }, 403) : saveFailed();
    const finished = await textFinished(week, skill);
    const source = courseText(week, skill);
    if (finished === null || !source) return saveFailed(404);
    // The transcript is closed: its words cannot be read out one by one.
    if (skill === 'listening' && !finished) return reply({ error: 'Please check every answer first.' }, 403);
    const saved = await saveWord({ client, admin, userId: user.id, week, skill, position, finished, ...source });
    if (!saved.supported) return reply({ supported: false });
    if (saved.invalid) return saveFailed(400);
    if (!saved.ok && !saved.refused) return saveFailed();
    return reply({
      supported: true, word: saved.word ?? null, refused: saved.refused ?? null, term: saved.term ?? null,
      locked: !finished, count: await countSavedThisWeek(client, user.id),
    });
  }

  const { supported, ok, row } = await readSavedWord(client, user.id, body.id);
  if (!supported) return reply({ supported: false });
  if (!ok) return saveFailed();
  if (!row || row.source !== 'personal' || (row.status !== 'active' && row.status !== 'waiting')) return saveFailed(404);
  if (body.action === 'meaning') {
    // Reading the learner's own word again needs no open week; a new meaning
    // comes from the course or the AI, so it does.
    const access = await checkWeekOpen({ client, userId: user.id, week: row.week_number });
    if (!access.ok) return access.status === 403 ? reply({ error: access.error }, 403) : saveFailed();
  }
  const finished = await textFinished(row.week_number, row.skill);
  if (row.meaning || !finished || body.action === 'look') return reply({ supported: true, word: savedWordView(row), locked: !finished });
  const source = courseText(row.week_number, row.skill);
  if (!source || row.text_start === null) return reply({ supported: true, word: savedWordView(row), problem: 'failed' });
  const result = await meaningForSavedWord({
    client, admin, userId: user.id, row, ...source, ask: (sentence, word) => askForMeaning(client, sentence, word),
  });
  return reply({
    supported: true, word: result.word ?? null, problem: result.problem ?? null, term: result.term ?? null,
    ...(result.word ? {} : { count: await countSavedThisWeek(client, user.id) }),
  });
}
