import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { enforceAiUsage } from '@/lib/b1b2/ai-guard';
import { logAiRequest } from '@/lib/b1b2/observability';
import { reportProviderFailure } from '@/lib/b1b2/provider-failure-response';
import { sanitizeLearnerText } from '@/lib/b1b2/prompt-guard';
import { checkRewriteWithAi, REWRITE_CHECK_MODEL, type RewriteExercise } from '@/lib/b1b2/rewrite-ai-check';
import { learnerGrammarReason } from './learner-grammar-reasons.mjs';
import {
  OTHER_PREFIX,
  UNCHECKED_PREFIX,
  needsAnotherVersion,
  openAnswerPractises,
  openAnswerTask,
  provenWrongAnswer,
  savedOpenAnswerNotice,
  usesRequiredWords,
  type OpenAnswerNotice,
  type OpenItem,
} from './open-answer.mjs';

/**
 * Ask the shared AI check about one exercise answer the word rules could not
 * decide, with the learner's allowance and the usual log line.
 *
 *   right      The answer is correct, even if it is not our model answer.
 *   other      Good English that does not do this exercise.
 *   wrong      The AI found a mistake; `reason` says which one.
 *   unchecked  No verdict: AI down, not set up, or no allowance left today.
 *   wait       Too many checks in one minute: `response` asks the learner to
 *              wait a few seconds. Nothing is saved and no try is used.
 */
export type OpenAnswerResult =
  | { outcome: 'right' | 'other' | 'unchecked'; headers: Record<string, string> }
  | { outcome: 'wrong'; reason: string; headers: Record<string, string> }
  | { outcome: 'wait'; response: Response; headers: Record<string, string> };

export async function checkOpenAnswer({
  client, endpoint, original, reference, answer, exercise, reason = '',
}: {
  /** The learner's own client: the allowance is counted for the signed-in learner. */
  client: SupabaseClient;
  endpoint: string;
  original: string;
  reference: string;
  answer: string;
  exercise: RewriteExercise;
  /** The authored reason, used when the AI's own reason is not safe to show. */
  reason?: string;
}): Promise<OpenAnswerResult> {
  const startedAt = Date.now();
  const { text } = sanitizeLearnerText(answer, 600);
  let headers: Record<string, string> = {};
  const log = (statusCode: number, extra: { errorMessage?: string; promptTokens?: number; completionTokens?: number } = {}) => logAiRequest(client, {
    endpoint, model: REWRITE_CHECK_MODEL, statusCode, latencyMs: Date.now() - startedAt, inputChars: text.length, ...extra,
  }, true);

  // Never charge a learner when there is no checker.
  if (!process.env.GROQ_API_KEY) {
    await log(503, { errorMessage: 'AI checker is not configured' });
    return { outcome: 'unchecked', headers };
  }
  try {
    const guard = await enforceAiUsage(client, '/api/review/check-rewrite', 1);
    headers = guard.headers;
    if (!guard.allowed) {
      return guard.limit === 'minute' && guard.response
        ? { outcome: 'wait', response: guard.response, headers }
        : { outcome: 'unchecked', headers };
    }
    const verdict = await checkRewriteWithAi({
      original, reference, category: exercise.practises, rewrite: text, fallbackReason: reason, exercise,
    });
    if (!verdict) {
      await log(503, { errorMessage: 'AI checker returned no verdict' });
      return { outcome: 'unchecked', headers };
    }
    await log(200, { promptTokens: verdict.promptTokens, completionTokens: verdict.completionTokens });
    if (verdict.fixed) return { outcome: 'right', headers };
    return verdict.correctEnglish ? { outcome: 'other', headers } : { outcome: 'wrong', reason: verdict.reason, headers };
  } catch (error) {
    // The provider's own words stay out of the page. The log keeps them, and
    // the owner gets the usual alert for a fault a learner cannot retry away.
    const { errorMessage } = await reportProviderFailure({ admin: client, endpoint, model: REWRITE_CHECK_MODEL, error, workSaved: true });
    await log(503, { errorMessage });
    return { outcome: 'unchecked', headers };
  }
}

/**
 * Keep an answer that has no mark next to the normal attempts. `correct` is
 * true so that no report can read it as a mistake; the prefix in `item_id`
 * says that it is not a mark.
 */
