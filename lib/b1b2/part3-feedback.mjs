/** Transcript-grounded Part 3 feedback. Plain .mjs so the counting rules can be tested without a model. */
const NORMALISE = (value) => String(value ?? '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ARTICLES = new Set(['a', 'an', 'the', 'and', 'of', 'to', 'in', 'on']);
const DEFAULT_KEY_PHRASES = ['I think', "That's a good point, but", 'So, shall we go with'];

function optionMentioned(text, option) {
  const tokens = NORMALISE(option).split(' ').filter((word) => word.length > 2 && !ARTICLES.has(word));
  if (!tokens.length) return false;
  const haystack = ` ${NORMALISE(text)} `;
  return tokens.every((token) => haystack.includes(` ${token} `));
}

function questionCount(text) {
  const source = String(text ?? '').trim();
  const punctuationQuestions = (source.match(/[?？]/g) ?? []).length;
  if (punctuationQuestions) return punctuationQuestions;
  return (source.match(/(?:^|[.!;]\s*|,\s+)(?:what|why|when|where|who|which|how|do|does|did|is|are|was|were|can|could|would|will|shall|have|has|should)\b/gi) ?? []).length;
}

function decisionChecked(turns) {
  return turns.some(({ content }) => /\b(?:do you agree|would you agree|are you happy with|does that sound (?:good|right)|shall we go with|should we choose|let'?s (?:go|choose|pick)|i agree|we agree|agreed|our decision|final choice|decide together)\b/i.test(content));
}

function keyPhraseCounts(turns, phrases = DEFAULT_KEY_PHRASES) {
  return phrases.map((phrase) => {
    const pattern = NORMALISE(phrase);
    const count = turns.reduce((sum, turn) => {
      const text = NORMALISE(turn.content);
      if (!pattern) return sum;
      return sum + (text.match(new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;
    }, 0);
    return { phrase, count };
  });
}

function safeRewrite(turns) {
  const source = turns.find(({ content }) => /\blet'?s\s+(?:go|choose|pick)\s+for\s+the\b/i.test(content))
    ?? turns.find(({ content }) => /\blet'?s\s+(?:go|choose|pick)\s+for\b/i.test(content))
    ?? turns.find(({ content }) => /\b(?:I think|we should choose|shall we choose)\b/i.test(content));
  if (!source) return 'Use “So, shall we go with …?” when you suggest the final choice.';
  const original = source.content.trim().split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, '');
  const candidate = original.replace(/^let'?s\s+go\s+for\s+/i, 'So, shall we go with ')
    .replace(/^let'?s\s+(?:choose|pick)\s+/i, 'So, shall we go with ')
    .replace(/^I think we should choose\s+/i, 'So, shall we go with ');
  return `“${original}” → “${candidate}?”`;
}

/**
 * Create claims only from learner turns and the actual partner transcript.
 * Corrections come from evaluateSpeakingTranscript's shared task-34 pipeline.
 */
export function buildPart3Feedback({
  conversation = [], options = [], keyPhraseRating = null, corrections = [],
} = {}) {
  const turns = (Array.isArray(conversation) ? conversation : [])
    .filter((entry) => entry?.role === 'user' && typeof entry.content === 'string' && entry.content.trim())
    .map((entry) => ({ content: entry.content.trim() }));
  const partnerTurns = (Array.isArray(conversation) ? conversation : [])
    .filter((entry) => entry?.role === 'assistant' && typeof entry.content === 'string')
    .map((entry) => entry.content.trim());
  const mentionedOptions = (Array.isArray(options) ? options : [])
    .filter((option) => typeof option === 'string' && option.trim() && turns.some(({ content }) => optionMentioned(content, option)));
  const phrases = keyPhraseCounts(turns);
  const partnerDisagreed = partnerTurns.some((text) => /\b(?:I disagree|I don't agree|I'm not sure about that|I see your point, but|That's a good point, but|I understand, but|however, I think|but I think)\b/i.test(text));
  const decisionWasChecked = decisionChecked(turns);
  const questionTotal = turns.reduce((sum, { content }) => sum + questionCount(content), 0);
  const strength = questionTotal >= 1 && decisionWasChecked
    ? 'You asked your partner for opinions and checked the decision.'
    : questionTotal >= 1
      ? `You asked ${questionTotal} ${questionTotal === 1 ? 'question' : 'questions'} to keep the discussion moving.`
      : mentionedOptions.length > 0
        ? `You discussed ${mentionedOptions.length} of the options: ${mentionedOptions.join(', ')}.`
        : 'You shared your ideas about the decision.';
  const questionHint = questionTotal < 2
    ? 'You asked fewer than two questions; next time, ask your partner which option they prefer.'
    : `You asked ${questionTotal} questions, so keep using questions to compare the options.`;
  const optionHint = options.length && mentionedOptions.length < Math.min(3, options.length)
    ? `You mentioned ${mentionedOptions.length} options (${mentionedOptions.join(', ') || 'none by name'}); bring in another option such as ${options.find((option) => !mentionedOptions.includes(option))}.`
    : `You introduced ${mentionedOptions.length} options: ${mentionedOptions.join(', ')}.`;
  const phraseLine = `You used: ${phrases.map(({ phrase, count }) => `${phrase} ×${count}`).join('; ')} / Try next time: ${safeRewrite(turns)}`;
  const orderedCorrections = (Array.isArray(corrections) ? corrections : [])
    .filter((item) => item && typeof item.original === 'string' && typeof item.corrected_sentence === 'string'
      && item.original.trim() && item.corrected_sentence.trim() && turns.some(({ content }) => content.toLowerCase().includes(item.original.toLowerCase())))
    .slice(0, 3)
    .map((item) => ({ before: item.original.trim(), after: item.corrected_sentence.trim(), reason: item.explanation || '' }));
  const discourseTip = mentionedOptions.length >= 2
    ? `You compared ${mentionedOptions[0]} and ${mentionedOptions[1]}; next time, give one short reason for which option suits the goal best.`
    : optionHint;
  return {
    questionsAsked: questionTotal,
    optionsIntroduced: mentionedOptions.length,
    mentionedOptions,
    decisionChecked: decisionWasChecked,
    partnerDisagreed,
    keyPhrases: phrases,
    phraseLine,
    strength,
    nextStep: questionTotal >= 2 ? optionHint : questionHint,
    discourseTip,
    corrections: orderedCorrections,
    phrasesSelfRating: Number.isInteger(keyPhraseRating) ? keyPhraseRating : null,
    phrasesFirst: keyPhraseRating === 1,
  };
}

/** A specific generic fallback that means another, better reply is possible. */
export function isGenericPart3Fallback(reply) {
  const text = String(reply ?? '').trim().replace(/[.!?…]+$/, '').replace(/[.!?…]+\s*/g, ' ').toLowerCase();
  return /^(?:i see|i understand|okay|right)(?:,?\s+could you tell me (?:a little )?more)?$/i.test(text)
    || /^could you tell me (?:a little )?more$/i.test(text)
    || /^what do you think\??$/i.test(text);
}

/** A fallback is tolerable once only for a short, genuinely unclear turn. */
export function shouldRetryPart3Fallback({ reply = '', learnerTurn = '', history = [] } = {}) {
  if (!isGenericPart3Fallback(reply)) return false;
  const words = String(learnerTurn).trim().split(/\s+/).filter(Boolean);
  const previousFallbacks = history.filter((item) => item?.role === 'assistant' && isGenericPart3Fallback(item.content)).length;
  if (previousFallbacks > 0) return true;
  if (words.length >= 10 || /\?/.test(learnerTurn)) return true;
  const clear = /\b(?:think|because|prefer|choose|option|beach|museum|market|town|walk|agree|disagree|good|bad|better|best)\b/i.test(learnerTurn);
  return clear;
}

/** Make the once-only retry instruction reflect the learner turn and uncovered options. */
export function part3RetryInstruction({ learnerTurn = '', options = [], history = [] } = {}) {
  const text = `${history.filter((item) => item?.role === 'assistant').map((item) => item.content).join(' ')} ${learnerTurn}`;
  const fresh = options.find((option) => !optionMentioned(text, option));
  const hasQuestion = /\?/.test(learnerTurn);
  const longTurn = String(learnerTurn).trim().split(/\s+/).filter(Boolean).length >= 10;
  return `Your previous reply was too generic. Respond to the learner's actual point${hasQuestion ? ' by answering their question first' : ''}${longTurn ? ' (do not ask them to repeat or explain it)' : ''}${fresh ? `, bring in the option “${fresh}”` : ''}. Give your own view and one short reason, then ask one relevant question. Never use “I see. Could you tell me a little more?”`;
}

/** Opinion-led deterministic recovery when both provider attempts are generic. */
export function helpfulPart3Fallback({ learnerTurn = '', options = [], history = [] } = {}) {
  const discussed = `${history.filter((item) => item?.role === 'assistant').map((item) => item.content).join(' ')} ${learnerTurn}`;
  const fresh = options.find((option) => !optionMentioned(discussed, option));
  const selected = fresh || options[0] || 'that option';
  const answer = /\?/.test(learnerTurn) ? `I think ${selected} is a strong choice because it could suit our goal well.` : `I think ${selected} is worth considering because it offers a different benefit.`;
  return `${answer} What matters most to you when we compare it with the other options?`;
}

export { DEFAULT_KEY_PHRASES };
