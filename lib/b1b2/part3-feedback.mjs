/** Transcript-grounded Part 3 feedback. Plain .mjs so the counting rules can be tested without a model. */
const NORMALISE = (value) => String(value ?? '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, "'").replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ARTICLES = new Set(['a', 'an', 'the', 'and', 'of', 'to', 'in', 'on']);
const DEFAULT_KEY_PHRASES = ['I think', "That's a good point, but", 'So, shall we go with'];

/**
 * Words that mean the same thing in these Part 3 options, so a learner who
 * says "a gym" has discussed "a club" (task 34c · C3). Every member of a group
 * matches every other member; only used by the option counter.
 */
const OPTION_SYNONYMS = [
  ['gym', 'club', 'fitness', 'sport', 'exercise', 'swimming', 'pool', 'swim'],
  ['cafe', 'coffee', 'restaurant'],
  ['chat', 'talk', 'conversation', 'speak'],
  ['neighbour', 'neighbor', 'neighbourhood', 'community', 'resident'],
  ['walk', 'walking', 'hike', 'hiking', 'trail'],
  ['market', 'shopping', 'shop'],
  ['museum', 'gallery', 'exhibition'],
  ['beach', 'coast', 'seaside'],
  ['lesson', 'class', 'course'],
  ['volunteer', 'volunteering', 'charity'],
  ['garden', 'gardening', 'park'],
];
const synonymGroup = new Map();
for (const group of OPTION_SYNONYMS) for (const word of group) synonymGroup.set(word, group);

/** The comparison key for one word: its stem and its synonym group. */
function wordKeys(word) {
  const keys = new Set([word]);
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) keys.add(word.slice(0, -suffix.length));
  }
  const group = synonymGroup.get(word);
  if (group) for (const member of group) keys.add(member);
  return [...keys];
}

function wordsMatch(a, b) {
  if (a === b) return true;
  const keys = new Set(wordKeys(a));
  return wordKeys(b).some((key) => keys.has(key));
}

/**
 * Option evidence that tolerates word forms and close synonyms: "chatting to
 * neighbours" counts for "chat to neighbours", and "joining a gym" counts for
 * a "club" option.
 */
