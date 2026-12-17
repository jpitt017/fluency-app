/**
 * Deterministic guardrails for the Part 3 partner reply (task 34c · D1–D6).
 *
 * The model is good at holding a conversation but drifts in predictable ways:
 * it opens with a stock template instead of answering, it proposes a decision
 * far too early, it uses "That's a good point, but" and then agrees, it
 * invents real-world facts about places it cannot know, and it asks "Anything
 * else?" after the learner has said they want to finish. Each of those is
 * checked here on the finished reply, so the same rules apply to the typed and
 * the recorded partner, and to the offline tests.
 *
 * Nothing here invents facts about the learner: every replacement is built from
 * the learner's own words, the task options, or a neutral steering line.
 */
import { helpfulPart3Fallback, isTemplateOpening, proposedOptions } from './part3-feedback.mjs';
import { optionPhrase } from './part3-option-phrase.mjs';

const SENTENCE_SPLIT = /(?<=[.!?])\s+/;

/** The one closing line after a decision (task 41 · item 3). */
export const FINISH_PROMPT = 'Tap “Finish and get feedback”.';

/**
 * Split a reply into sentences without breaking "9 a.m." or "e.g." in two, so
 * one dropped sentence never leaves half a sentence behind (D5).
 */
export function splitSentences(text) {
  const protectedText = String(text ?? '')
    .replace(/\b([ap])\.m\./gi, '$1\u0000m\u0000')
    .replace(/\be\.g\./gi, 'e\u0000g\u0000');
  return protectedText.split(SENTENCE_SPLIT)
    .map((sentence) => sentence.replace(/\u0000/g, '.').trim())
    .filter(Boolean);
}

/** The partner's turn number: 1 for the first reply, 2 for the next, and so on. */
export function partnerTurnNumber(messages = []) {
  return (Array.isArray(messages) ? messages : []).filter((message) => message?.role === 'assistant').length + 1;
}

