/**
 * Did the learner check the final choice with the partner?
 *
 * Only a question or a suggestion TO the partner about the choice counts:
 * "Shall we go with the museum?", "Do you agree?", "Are you happy with that?",
 * "Let's choose the museum." Agreeing ("I agree", "we agree", "agreed") or
 * only naming the choice ("our decision") does not. This is the one rule for
 * every line of feedback that says the decision was, or was not, checked.
 *
 * A transcript may have no question marks, so the words decide. A question mark
 * is needed only where the same words can also be a statement ("we agree").
 */
const CHOOSE = '(?:go(?:ing)? (?:with|for)|choos(?:e|ing)|pick(?:ing)?|select(?:ing)?|(?:decid|agree|settl)(?:e|ing)? on)';
// "Let's choose one", "Shall we choose between them" and "Let's go for the next
// question" open the discussion; they do not put a choice to the partner.
const NO_CHOICE = '(?!\\s*(?:$|[,.;:!?…]))(?!\\s+(?:one(?=\\s*(?:$|[,.;:!?…])|\\s+(?:of|option|idea|place|thing|and|or|because|for|from|now|together)\\b)|something|together|now|first|between|from|for|in|by|because|and|or|another|a different|(?:the|a) (?:next|other|different|new|last) (?:idea|option|question|topic|point|one|thing))\\b)';
const PROPOSE = '(?:(?:shall|should|could|can) we|let\'?s|let us|why (?:don\'?t|not) we|(?:how|what) about(?: we)?|what if we)';
const SUGGEST = 'i(?:\'d| would)? (?:suggest|propose|recommend)(?: that)?';

const PUTS_A_CHOICE = new RegExp(`\\b(?:${PROPOSE}|are we(?: going to)?) (?:both |all |just |maybe |then )?${CHOOSE}\\b${NO_CHOICE}`, 'i');
const RECOMMENDS_A_CHOICE = new RegExp(`\\b(?:we should|${SUGGEST}(?: we)?) (?:both |all |just |maybe |then )?${CHOOSE}\\b${NO_CHOICE}`, 'i');
/**
 * "Shall we visit the museum?", "I suggest we go to the museum": any other verb,
 * but it must name an option. "What about the museum?" has no verb: it only
 * brings an option into the discussion.
 */
const PUTS_AN_OPTION = new RegExp(`\\b(?:(?!(?:how|what) about (?!we\\b|\\w+ing\\b))${PROPOSE}|we should|${SUGGEST}(?: we| to(?= go\\b)|(?= \\w+ing\\b))) (?:both |all |just |maybe |then )?(?!not\\b)(?=\\w)`, 'i');
/** "Let's talk about the museum" only discusses it, unless the option itself starts with "talk". */
const DISCUSSES = /^(?:talk|speak|discuss|compar|think|look|consider|start|begin|move|continue|see|say|check|forget|avoid|choos|pick|select|decid|agree|settl|go(?:ing)? (?:with|for)\b)/i;

/** "What should we choose …?" asks for ideas: no choice is on the table yet. */
const OPEN_QUESTION = /\b(?:what|which|who|how|where|when)\b(?! about\b)[^,.;:?!]*$/i;
/** "I don't think we should choose …", "I'm not sure we should go with …". */
const NOT_A_SUGGESTION = /\b(?:don'?t|do not|didn'?t|not|never|if|why)\b[^,.;:?!]*$/i;