function optionMentioned(text, option) {
  const haystack = NORMALISE(text).split(' ').filter(Boolean);
  if (!haystack.length) return false;
  const tokens = NORMALISE(option).split(' ').filter((word) => word.length > 2 && !ARTICLES.has(word));
  if (!tokens.length) return false;
  // Every meaningful word of the option is looked for, in order…
  const matched = [];
  let from = 0;
  for (const token of tokens) {
    const at = haystack.findIndex((word, index) => index >= from && wordsMatch(word, token));
    matched.push(at >= 0);
    if (at >= 0) from = at + 1;
  }
  if (matched.every(Boolean)) return true;
  // …but "the market" does discuss a "street market": the option's head word
  // matched and only one modifier is missing.
  const headMatched = matched.at(-1);
  const missing = matched.filter((hit) => !hit).length;
  if (headMatched && missing <= 1) return true;
  // "joining a gym" discusses a "fitness club" when the whole option is one
  // idea: every word of the option belongs to the same synonym group.
  const groups = tokens.map((token) => synonymGroup.get(token) ?? token);
  const singleIdea = groups.every((group) => group === groups[0]);
  return singleIdea && matched.some(Boolean);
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

/**
 * One phrase's occurrences, tolerantly: punctuation, contractions and a
 * dropped leading "So," do not hide a phrase the learner said (task 34c · C2).
 * "Do you think, shall we go with chatting to neighbours?" counts for
 * "So, shall we go with".
 */
function phrasePattern(phrase) {
  const words = NORMALISE(phrase).split(' ').filter(Boolean).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return null;
  const leading = words[0] === 'so' ? '(?:so[\\s,]+)?' : '';
  const body = (words[0] === 'so' ? words.slice(1) : words).join('[\\s,]+');
  return new RegExp(`\\b${leading}${body}\\b`, 'g');
}

function keyPhraseCounts(turns, phrases = DEFAULT_KEY_PHRASES) {
  return phrases.map((phrase) => {
    const pattern = phrasePattern(phrase);
    const count = turns.reduce((sum, turn) => {
      if (!pattern) return sum;
      const text = NORMALISE(turn.content);
      pattern.lastIndex = 0;
      return sum + (text.match(pattern) ?? []).length;
    }, 0);
    return { phrase, count };
  });
}

/** The suggestion the learner made, as words they can turn into the target phrase. */
function suggestionSource(turns) {
  const patterns = [
    /\blet'?s\s+go\s+(?:for|with)\s+(.+)$/i,
    /\blet'?s\s+(?:choose|pick)\s+(.+)$/i,
    /\b(?:i think\s+)?we\s+should\s+(?:choose|pick|go\s+with)\s+(.+)$/i,
    /\bshall\s+we\s+go\s+with\s+(.+)$/i,
    /\bshall\s+we\s+choose\s+(.+)$/i,
  ];
  for (const turn of turns) {
    const sentence = turn.content.trim().split(/(?<=[.!?])\s+/)[0] ?? '';
    for (const pattern of patterns) {
      const match = pattern.exec(sentence);
      if (match && match[1] && match[1].trim()) {
        return { original: sentence.replace(/[.!?]+$/, ''), object: match[1].replace(/[.!?]+$/, '').trim() };
      }
    }
  }
  return null;
}

function gerundifyPhrase(phrase) {
  const p = String(phrase ?? '').trim();
  if (!p) return p;
  if (/^(?:a|an|the|some|one|two|three|my|our|your)\b/i.test(p)) return p;
  const words = p.split(/\s+/);
  const first = words[0].toLowerCase();
  if (first.endsWith('ing') && first.length > 5) return p;
  const irregular = { chat: 'chatting', sit: 'sitting', run: 'running', swim: 'swimming', get: 'getting', set: 'setting', put: 'putting', plan: 'planning', stop: 'stopping', travel: 'travelling', begin: 'beginning', prefer: 'preferring', visit: 'visiting', meet: 'meeting', help: 'helping', clean: 'cleaning', cook: 'cooking', play: 'playing', go: 'going', do: 'doing', make: 'making', have: 'having', organise: 'organising', organize: 'organizing' };
  if (irregular[first]) { words[0] = irregular[first]; return words.join(' '); }
  if (first.endsWith('ie')) { words[0] = first.slice(0, -2) + 'ying'; return words.join(' '); }
  if (first.endsWith('e') && !first.endsWith('ee') && !first.endsWith('oe')) { words[0] = first.slice(0, -1) + 'ing'; return words.join(' '); }
  words[0] = first + 'ing';
  return words.join(' ');
}

function naturalOptionPhrase(option) {
  const raw = String(option ?? '').trim();
  if (!raw) return raw;
  // If the option is already a gerund/noun phrase, keep it; otherwise gerundify.
  if (/^(?:a|an|the|some|one|two|three|my|our|your)\b/i.test(raw)) return raw;
  if (/^[A-Z]?[a-z]+ing\b/.test(raw)) return raw.charAt(0).toLowerCase() + raw.slice(1);
  return gerundifyPhrase(raw);
}

/**
 * "Try next time" must actually use the missing phrase, and must change more
 * than punctuation (task 34c · C2). The rewrite keeps the learner's own
 * suggestion and puts it in the target frame. Never a bare option form.
 */
function safeRewrite(turns, missingPhrase = 'So, shall we go with', options = []) {
  const phrase = String(missingPhrase || 'So, shall we go with').replace(/[.?!…]+$/, '').replace(/,+$/, '');
  const isQuestionFrame = /^(what|why|how|which|do|does|did|would|could|can)\b/i.test(phrase) || /\?$/.test(String(missingPhrase || ''));
  const source = suggestionSource(turns);
  if (source) {
    if (isQuestionFrame) {
      const q = phrase.endsWith('?') ? phrase : `${phrase}?`;
      const base = source.original.replace(/[.!?]+$/, '').trim();
      return `“${source.original}” → “${base}. ${q}”`;
    }
    const object = naturalOptionPhrase(source.object);
    const candidate = `${phrase} ${object}?`;
    return `“${source.original}” → “${candidate}”`;
  }
  // No extractable suggestion: rewrite the learner's last meaningful turn.
  const lastTurn = [...(Array.isArray(turns) ? turns : [])].reverse().find((t) => String(t?.content ?? '').trim().split(/\s+/).length >= 3);
  const lastText = String(lastTurn?.content ?? '').trim().replace(/\s+/g, ' ');
  if (lastText) {
    if (isQuestionFrame) {
      const q = phrase.endsWith('?') ? phrase : `${phrase}?`;
      const base = lastText.replace(/[.!?]+$/, '').trim();
      return `“${lastText}” → “${base}. ${q}”`;
    }
    // Try to find a mentioned option to build a grammatical "go with" rewrite.
    const opts = (Array.isArray(options) ? options : []).filter(Boolean);
    const scoreOption = (o) => {
      const low = lastText.toLowerCase();
      const words = String(o).toLowerCase().split(/\s+/).filter((w) => w.length > 3 && !['with','the','and','for','from','that','this','your'].includes(w));
      if (!words.length) return 0;
      return words.filter((w) => low.includes(w) || low.includes(w.replace(/ing$/, '')) || low.includes(w.replace(/ing$/, 'e')) || low.includes(w + 'ing')).length;
    };
    const mentioned = opts
      .map((o) => ({ o, score: scoreOption(o), isMentioned: optionMentioned(lastText, o) }))
      .filter((x) => x.isMentioned || x.score > 0)
      .sort((a, b) => b.score - a.score || (b.isMentioned ? 1 : 0) - (a.isMentioned ? 1 : 0))[0]?.o
      || opts[0];
    const object = mentioned ? naturalOptionPhrase(mentioned) : null;
    if (object) {
      const candidate = `${phrase} ${object}?`;
      return `“${lastText}” → “${candidate}”`;
    }
  }
  const fresh = (Array.isArray(options) ? options : []).find(Boolean);
  if (fresh) {
    const object = naturalOptionPhrase(fresh);
    return `Next time, try: “${phrase} ${object}?”`;
  }
  return `Use “${phrase} …?” when you suggest the final choice.`;
}

/**
 * Create claims only from learner turns and the actual partner transcript.
 * Corrections come from evaluateSpeakingTranscript's shared task-34 pipeline.
 */
export function buildPart3Feedback({
  conversation = [], options = [], keyPhraseRating = null, corrections = [], keyPhrases = DEFAULT_KEY_PHRASES,
} = {}) {
  const turns = (Array.isArray(conversation) ? conversation : [])
    .filter((entry) => entry?.role === 'user' && typeof entry.content === 'string' && entry.content.trim())
    .map((entry) => ({ content: entry.content.trim() }));
  const partnerTurns = (Array.isArray(conversation) ? conversation : [])
    .filter((entry) => entry?.role === 'assistant' && typeof entry.content === 'string')
    .map((entry) => entry.content.trim());
  const allOptions = (Array.isArray(options) ? options : []).filter((option) => typeof option === 'string' && option.trim());
  const mentionedOptions = allOptions
    .filter((option) => turns.some(({ content }) => optionMentioned(content, option)));
  const phrases = keyPhraseCounts(turns, Array.isArray(keyPhrases) && keyPhrases.length ? keyPhrases : DEFAULT_KEY_PHRASES);
  const partnerDisagreed = partnerTurns.some((text) => /\b(?:I disagree|I don't agree|I'm not sure about that|I see your point, but|That's a good point, but|I understand, but|however, I think|but I think)\b/i.test(text));
  const decisionWasChecked = decisionChecked(turns);
  const questionTotal = turns.reduce((sum, { content }) => sum + questionCount(content), 0);
  const optionWord = (count) => `${count} ${count === 1 ? 'option' : 'options'}`;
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
  // Never suggest an option the learner has already discussed: the matcher is
  // the same tolerant one the counter uses (task 34c · C3).
  const freshOption = allOptions.find((option) => !mentionedOptions.includes(option)
    && !turns.some(({ content }) => optionMentioned(content, option)));
  const optionHint = allOptions.length && mentionedOptions.length < allOptions.length
    ? `You mentioned ${optionWord(mentionedOptions.length)} (${mentionedOptions.join(', ') || 'none by name'}); bring in another option${freshOption ? ` such as ${freshOption}` : ''}.`
    : `You introduced ${optionWord(mentionedOptions.length)}: ${mentionedOptions.join(', ')}.`;
  // The decision frame is the one phrase that changes the outcome, so it wins
  // a tie with another unused phrase.
  const missingPhrase = phrases.find((item) => item.count === 0 && /shall we|let'?s/i.test(item.phrase))?.phrase
    ?? phrases.find((item) => item.count === 0)?.phrase
    ?? 'So, shall we go with';
  const phraseLine = `You used: ${phrases.map(({ phrase, count }) => `${phrase} ×${count}`).join('; ')} / Try next time: ${safeRewrite(turns, missingPhrase, allOptions)}`;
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

/** Normalise an option name for embedding in a sentence (gerund-friendly, no leading capital). */
function optionPhrase(option) {
  const raw = String(option ?? '').trim();
  if (!raw) return 'that option';
  // If it already starts with an -ing word, keep it.
  if (/^[a-z]+ing\b/i.test(raw)) return raw.charAt(0).toLowerCase() + raw.slice(1);
  // Imperative/bare verb -> gerund: "Spend..." -> "spending...", "Join..." -> "joining..."
  const m = raw.match(/^([A-Za-z]+)(\s+.*)?$/);
  if (m) {
    const verb = m[1].toLowerCase();
    const rest = m[2] ?? '';
    const IRREGULAR = {
      chat: 'chatting', sit: 'sitting', get: 'getting', set: 'setting', run: 'running',
      swim: 'swimming', put: 'putting', plan: 'planning', stop: 'stopping', travel: 'travelling',
      begin: 'beginning', prefer: 'preferring',
    };
    const gerund = IRREGULAR[verb]
      || (verb.endsWith('ie') ? `${verb.slice(0, -2)}ying`
      : verb.endsWith('e') && !verb.endsWith('ee') ? `${verb.slice(0, -1)}ing`
      : verb.endsWith('ing') ? verb
      : `${verb}ing`);
    return gerund + rest;
  }
  return raw.charAt(0).toLowerCase() + raw.slice(1);
}

/** A natural, topic-specific reason for one option, used only when the partner
 *  reply had to be rebuilt. It is grounded in the option's own words, so it
 *  never invents a place, time or price. */
function groundedReason(option) {
  const text = String(option ?? '').toLowerCase();
  if (/\b(?:walk|hike|trail|beach|coast|park|garden|outdoor|nature)\b/.test(text)) return 'we would get some fresh air and it feels relaxing';
  if (/\b(?:museum|gallery|exhibition|history)\b/.test(text)) return 'there is plenty to see and talk about';
  if (/\b(?:market|shop|shopping)\b/.test(text)) return 'we could look around together and choose what we like';
  if (/\b(?:cafe|coffee|food|restaurant|cook|meal|picnic)\b/.test(text)) return 'it is easy to sit and chat there';
  if (/\b(?:gym|club|fitness|sport|exercise|football|tennis|swim)\b/.test(text)) return 'it would keep us active and we could do it together';
  if (/\b(?:class|course|lesson|language|learn|study)\b/.test(text)) return 'we would learn something useful at the same time';
  if (/\b(?:volunteer|charity|help)\b/.test(text)) return 'it would help other people and feel worthwhile';
  if (/\b(?:neighbour|community|local|meet people)\b/.test(text)) return 'it would help us feel part of the community';
  if (/\b(?:film|movie|cinema|watch)\b/.test(text)) return 'it is something we could enjoy together';
  if (/\b(?:online|app|phone|video)\b/.test(text)) return 'it is easy to fit around a busy day';
  return 'it fits the situation well and would be enjoyable';
}

/**
 * Opinion-led deterministic recovery when both provider attempts are generic,
 * or when the model's opening was a template. It answers the learner's
 * question first, names the option as a gerund phrase, gives a real reason and
 * asks one relevant question (task 34c · D1, 34e · E1).
 */
export function helpfulPart3Fallback({ learnerTurn = '', options = [], history = [] } = {}) {
  const historyText = (Array.isArray(history) ? history : []).filter((item) => item?.role === 'assistant').map((item) => item.content).join(' ');
  const discussed = `${historyText} ${learnerTurn}`;
  const fresh = (Array.isArray(options) ? options : []).find((option) => !optionMentioned(discussed, option));
  const selected = fresh || (Array.isArray(options) ? options[0] : null) || 'that option';
  const named = optionPhrase(selected);
  const reason = groundedReason(selected);
  const askedQuestion = /\?/.test(String(learnerTurn ?? ''));

  let opening;
  if (askedQuestion && /\b(?:why|how come)\b/i.test(learnerTurn)) {
    opening = `I think it's because ${reason}.`;
  } else if (askedQuestion && /\b(?:can we|could we|shall we|do we need to|should we)\b/i.test(learnerTurn)) {
    opening = `Yes, we can. I think ${named} would be a good idea because ${reason}.`;
  } else if (askedQuestion && /\b(?:how many|which two|which ones|what two)\b/i.test(learnerTurn)) {
    opening = `I think we should choose two that suit everyone. For me, ${named} is a good option because ${reason}.`;
  } else {
    const prefix = askedQuestion ? 'For me, ' : 'I think ';
    opening = `${prefix}${named} is a good option because ${reason}.`;
  }

  const closer = fresh
    ? `What do you think about ${named}?`
    : 'Which one do you think is best for us?';
  return `${opening} ${closer}`;
}

/** True when a sentence is the model's stock template rather than an answer. */
export function isTemplateOpening(sentence) {
  const text = String(sentence ?? '').toLowerCase().trim();
  // D1 (task 34c): the stock openers the live retest kept producing. They are
  // not answers, so the reply has to answer the learner's question instead.
  // The whole sentence is the stock opener; "That's a good point, but …" is a
  // real disagreement sentence and must survive (task 34c · D3).
  if (/^(?:that'?s|that is|what)\s+(?:a|an)?\s*(?:really\s+|very\s+)?(?:good|great|interesting|nice|fair|valid|excellent)\s+(?:question|point|idea)\s*[.!?]*$/.test(text)) return true;
  if (/^(?:good|great|interesting|nice) (?:question|point)\s*[.!?]*$/.test(text)) return true;
  if (/^(?:i'?m glad you asked|that'?s a tough one|let me think about that|what a (?:good|great) question)\b/.test(text)) return true;
  return /\b(?:is a strong choice because it could suit our goal well|it could suit our goal well|is worth considering because it offers a different benefit|is a good choice because it (?:could|would) suit)\b/.test(text);
}

export { DEFAULT_KEY_PHRASES };