/** Did the learner propose a shared decision themselves? */
export function learnerProposed(text) {
  return /\b(?:shall we (?:go with|choose|pick)|let'?s (?:go with|go for|choose|pick)|do you want to (?:pick|choose|go with)|we should (?:choose|pick|go with)|i think we should (?:choose|pick))\b/i.test(String(text ?? ''));
}

/** How many times has the partner already proposed a decision? */
export function proposalCount(messages = []) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.role === 'assistant' && /\b(?:so,?\s*shall we go with|shall we (?:choose|pick)|do you want to pick|let'?s go with)\b/i.test(String(message.content ?? '')))
    .length;
}

const PROPOSAL = /\b(?:so,?\s*shall we go with|shall we (?:choose|pick)|do you want to pick|let'?s (?:go with|choose|pick))\b/i;

/** Real-world detail the partner cannot know: a named street, opening times, a price. */
const INVENTED_DETAIL = [
  /\b(?:on|in|at)\s+[A-Z][\p{L}'-]+\s+(?:Street|Road|Avenue|Square|Lane|Boulevard)\b/u,
  /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/i,
  /\b(?:opens?|closes?|starts?|finishes?)\s+at\b/i,
  /[£$€]\s?\d/,
  /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+at\s+\d/i,
];

function knownFacts({ scenario = '', options = [], messages = [], learnerTurn = '' }) {
  return [scenario, learnerTurn, ...(Array.isArray(options) ? options : []), ...(Array.isArray(messages) ? messages.map((message) => message?.content ?? '') : [])]
    .join(' ')
    .toLowerCase();
}

function inventsFacts(sentence, known) {
  return INVENTED_DETAIL.some((pattern) => {
    const match = pattern.exec(sentence);
    if (!match) return false;
    return !known.includes(match[0].toLowerCase());
  });
}

const ASKING_TO_FINISH = /\b(?:let'?s finish|let'?s stop|i'?m done|i'?m finished|that'?s (?:it|all|everything)|can we finish|shall we finish|finish here|we'?re done|time'?s up)\b/i;

/** "That's a good point, but …" must introduce a real disagreement. */
function fixFalseDisagreement(sentence) {
  const match = /\b(?:that'?s|that is)\s+(?:a\s+)?(?:good|great|fair|valid)\s+point,?\s+but\s+(.+)$/i.exec(sentence);
  if (!match) return sentence;
  const rest = match[1].trim();
  // A "but" clause only disagrees when it carries a contrast: a different
  // preference, a downside, a comparison. "…, but I like the museum too" is
  // agreement wearing a disagreement, so the "but" is dropped.
  const contrasts = /\b(?:better|worse|prefer|rather|instead|however|though|more|less|fewer|expensive|cheaper|costly|crowded|quiet|noisy|far|further|closer|difficult|hard|easy|worry|worried|problem|downside|risk|but i (?:don'?t|do not|can'?t)|not sure|disagree|depends|on the other hand|whereas|while)\b/i.test(rest);
  const agrees = /^(?:i\s+agree|yes|yeah|i\s+think\s+so|you'?re\s+right|that'?s\s+true|i'?d\s+agree|so\s+(?:we|let'?s)|let'?s\s+go|good\s+idea|i\s+(?:like|love|enjoy))\b/i.test(rest)
    || /\b(?:too|as well|also)\b/i.test(rest);
  if (contrasts || !agrees) return sentence;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** Strip a proposal sentence (or the proposal clause) that arrives too early. */
function stripProposal(sentence) {
  const clause = sentence.split(/\s*(?:,\s*)?(?:so,?\s*)?(?:shall we go with|shall we choose|shall we pick|do you want to pick|let'?s go with)\b/i);
  const kept = (clause[0] ?? '').trim().replace(/[,;:]+$/, '');
  return kept.split(/\s+/).filter(Boolean).length >= 3 ? `${kept}${/[.!?]$/.test(kept) ? '' : '.'}` : '';
}

function ensureQuestion(reply) {
  if (/\?/.test(reply)) return reply;
  return `${reply.replace(/[.!?]+$/, '')}. What do you think?`;
}

/**
 * The final reply the learner sees: the model's words with the drift removed.
 *
 * @param {{ reply: string, messages?: Array<{role: string, content: string}>, learnerTurn?: string,
 *           options?: string[], scenario?: string, decisionTask?: string,
 *           allowFallback?: boolean, closing?: 'question' | 'finish' }} input
 *   `allowFallback: false` returns '' instead of a rebuilt reply when nothing
 *   of the model's words survives, so the caller can count it and retry the
 *   model first (task 41 · item 2). `closing: 'finish'` ends the reply with the
 *   finish prompt and no question, for a learner's proposed decision (item 3).
 * @returns {string}
 */
export function regulatePartnerReply({
  reply, messages = [], learnerTurn = '', options = [], scenario = '', allowFallback = true, closing = 'question',
}) {
  let text = String(reply ?? '').trim();
  if (!text) return text;
  const turn = partnerTurnNumber(messages);
  const known = knownFacts({ scenario, options, messages, learnerTurn });
  const rebuild = () => (allowFallback ? helpfulPart3Fallback({ learnerTurn, options, history: messages }) : '');

  // D6: the learner asked to stop. Sum up and point at the feedback button;
  // never "Anything else?".
  if (ASKING_TO_FINISH.test(learnerTurn)) {
    // Sum up with the option the two speakers actually spent the most turns on.
    const conversation = [
      ...(Array.isArray(messages) ? messages : []).map((message) => String(message?.content ?? '')),
      String(learnerTurn ?? ''),
    ].join(' ').toLowerCase();
    const counts = new Map();
    for (const option of Array.isArray(options) ? options : []) {
      const hits = conversation.split(String(option).toLowerCase()).length - 1;
      if (hits > 0) counts.set(option, hits);
    }
    const picked = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    return `${picked ? `We've talked through the options, and ${optionPhrase(picked)} came up most.` : 'We have compared the main options.'} Tap “Finish and get feedback”.`;
  }

  // D1 + D5: one sentence at a time, so a good sentence is kept and only the
  // template or the invented detail is dropped.
  const sentences = splitSentences(text);
  const kept = [];
  let steeredBack = false;
  for (const sentence of sentences) {
    if (isTemplateOpening(sentence)) continue;
    // An invented real-world fact takes the whole sentence with it; leaving the
    // rest behind would produce half a sentence ("… we have. on Monday.").
    if (inventsFacts(sentence, known)) {
      steeredBack = true;
      continue;
    }
    const repaired = fixFalseDisagreement(sentence);
    if (repaired.trim()) kept.push(repaired.trim());
  }
  // D5: steer back to the task only when nothing usable is left.
  if (steeredBack && !kept.length) kept.push("I don't know one, but we could compare the options we have.");
  let out = kept.join(' ');

  // D2: no proposal before partner turn 5 unless the learner proposed first,
  // and never more than two proposals in the whole conversation.
  if (PROPOSAL.test(out) && !learnerProposed(learnerTurn)) {
    const already = proposalCount(messages);
    if ((turn < 5 && already === 0) || already >= 2) {
      const withoutProposal = splitSentences(out)
        .map((sentence) => (PROPOSAL.test(sentence) ? stripProposal(sentence) : sentence))
        .filter(Boolean)
        .join(' ');
      if (withoutProposal.trim()) out = withoutProposal;
      // Nothing but an early proposal: let the caller retry the model.
      else if (!allowFallback) return '';
    }
  }

  // A template or invented-fact removal can leave nothing: answer the learner's
  // question instead of asking them to repeat it (D1).
  if (!out.trim()) out = rebuild();
  if (!out.trim()) return '';

  // "Anything else?" after a decision is not a question that moves the task on.
  out = out.replace(/\s*anything else\??/gi, '').trim();
  if (!out) out = rebuild();
  if (!out.trim()) return '';

  if (closing === 'finish') {
    // A proposed decision is answered and closed: no question, then the
    // finish prompt (task 41 · item 3).
    const statements = splitSentences(out).filter((sentence) => !/\?$/.test(sentence) && !/finish and get feedback/i.test(sentence));
    if (!statements.length) return '';
    return `${statements.slice(0, 1).join(' ')} ${FINISH_PROMPT}`;
  }

  // At most two short sentences, and at least one question so the discussion
  // can continue.
  const finalSentences = splitSentences(out).slice(0, 2).join(' ');
  return ensureQuestion(finalSentences.trim());
}

/**
 * The options the conversation has actually agreed: the partner's own
 * agreement summary or change confirmation, or a partner proposal ("So, shall
 * we go with …?") that the learner's next turn accepted. An unanswered
 * proposal is still open (task 41). With `includeLearnerProposals`, a learner
 * proposal the partner closed with the finish prompt also counts.
 */
export function agreedOptions({ messages = [], options = [], includeLearnerProposals = false } = {}) {
  const history = Array.isArray(messages) ? messages : [];
  const allOptions = Array.isArray(options) ? options.filter(Boolean) : [];
  const normalise = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const named = (text) => allOptions.filter((option) => normalise(text).includes(normalise(option)));
  const nextUser = (message) => history.slice(history.indexOf(message) + 1).find((item) => item?.role === 'user');
  const accepted = (message) => {
    const reply = nextUser(message);
    return Boolean(reply) && /\b(?:yes|yeah|ok|okay|sure|fine|agreed?|sounds good|that works|good idea)\b/i.test(String(reply.content ?? ''))
      && !/\?/.test(String(reply.content ?? ''));
  };
  const agreedSummary = [...history].reverse().find((message) => message?.role === 'assistant'
    && (/\b(?:so we'?ve agreed|we'?ve agreed(?::| on\b)|earlier we chose|so we'?ll change to)/i.test(String(message.content ?? ''))
      || (/\b(?:so,? shall we go with|shall we agree on)/i.test(String(message.content ?? '')) && accepted(message))));
  const fromSummary = agreedSummary ? named(String(agreedSummary.content ?? '')) : [];
  if (fromSummary.length || !includeLearnerProposals) return fromSummary;
  const closed = [...history].reverse().find((message) => message?.role === 'assistant' && /finish and get feedback/i.test(String(message.content ?? '')));
  if (!closed) return [];
  const proposal = [...history.slice(0, history.indexOf(closed))].reverse().find((item) => item?.role === 'user');
  return proposedOptions(String(proposal?.content ?? ''), allOptions);
}

/**
 * D4: the learner changes a decision they had already reached. Notice it in
 * one sentence and ask once; a second confirmation ends the conversation.
 */
export function decisionChangeReply({ transcript = '', messages = [], options = [] } = {}) {
  const learner = String(transcript ?? '').trim();
  if (!learner) return null;
  const history = Array.isArray(messages) ? messages : [];
  const allOptions = Array.isArray(options) ? options.filter(Boolean) : [];
  const previous = [...history].reverse().find((message) => message?.role === 'assistant');
  const previousText = String(previous?.content ?? '');
  const normalise = (value) => String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const named = (text) => allOptions.filter((option) => normalise(text).includes(normalise(option)));

  // The partner has already asked "Shall we change to …?": confirm once, then
  // the conversation is finished.
  if (/^Earlier we chose/i.test(previousText)) {
    const target = named(learner).find((option) => !normalise(previousText).includes(normalise(option)));
    // The change question names its own target: "… Shall we change to beach?"
    const offered = /change to ([^.?!]+)/i.exec(previousText)?.[1] ?? '';
    const chosen = target ?? named(offered)[0] ?? named(previousText)[0];
    // Only a confirmation (or a clear choice of the new option) changes the
    // decision; a question that merely names another option does not (task 41).
    const confirms = /\b(?:yes|yeah|ok|okay|sure|fine|go ahead|change|let'?s)\b/i.test(learner);
    const choosesTarget = target && !/\?/.test(learner);
    // Without an option to name, the change is not confirmed here: the normal
    // finish turn answers instead of a vague "the new choice" (task 41).
    if (chosen && (confirms || choosesTarget)) {
      return `So we'll change to ${optionPhrase(chosen)}. Tap “Finish and get feedback”.`;
    }
    return null;
  }

  // What had they already agreed on? The partner's own last decision sentence.
  // A partner proposal ("So, shall we go with …?") is only a decision once the
  // learner's next turn accepted it; an unanswered proposal is still open (task 41).
  const earlier = agreedOptions({ messages: history, options: allOptions });
  const nowNamed = named(learner).filter((option) => !earlier.includes(option));
  const asksToChange = /\b(?:let'?s change|change (?:it|our (?:decision|choice|plan))|on second thoughts|changed my mind|instead (?:of|let'?s)|actually,? (?:i (?:prefer|want|would prefer)|let'?s)|can we (?:change|switch)|shall we (?:change|switch)|i'?d rather (?:do|go|have)|let'?s (?:switch|do|go with|pick|choose))\b/i.test(learner);

  // With an earlier decision and a new choice, offer the change once.
  if (earlier.length && nowNamed.length && (asksToChange || !/\blet'?s agree\b/i.test(learner))) {
    return `Earlier we chose ${earlier.map(optionPhrase).join(' and ')}. Shall we change to ${optionPhrase(nowNamed[0])}?`;
  }
  // No recorded decision, but the learner is clearly changing their mind.
  if (!earlier.length && asksToChange && nowNamed.length) {
    const previousChoice = named(previousText).find((option) => !nowNamed.includes(option));
    return previousChoice
      ? `Earlier we talked about ${optionPhrase(previousChoice)}. Shall we change to ${optionPhrase(nowNamed[0])}?`
      : `So you'd prefer ${optionPhrase(nowNamed[0])} now. Is that right?`;
  }
  return null;
}
