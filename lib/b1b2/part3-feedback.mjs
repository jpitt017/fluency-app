/** Transcript-grounded Part 3 feedback. Plain .mjs so the counting rules can be tested without a model. */
import { decisionChoiceCount, optionPhrase } from './part3-option-phrase.mjs';

export { optionPhrase };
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
    if (word.length > suffix.length + 2 && word.endsWith(suffix)) {
      keys.add(word.slice(0, -suffix.length));
      // Hotfix 41c: "inviting" / "giving" match "invite" / "give".
      if (suffix === 'ing' || suffix === 'ed') keys.add(`${word.slice(0, -suffix.length)}e`);
    }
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
/** Words before a head word that make it a verb ("we can walk", "to shop"). */
const VERB_CONTEXT = new Set(['can', 'could', 'will', 'would', 'should', 'must', 'might', 'may', 'to', 'i', 'we', 'you', 'they', 'lets', "let's", 'and', 'or', 'also', 'just', 'cannot', 'not', 'dont', "don't"]);

const ACTIVITY_VERB = /^(?:go|going|visit|invite|create|run|practise|practice|join|learn|take|do|make|have|use|start|try|watch|play|cook|read|write|organise|organize|plan|share|ask|set|build|hold|give|meet|study|talk|chat|work|volunteer|keep|spend|buy|rent|stay|travel|walk|cycle|swim|eat|book|send|call|record|film|follow|attend|offer|help|change|move|teach|train|open|bring|choose)$/;

