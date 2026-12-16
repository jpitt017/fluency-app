/** Shared prompt and deterministic guard for the conversational partner. */
export function languageRules(week) {
  const stage = week <= 8
    ? 'Use mostly B1 vocabulary and short sentences. Use at most one new B2 phrase per turn. No sentence may exceed 20 words.'
    : week <= 16 ? 'Use language suitable for B1+ learners.' : 'Use language suitable for B2 learners.';
  return `Use British English only, including spelling and vocabulary. ${stage} If the learner seems lost or asks for clarification, say it again more simply.`;
}

export function sentencesWithinLimit(reply, limit = 20) {
  const sentences = reply.trim().split(/(?<=[.!?])\s+|\n+/u).filter(Boolean);
  return sentences.length > 0 && sentences.every((sentence) => (sentence.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []).length <= limit);
}

function turnIsClearEnough(learnerTurn = '') {
  const words = String(learnerTurn).trim().split(/\s+/).filter(Boolean);
  return words.length >= 10 || /\?/.test(String(learnerTurn));
}

function fallbackAlreadyUsed(history = []) {
  return (Array.isArray(history) ? history : []).some((item) => {
    if (item?.role !== 'assistant') return false;
    const t = String(item.content ?? '').toLowerCase();
    return /could you tell me (?:a little )?more/.test(t) || /^i see[.!?]?$/.test(t.trim());
  });
}

export function safeChatReply(reply, week, context = {}) {
  const text = reply?.trim();
  const sentenceCount = text?.split(/(?<=[.!?])\s+|\n+/u).filter(Boolean).length ?? 0;
  if (!text || sentenceCount > 2 || (week <= 8 && !sentencesWithinLimit(text))) {
    const learnerTurn = String(context?.learnerTurn ?? '');
    const history = Array.isArray(context?.history) ? context.history : [];
    // E1: never "tell me more" after a clear turn (10+ words or question),
    // and never twice in the whole conversation.
    if (turnIsClearEnough(learnerTurn) || fallbackAlreadyUsed(history)) {
      const options = Array.isArray(context?.options) ? context.options : [];
      if (options.length > 0 && typeof context.helpfulFallback === 'function') {
        return context.helpfulFallback({ learnerTurn, options, history });
      }
      // Last resort: answer-like, not a "tell me more" template.
      return "That's interesting. Which option do you think is best for us?";
    }
    return 'I see. Could you tell me a little more?';
  }
  return text;
}