const YES_NO_CHECKS = [
  /\b(?:are|aren'?t|would|will) (?:you|we) (?:be )?(?:both |all |also |really )?(?:happy|ok|okay|fine|all right|alright|comfortable) (?:with|about|to (?:go|choose|pick)|if we)\b(?! (?:your|my|life)\b)/i,
  /\b(?:is|would) (?:that|this|it)(?: be)? (?:ok|okay|fine|all right|alright|good) (?:with|for|by) you\b/i,
  /\b(?:is|would) (?:that|this|it)(?: be)? (?:ok|okay|all right|alright)\b/i,
  /\b(?:does|do|did|would) [^,.;:?!]{1,40}? (?:sound|seem|look) (?:good|right|ok|okay|fine|all right|alright|fair)\b/i,
  /\b(?:does|would) [^,.;:?!]{1,40}? (?:work|suit) (?:for )?you\b/i,
  /\bhow does that sound\b/i,
  // "Are we agree?" is a grammar mistake, but the learner is checking.
  /\b(?:do|don'?t|can|could|shall|are|aren'?t) we (?:both |all )?agree\b/i,
  /\b(?:are|have) we (?:both |all )?agreed\b/i,
  /\bif (?:you agree|you(?:'re| are) (?:happy|ok|okay) with|(?:that|it)(?:'s| is) (?:ok|okay|fine|all right|alright) (?:with|for) you)\b/i,
];
/** The same words can be a statement, so these need the question mark. */
const CHECKS_WITH_A_QUESTION_MARK = [
  /^(?:(?:so|ok|okay|and|then|well|yes)\W+)*(?:we|you)(?:'re| are)? (?:both |all )?agree\b/i,
  /^(?:(?:so|ok|okay|and|then|well)\W+)*(?:agreed|deal|sounds good)$/i,
  /\b(?:our|your|the|final) (?:final )?(?:decision|choice)\b/i,
  new RegExp(`^(?:(?:so|ok|okay|and|then|well|yes)\\W+)*we(?:'ll| will|'re| are)? ${CHOOSE}\\b${NO_CHOICE}`, 'i'),
];

/** "Do you agree?", or the common mistake "Are you agree?" — but not "Why do you agree?" or "Do you agree that museums are boring?" */
function asksForAgreement(sentence) {
  const match = /\b(?:do|don'?t|would|wouldn'?t|are|aren'?t) you (?:also |both )?agree\b(.*)$/i.exec(sentence);
  if (!match || /\b(?:what|which|who|how|where|when|why)\b[^,.;:?!]*$/i.test(sentence.slice(0, match.index))) return false;
  const rest = match[1];
  if (!/^\s+that\s+\S/i.test(rest)) return true;
  return /\b(?:best|better|should|choose|choice|go with|pick|final|decision|right one)\b/i.test(rest);
}

/** The words before the match, as far back as the last comma or full stop. */
function found(pattern, sentence, ...blockers) {
  const match = pattern.exec(sentence);
  if (!match) return null;
  const before = sentence.slice(0, match.index);
  return blockers.some((blocker) => blocker.test(before)) ? null : match;
}

function putsAnOption(sentence, namesOption) {
  const match = found(PUTS_AN_OPTION, sentence, OPEN_QUESTION, NOT_A_SUGGESTION);
  if (!match) return false;
  const suggestion = sentence.slice(match.index + match[0].length);
  return namesOption(suggestion, { fromItsFirstWord: DISCUSSES.test(suggestion) });
}

/**
 * @param {unknown} text one learner turn
 * @param {{ namesOption?: (text: string, how: { fromItsFirstWord: boolean }) => boolean }} [task]
 *   does this text name one of the task's options?
 */
export function checksDecisionWithPartner(text, { namesOption = () => false } = {}) {
  const sentences = String(text ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*/g) ?? [];
  return sentences.some((raw) => {
    const asked = raw.includes('?');
    const sentence = raw.replace(/[.!?…\s]+$/, '').trim();
    return Boolean(found(PUTS_A_CHOICE, sentence, OPEN_QUESTION))
      || Boolean(found(RECOMMENDS_A_CHOICE, sentence, OPEN_QUESTION, NOT_A_SUGGESTION))
      || putsAnOption(sentence, namesOption)
      || asksForAgreement(sentence)
      || YES_NO_CHECKS.some((pattern) => pattern.test(sentence))
      || (asked && CHECKS_WITH_A_QUESTION_MARK.some((pattern) => pattern.test(sentence)));
  });
}
