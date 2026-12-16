/**
 * The Part 3 reply logic of src/app/api/speaking/part3/turn/route.ts at main
 * 537fd3d (before task 41), so the eval can measure the old model-vs-fallback
 * rate next to the new one. Eval-only.
 */
import { safeChatReply } from './chat-language.mjs';
import { agreementReply, isAgreementSummary, recastPartnerReply } from './part3-partner-behaviour.mjs';
import { helpfulPart3Fallback, isGenericPart3Fallback, part3RetryInstruction, shouldRetryPart3Fallback } from './part3-feedback.mjs';
import { decisionChangeReply, regulatePartnerReply } from './part3-partner-guard.mjs';

const TEMPLATES = ['I see. Could you tell me a little more?', "That's interesting. Which option do you think is best for us?"];

/** @returns {Promise<{ reply: string, source: 'model'|'model-retry'|'fallback'|'rule', modelCalls: number, partnerFallbackUsed: boolean }>} */
export async function legacyPart3Turn({ complete, systemPrompt, learnerTurn: transcript, messages, options, decisionTask, scenario, week }) {
  let modelCalls = 0;
  let partnerFallbackUsed = false;
  const call = async (system) => { modelCalls++; const r = await complete(system, messages); partnerFallbackUsed ||= Boolean(r.fallbackUsed); return r.text; };
  let modelReply = await call(systemPrompt);
  let retried = false;
  const agreedReply = agreementReply({ transcript, messages, options, decisionTask });
  const recastReply = recastPartnerReply({ transcript, options });
  const changedReply = !agreedReply && !recastReply ? decisionChangeReply({ transcript, messages, options }) : null;
  const replyContext = { learnerTurn: transcript, history: messages, options, helpfulFallback: helpfulPart3Fallback };
  let reply = safeChatReply(agreedReply || recastReply || changedReply || modelReply, week, replyContext);
  if (!agreedReply && !recastReply && shouldRetryPart3Fallback({ reply, learnerTurn: transcript, history: messages })) {
    modelReply = await call(`${systemPrompt}\n\n${part3RetryInstruction({ learnerTurn: transcript, options, history: messages })}`);
    retried = true;
    reply = safeChatReply(modelReply, week, replyContext);
    if (isGenericPart3Fallback(reply)) reply = safeChatReply(helpfulPart3Fallback({ learnerTurn: transcript, options, history: messages }), week, replyContext);
  }
  if (!agreedReply && isAgreementSummary(reply)) reply = safeChatReply(helpfulPart3Fallback({ learnerTurn: transcript, options, history: messages }), week, replyContext);
  if (!agreedReply && !recastReply && !changedReply) {
    reply = safeChatReply(regulatePartnerReply({ reply, messages, learnerTurn: transcript, options, scenario, decisionTask }), week, replyContext);
  }
  const fallbackText = helpfulPart3Fallback({ learnerTurn: transcript, options, history: messages });
  const source = agreedReply || recastReply || changedReply || /Tap “Finish and get feedback”\.$/.test(reply) && /^We('ve talked| have compared)/.test(reply)
    ? 'rule'
    : reply === fallbackText || reply.startsWith(fallbackText) || TEMPLATES.includes(reply) || TEMPLATES.some((t) => reply.startsWith(t))
      ? 'fallback'
      : retried ? 'model-retry' : 'model';
  return { reply, source, modelCalls, partnerFallbackUsed };
}