export function optionMentioned(text, option) {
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
  // Hotfix 41c: only when the head word is used as a noun. "We can walk
  // around the old streets" is a verb, not the "mountain walk" option.
  const headMatched = matched.at(-1);
  const missing = matched.filter((hit) => !hit).length;
  if (headMatched && missing <= 1) {
    const head = tokens.at(-1);
    // An activity option ("invite a local professional to speak") is itself a
    // verb phrase, so its head may follow "to"; only a noun option is checked.
    const rawWords = NORMALISE(option).split(' ').filter(Boolean);
    const activity = rawWords.length > 3 || rawWords.includes('to') || ACTIVITY_VERB.test(rawWords[0] ?? '');
    const nominal = activity || haystack.some((word, index) => wordsMatch(word, head)
      && !VERB_CONTEXT.has(haystack[index - 1] ?? ''));
    if (nominal) return true;
  }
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

/** The option as a learner should say it: "the museum", "chatting to neighbours" (task 41 · item 1). */
function naturalOptionPhrase(option) {
  return optionPhrase(option);
}

/** The option the learner's words name, as its correct phrase; else the learner's own words. */
function objectPhrase(object, options) {
  const named = (Array.isArray(options) ? options : []).find((option) => optionMentioned(object, option));
  return named ? naturalOptionPhrase(named) : naturalOptionPhrase(object);
}

const firstSentence = (text) => (String(text ?? '').trim().split(/(?<=[.!?])\s+/)[0] ?? '').trim();
const LEADING_MARKER = /^(?:(?:yes|yeah|no|well|ok|okay|so|and|but|hmm|i think|i believe|in my opinion|maybe|perhaps|actually)[,\s]+)+/i;

/**
 * "Try next time" rewrites one of the learner's own turns with the phrase they
 * did not use (task 34c · C2, task 41 · item 4):
 *   - a decision frame ("So, shall we go with") takes the learner's own
 *     suggestion, named as the option's correct phrase ("the historic town");
 *   - a question frame ("What do you think?") is added after their sentence;
 *   - a lead-in ("That's a good point, but", "I think") goes in front of their
 *     sentence, using the clause after their own "but" when there is one.
 * Never a bare option list, never an invented form, and always more than
 * punctuation.
 */
const REACTION = /^(?:yes|yeah|no|ok|okay|sure|maybe|really|hmm|well|right|i agree|i don'?t|i'?m not sure|that'?s|good idea|i see)\b|\b(?:i agree|i don'?t agree|good point|you'?re right|good idea|but)\b/i;

/**
 * Task 42 · 22: the learner's turns that react to the partner's last turn
 * (they follow it and agree, disagree or pick up its option), newest first.
 */
function reactingTurns(conversation, options) {
  const entries = (Array.isArray(conversation) ? conversation : []).filter((entry) => typeof entry?.content === 'string' && entry.content.trim());
  const found = [];
  entries.forEach((entry, index) => {
    if (entry.role !== 'user' || index === 0 || entries[index - 1]?.role !== 'assistant') return;
    const partner = String(entries[index - 1].content);
    const text = entry.content.trim().replace(/\s+/g, ' ');
    const picksUp = options.some((option) => optionMentioned(partner, option) && optionMentioned(text, option));
    if (REACTION.test(text) || picksUp) found.push(text);
  });
  return found.reverse();
}

/** The learner's words with the shared pipeline's corrections applied. */
function correctedWording(text, corrections) {
  let out = String(text ?? '');
  for (const item of Array.isArray(corrections) ? corrections : []) {
    const before = String(item?.original ?? '').trim();
    const after = String(item?.corrected_sentence ?? '').trim();
    if (!before || !after) continue;
    const at = out.toLowerCase().indexOf(before.toLowerCase());
    if (at >= 0) out = out.slice(0, at) + after + out.slice(at + before.length);
  }
  return out;
}

function safeRewrite(turns, missingPhrase = 'So, shall we go with', options = [], { conversation = [], corrections = [] } = {}) {
  const phrase = String(missingPhrase || 'So, shall we go with').replace(/[.?!…]+$/, '').replace(/,+$/, '');
  const isQuestionFrame = /^(what|why|how|which|do|does|did|would|could|can)\b/i.test(phrase) || /\?$/.test(String(missingPhrase || ''));
  const isDecisionFrame = /\b(?:shall we|let'?s|should we)\b/i.test(phrase);
  const allTurns = (Array.isArray(turns) ? turns : []).map((turn) => String(turn?.content ?? '').trim().replace(/\s+/g, ' ')).filter(Boolean);
  // A turn that reacts to the partner comes first: that is where the phrase
  // belongs in a discussion. Other turns follow in the old order.
  const reacting = reactingTurns(conversation, (Array.isArray(options) ? options : []).filter(Boolean));
  const learnerTurns = reacting.length ? [...allTurns.filter((text) => !reacting.includes(text)), ...[...reacting].reverse()] : allTurns;
  const fix = (text) => correctedWording(text, corrections);
  const opts = (Array.isArray(options) ? options : []).filter(Boolean);

  if (isQuestionFrame) {
    const q = phrase.endsWith('?') ? phrase : `${phrase}?`;
    const own = [...learnerTurns].reverse().map(firstSentence).find((sentence) => !/\?$/.test(sentence) && sentence.split(/\s+/).length >= 3)
      ?? learnerTurns.at(-1);
    if (own) return `“${own.replace(/[.!?]+$/, '')}” → “${fix(own).replace(/[.!?]+$/, '')}. ${q}”`;
    return `Ask “${q}” after you give your opinion.`;
  }

  if (isDecisionFrame) {
    const source = suggestionSource(learnerTurns.map((content) => ({ content })));
    if (source) return `“${source.original}” → “${phrase} ${objectPhrase(source.object, opts)}?”`;
    // No suggestion of their own: the learner turn that names an option.
    const scored = [...learnerTurns].reverse()
      .map((text) => ({ text, named: opts.filter((option) => optionMentioned(text, option)) }))
      .find((entry) => entry.named.length && entry.text.split(/\s+/).length >= 3);
    if (scored) return `“${firstSentence(scored.text).replace(/[.!?]+$/, '')}” → “${phrase} ${naturalOptionPhrase(scored.named[0])}?”`;
    if (opts.length) return `Next time, try: “${phrase} ${naturalOptionPhrase(opts[0])}?”`;
    return `Use “${phrase} …?” when you suggest the final choice.`;
  }

  // A lead-in phrase goes in front of one of the learner's own statements.
  const usable = (sentence) => sentence && !/\?$/.test(sentence) && sentence.split(/\s+/).length >= 4
    && !new RegExp(`^${phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(sentence);
  const split = (list) => list.flatMap((text) => String(text).split(/(?<=[.!?])\s+/)).map((sentence) => sentence.trim()).filter(usable);
  // Task 42 · 22: a sentence from a turn that reacts to the partner first.
  const statements = [...split(reacting), ...split(allTurns)];
  const contrast = /\bbut\b/i.test(phrase);
  const chosen = (contrast ? statements.find((sentence) => /,?\s+but\s+\S+\s+\S+/i.test(sentence)) : null) ?? statements[0];
  if (chosen) {
    let rest = contrast && /,?\s+but\s+/i.test(chosen) ? chosen.split(/,?\s+but\s+/i).slice(1).join(' but ') : chosen.replace(LEADING_MARKER, '');
    rest = fix(rest).replace(/[.!?]+$/, '').trim();
    if (!/^I\b/.test(rest)) rest = rest.charAt(0).toLowerCase() + rest.slice(1);
    return `“${chosen.replace(/[.!?]+$/, '')}” → “${phrase} ${rest}.”`;
  }
  return `Use “${phrase} …” when you give your view.`;
}

/**
 * "One thing to try next time" for Part 3 (task 41 · item 4): one piece of
 * real speaking advice from what the learner did, never a list of options.
 */
function part3NextStep({ turns, questionTotal, decisionWasChecked, mentionedOptions, partnerDisagreed, phrases }) {
  const text = turns.map(({ content }) => content).join(' ');
  const gaveReasons = /\b(?:because|so that|as it|since|that'?s why)\b/i.test(text);
  const compared = /\b(?:better|worse|more \w+ than|less \w+ than|\w+er than|rather than|prefer|instead)\b/i.test(text);
  const disagreedPolitely = /\b(?:that'?s a good point,? but|i see what you mean,? but|i'?m not sure|i disagree|i don'?t agree)\b/i.test(text);
  if (!decisionWasChecked) return 'Before you finish, suggest one choice and check that your partner agrees, for example “So, shall we go with …?”';
  if (questionTotal < 2) return 'Ask for your partner’s opinion more often, for example “What do you think?” or “Which one would you choose?”';
  if (!gaveReasons) return 'Give a reason every time you give an opinion: “I think … because …”.';
  if (mentionedOptions.length >= 2 && !compared) return 'Compare two ideas directly in one sentence: “I think … is better than … because …”.';
  if (partnerDisagreed && !disagreedPolitely) return 'When you don’t agree, say so politely and give a reason: “That’s a good point, but …”.';
  if (phrases.some((item) => item.count === 0)) return 'Use each key phrase at least once, and react to your partner’s idea before you give your own.';
  return 'React to your partner’s last idea before you give your own, so the discussion sounds natural.';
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
  const phraseLine = `You used: ${phrases.map(({ phrase, count }) => `${phrase} ×${count}`).join('; ')} / Try next time: ${safeRewrite(turns, missingPhrase, allOptions, { conversation, corrections })}`;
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
    nextStep: part3NextStep({ turns, questionTotal, decisionWasChecked, mentionedOptions, partnerDisagreed, phrases }),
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

/** A natural, topic-specific reason for one option, used only when the partner
 *  reply had to be rebuilt. It is grounded in the option's own words, so it
 *  never invents a place, time or price. */
function groundedReason(option) {
  const text = String(option ?? '').toLowerCase();
  if (/\b(?:walk|hike|trail|beach|coast|park|garden|outdoor|nature)\b/.test(text)) return 'we would get some fresh air and it feels relaxing';
  if (/\b(?:museum|gallery|exhibition|history)\b/.test(text)) return 'there is plenty to see and talk about';
  if (/\b(?:town|castle|village|historic|old|city|landmarks?)\b/.test(text)) return 'we could walk around and see some history';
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

/** Did the learner ask for ideas other than the ones already discussed? */
export function asksForNewIdeas(text) {
  // Hotfix 41c: "Give me some ideas", "Any ideas?", "What would you suggest?"
  if (/\b(?:give|tell|show)\s+me\s+(?:some|an?|your|any|more)?\s*(?:ideas?|options?|suggestions?)\b|\bany\s+(?:other\s+)?(?:ideas?|suggestions?)\b|\bwhat\s+(?:would|do|can|could)\s+you\s+suggest\b|\b(?:do|can|could)\s+you\s+(?:suggest|think of)\s+(?:something|anything|another|an?\s+(?:idea|option))\b|\bwhat\s+other\s+(?:options?|ideas?|places?)\b/i.test(String(text ?? ''))) return true;
  return /\b(?:add|other|more|new|different|another|fresh)\s+(?:some\s+|an?\s+)?(?:ideas?|options?|suggestions?)\b|\bsomething else\b|\bwhat else\b|\banother one\b|\b(?:already|just)\s+(?:spoke|spoken|talked|discussed|said|mentioned|covered)\b/i.test(String(text ?? ''));
}

/** Did the learner propose the decision ("So shall we go with …?", "Let's choose …")? */
export function learnerProposesDecision(text) {
  return /\b(?:shall we (?:go with|go for|choose|pick)|let'?s (?:go with|go for|choose|pick)|should we (?:go with|choose|pick)|why don'?t we (?:go with|choose|pick)|we should (?:choose|pick|go with)|i think we should (?:choose|pick|go with)|are you happy (?:with|to go with))\b/i.test(String(text ?? ''));
}

const OPTION_FILLER = new Set(['do', 'does', 'doing', 'it', 'with', 'from', 'for', 'these', 'those', 'this', 'that', 'two', 'ways', 'way', 'one', 'some', 'all', 'our', 'your', 'good', 'person']);

/**
 * Whether a turn refers to an option, either in full (`optionMentioned`) or by
 * a word that belongs to that option alone: "the group" is "Do it in person
 * with a group" when no other option has "group" (task 41).
 */
export function optionReferenced(text, option, options = []) {
  if (optionMentioned(text, option)) return true;
  const words = NORMALISE(text).split(' ').filter(Boolean);
  const tokensOf = (value) => NORMALISE(value).split(' ').filter((word) => word.length > 2 && !ARTICLES.has(word) && !OPTION_FILLER.has(word));
  const others = (Array.isArray(options) ? options : []).filter((item) => item && item !== option).flatMap(tokensOf);
  const distinctive = tokensOf(option).filter((token) => !others.some((other) => wordsMatch(other, token)));
  return distinctive.some((token) => words.some((word) => wordsMatch(word, token)));
}

/**
 * The options a learner's proposal names ("Maybe we should choose the group"):
 * none unless the turn proposes a decision (task 41 · item 3).
 */
export function proposedOptions(text, options = []) {
  if (!learnerProposesDecision(text)) return [];
  const all = (Array.isArray(options) ? options : []).filter(Boolean);
  const full = all.filter((option) => optionMentioned(text, option));
  return full.length ? full : all.filter((option) => optionReferenced(text, option, all));
}

/**
 * Options the learner has said were already discussed ("We already spoke
 * about the beach"). They are never suggested again by the partner (task 41 ·
 * item 3). A turn that says so without naming an option excludes the options
 * the partner had just suggested.
 */
export function learnerExcludedOptions({ history = [], learnerTurn = '', options = [] } = {}) {
  const turns = [...(Array.isArray(history) ? history : []), { role: 'user', content: learnerTurn }];
  const excluded = new Set();
  const all = (Array.isArray(options) ? options : []).filter(Boolean);
  turns.forEach((message, index) => {
    if (message?.role !== 'user') return;
    const text = String(message.content ?? '');
    if (!/\b(?:already|just)\s+(?:spoke|spoken|talked|discussed|said|mentioned|covered)\b|\b(?:not|no more|stop)\s+(?:the\s+)?(?:same|again)\b|\bagain and again\b|\bkeep (?:saying|suggesting)\b/i.test(text)) return;
    const named = all.filter((option) => optionMentioned(text, option));
    if (named.length) { named.forEach((option) => excluded.add(option)); return; }
    const previous = [...turns.slice(0, index)].reverse().find((item) => item?.role === 'assistant');
    all.filter((option) => optionMentioned(String(previous?.content ?? ''), option)).forEach((option) => excluded.add(option));
  });
  return [...excluded];
}

const normaliseReply = (value) => NORMALISE(value);
const countWords = (sentence) => String(sentence).split(/\s+/).filter(Boolean).length;

/** True when `reply` repeats an earlier partner reply (or its first sentence). */
export function repeatsEarlierReply(reply, history = []) {
  const text = normaliseReply(reply);
  if (!text) return false;
  const first = normaliseReply(String(reply).split(/(?<=[.!?])\s+/)[0]);
  return (Array.isArray(history) ? history : []).some((item) => {
    if (item?.role !== 'assistant') return false;
    const earlier = normaliseReply(item.content);
    const earlierFirst = normaliseReply(String(item.content ?? '').split(/(?<=[.!?])\s+/)[0]);
    return earlier === text || (first.split(' ').length >= 4 && earlierFirst === first);
  });
}

/**
 * Opinion-led deterministic recovery, used only when the model's reply could
 * not be used even after one retry. It answers the learner's question first,
 * names options as real phrases ("the museum"), never suggests an option the
 * learner said was already discussed, answers a proposed decision and closes
 * it, and never repeats an earlier reply (task 34c · D1, task 41 · items 1–3).
 */
export function helpfulPart3Fallback({ learnerTurn = '', options = [], history = [], decisionTask = '', maxWords = Infinity } = {}) {
  const all = (Array.isArray(options) ? options : []).filter(Boolean);
  const past = Array.isArray(history) ? history : [];
  const turn = String(learnerTurn ?? '');
  const excluded = learnerExcludedOptions({ history: past, learnerTurn: turn, options: all });
  const everything = `${past.map((item) => String(item?.content ?? '')).join(' ')} ${turn}`;
  const partnerSaid = past.filter((item) => item?.role === 'assistant').map((item) => String(item.content ?? '')).join(' ');
  const allowed = all.filter((option) => !excluded.includes(option));
  const untouched = allowed.filter((option) => !optionMentioned(everything, option));
  const notYetSuggested = allowed.filter((option) => !optionMentioned(partnerSaid, option) && !optionMentioned(turn, option));
  const candidates = [...new Set([...untouched, ...notYetSuggested, ...allowed])];
  const lastPartner = [...past].reverse().find((item) => item?.role === 'assistant');
  const lastPartnerOption = all.find((option) => optionMentioned(String(lastPartner?.content ?? ''), option));
  const askedQuestion = /\?/.test(turn) || /^(?:why|how|what|which|can|could|would|do|does|is|are|shall|should)\b/i.test(turn.trim());

  // The learner proposed the decision: agree with a reason, then close.
  if (learnerProposesDecision(turn)) {
    const proposed = proposedOptions(turn, all);
    if (proposed.length) {
      const needsTwo = decisionChoiceCount(decisionTask) === 2 && proposed.length === 1;
      const named = proposed.map((option) => optionPhrase(option)).join(' and ');
      if (needsTwo) {
        const second = candidates.find((option) => !proposed.includes(option) && optionMentioned(everything, option))
          ?? candidates.find((option) => !proposed.includes(option));
        if (second) {
          const opening = `Yes, ${named} is a good choice because ${groundedReason(proposed[0])}.`;
          const ask = `We can choose one more, so shall we also choose ${optionPhrase(second)}?`;
          return `${countWords(opening) <= maxWords ? opening : 'Yes, that is a good choice.'} ${countWords(ask) <= maxWords ? ask : 'We can choose one more. Which other option shall we choose?'}`;
        }
      }
      const agreeing = [`Yes, let's go with ${named}, because ${groundedReason(proposed[0])}.`, `Yes, let's go with ${named}.`, "Yes, let's go with that."]
        .find((sentence) => countWords(sentence) <= maxWords) ?? "Yes, let's go with that.";
      return `${agreeing} Tap “Finish and get feedback”.`;
    }
  }

  const build = (option, variant) => {
    const named = option ? optionPhrase(option) : 'that option';
    const reason = groundedReason(option);
    let opening;
    if (asksForNewIdeas(turn)) {
      opening = option
        ? `Okay, what about ${named}? I think it's a good option because ${reason}.`
        : "We've already talked about all the options, so let's compare the two we like best.";
      return option ? opening : `${opening} Which two are you choosing between?`;
    }
    if (askedQuestion && /\b(?:why|how come)\b/i.test(turn) && lastPartnerOption) {
      opening = `I think ${optionPhrase(lastPartnerOption)} is good because ${groundedReason(lastPartnerOption)}.`;
    } else if (askedQuestion && /\b(?:can we|could we|do we need to)\b/i.test(turn)) {
      opening = `Yes, we can, and I think ${named} would be a good idea because ${reason}.`;
    } else if (askedQuestion && /\b(?:how many|which two|which ones|what two)\b/i.test(turn)) {
      opening = `I think we should choose two that suit everyone. For me, ${named} is a good option because ${reason}.`;
    } else if (askedQuestion && /\b(?:which|what)\b.*\b(?:you|your)\b.*\b(?:prefer|choose|like|think)\b/i.test(turn)) {
      opening = `I think I'd choose ${named}, because ${reason}.`;
    } else {
      opening = [`I think ${named} is a good option because ${reason}.`, `For me, ${named} could work well because ${reason}.`, `I quite like ${named}, because ${reason}.`][variant % 3];
    }
    const closer = untouched.includes(option)
      ? [`What do you think about ${named}?`, `Would ${named} work for you?`, `How do you feel about ${named}?`][variant % 3]
      : ['Which one do you think is best for us?', 'Which option are you leaning towards?', 'What would you choose?'][variant % 3];
    return `${opening} ${closer}`;
  };

  // Weeks 1–8 cap every sentence at 20 words: a long option name keeps its
  // sentence but loses the reason, never the whole opinion.
  const fits = (reply) => reply.split(/(?<=[.!?])\s+/).every((sentence) => countWords(sentence) <= maxWords);
  const shorten = (reply, option, variant) => {
    if (fits(reply)) return reply;
    const named = option ? optionPhrase(option) : 'that option';
    const brief = [`I think ${named} is a good option.`, `For me, ${named} could work well.`, `I quite like ${named}.`][variant % 3];
    const closer = ['Which one do you think is best for us?', 'Which option are you leaning towards?', 'What would you choose?'][variant % 3];
    const opening = countWords(brief) <= maxWords ? brief : ['I like that option.', 'That one could work well.', 'I quite like that idea.'][variant % 3];
    return `${opening} ${closer}`;
  };
  const choices = candidates.length ? candidates : [null];
  for (let variant = 0; variant < choices.length * 3; variant++) {
    const option = choices[variant % choices.length];
    const round = Math.floor(variant / choices.length);
    const reply = shorten(build(option, round), option, round);
    if (!repeatsEarlierReply(reply, past)) return reply;
  }
  return shorten(build(choices[0], 1), choices[0], 1);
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

/* ------------------------------------------------- task 41 · item 5 --- */

// "being going", "being doing": "being" before another -ing verb is never
// right in these answers, and a doubled word ("going going") is a slip, not a fix.
const BEING_ING = /\bbeing\s+\w{2,}ing\b|\b(\w+ing)\s+\1\b/gi;

/** A Better phrase that is itself wrong, and was not already in the learner's words. */
function newDoubleIng(before, after) {
  const count = (text) => (String(text).match(BEING_ING) ?? []).length;
  return count(after) > count(before);
}

/**
 * Part 3 "Better" never turns a mishearing into a new error (task 41 · item 5).
 * A change is dropped, and the learner's words stay as they were, when:
 *   - the change produces a phrase that is wrong in itself ("beet going" →
 *     "being going"), or
 *   - it rewrites a word Whisper heard with low confidence (`unclearWords`):
 *     an unclear word is left unchanged rather than guessed.
 * Every other change is kept, so one rejected change never hides the rest.
 *
 * @param {{ text: string, changes: Array<{before: string, after: string, reason?: string}> } | null} wordsToBetter
 * @param {{ unclearWords?: string[] }} [options]
 * @returns {{ wordsToBetter: typeof wordsToBetter, dropped: Array<{before: string, after: string}> }}
 */
export function guardPart3Better(wordsToBetter, { unclearWords = [] } = {}) {
  if (!wordsToBetter?.text || !Array.isArray(wordsToBetter.changes)) return { wordsToBetter: wordsToBetter ?? null, dropped: [] };
  const unclear = new Set((Array.isArray(unclearWords) ? unclearWords : []).map((word) => String(word).toLowerCase()).filter(Boolean));
  const tokens = (text) => String(text ?? '').toLowerCase().match(/[a-z']+/g) ?? [];
  const dropped = [];
  let text = wordsToBetter.text;
  const kept = wordsToBetter.changes.filter((change) => {
    const before = String(change?.before ?? '');
    const after = String(change?.after ?? '');
    const changedWords = tokens(before).filter((word) => !tokens(after).includes(word));
    const guessesUnclear = changedWords.some((word) => unclear.has(word));
    if (!newDoubleIng(before, after) && !guessesUnclear) return true;
    dropped.push({ before, after });
    // Put the learner's own words back in the Better text.
    if (after && text.includes(after)) text = text.replace(after, before);
    return false;
  });
  return {
    wordsToBetter: kept.length ? { ...wordsToBetter, text, changes: kept } : null,
    dropped,
  };
}