async function saveOpenAnswer(
  admin: SupabaseClient,
  { userId, week, id, answer, prefix }: { userId: string; week: number; id: string; answer: string; prefix: string },
): Promise<boolean> {
  const { error } = await admin.from('week_grammar_attempts').insert({
    user_id: userId, week_number: week, item_id: `${prefix}${id}`, answer, correct: true,
  });
  if (error) console.error('[open-answer] Could not save an answer without a mark:', error.message);
  return !error;
}

/** The `unchecked:` and `other:` rows for one item, oldest first, or null when they cannot be read. */
export async function readOpenAnswers(
  admin: SupabaseClient,
  { userId, week, id }: { userId: string; week: number; id: string },
): Promise<{ item_id: string; answer: unknown }[] | null> {
  const { data, error } = await admin.from('week_grammar_attempts')
    .select('item_id,answer')
    .eq('user_id', userId)
    .eq('week_number', week)
    .in('item_id', [`${UNCHECKED_PREFIX}${id}`, `${OTHER_PREFIX}${id}`])
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  return error ? null : (data ?? []) as { item_id: string; answer: unknown }[];
}

export type OpenAnswerJudgement =
  /** Correct, or good English that does not do the exercise, or no verdict. */
  | { kind: 'right' | 'other' | 'unchecked'; headers: Record<string, string> }
  /** `reason` is what the AI found; null when the word rules proved the mistake. */
  | { kind: 'wrong'; reason: string | null; headers: Record<string, string> }
  /** Wait a few seconds: send this response as it is. Nothing was saved. */
  | { kind: 'response'; response: Response };

/**
 * Judge one weekly answer that does not match an authored one: the word rules
 * first, then the shared AI check. Nothing is saved here.
 */
export async function judgeOpenAnswer({ client, endpoint, item, answer }: {
  client: SupabaseClient;
  endpoint: string;
  item: OpenItem;
  answer: string;
}): Promise<OpenAnswerJudgement> {
  // A copied question, or the right grammar with words missing, needs no AI.
  if (needsAnotherVersion(item, answer)) return { kind: 'other', headers: {} };
  if (provenWrongAnswer(item, answer)) return { kind: 'wrong', reason: null, headers: {} };
  const checked = await checkOpenAnswer({
    client,
    endpoint,
    original: item.prompt,
    reference: String(item.key),
    answer,
    exercise: { task: openAnswerTask(item), practises: openAnswerPractises(item) },
    reason: learnerGrammarReason(item) ?? '',
  });
  const { headers } = checked;
  if (checked.outcome === 'wait') return { kind: 'response', response: checked.response };
  if (checked.outcome === 'wrong') return { kind: 'wrong', reason: checked.reason, headers };
  if (checked.outcome === 'right' && usesRequiredWords(item, answer) === false) return { kind: 'other', headers };
  return { kind: checked.outcome, headers };
}

export type OpenAnswerDecision =
  | Exclude<OpenAnswerJudgement, { kind: 'right' | 'other' | 'unchecked' }>
  | { kind: 'right'; headers: Record<string, string> }
  /** Not a mark and not a try: saved, and the learner can change it or go on. */
  | { kind: 'notice'; notice: OpenAnswerNotice; headers: Record<string, string> }
  | { kind: 'save-failed' };

/**
 * `judgeOpenAnswer` for a weekly exercise: an answer without a mark is saved
 * here. The caller accepts authored answers first and saves a normal attempt.
 */
export async function decideOpenAnswer({
  client, admin, endpoint, userId, week, item, answer, saved, rowId = item.id,
}: {
  client: SupabaseClient;
  admin: SupabaseClient;
  endpoint: string;
  userId: string;
  week: number;
  item: OpenItem;
  answer: string;
  /** This item's earlier answers without a mark, from `readOpenAnswers`. */
  saved: { item_id: string; answer: unknown }[];
  /** `fix:<id>` inside "Fix your mistakes". */
  rowId?: string;
}): Promise<OpenAnswerDecision> {
  const judged = await judgeOpenAnswer({ client, endpoint, item, answer });
  if (judged.kind === 'response' || judged.kind === 'wrong') return judged;
  const { kind, headers } = judged;
  if (kind === 'right') return { kind, headers };
  const prefix = kind === 'other' ? OTHER_PREFIX : UNCHECKED_PREFIX;
  if (!await saveOpenAnswer(admin, { userId, week, id: rowId, answer, prefix })) return { kind: 'save-failed' };
  const notice = savedOpenAnswerNotice(item, [...saved, { item_id: `${prefix}${rowId}`, answer }]);
  return notice ? { kind: 'notice', notice, headers } : { kind: 'save-failed' };
}
