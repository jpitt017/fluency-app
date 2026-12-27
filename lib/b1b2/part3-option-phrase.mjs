/**
 * How a Part 3 option is named inside a sentence, for the partner and for the
 * Part 3 feedback (task 41 · item 1).
 *
 * Options come in three shapes across the 32 weeks:
 *   - noun phrases: "beach", "mountain walk", "a phone with a big screen";
 *   - verb phrases: "chat to neighbours", "Book a café for lunch";
 *   - debate questions: "should homework be banned".
 *
 * A noun phrase is used as it is, with "the" when it has no determiner
 * ("the museum", "the mountain walk"). Only a verb phrase becomes an "-ing"
 * phrase, and only through the hand-checked table below: nothing here builds a
 * word by adding a suffix, so a noun can never turn into "museuming" or
 * "beaching". A verb missing from the table is simply not changed.
 */

/** Every verb that starts (or is coordinated in) an option, with its checked "-ing" form. */
export const OPTION_VERB_GERUNDS = Object.freeze({
  ask: 'asking', book: 'booking', borrow: 'borrowing', bring: 'bringing', buy: 'buying',
  chat: 'chatting', clean: 'cleaning', combine: 'combining', cook: 'cooking', create: 'creating',
  decide: 'deciding', do: 'doing', eat: 'eating', explore: 'exploring', find: 'finding',
  finish: 'finishing', get: 'getting', give: 'giving', go: 'going', have: 'having', help: 'helping',
  hire: 'hiring', invite: 'inviting', join: 'joining', keep: 'keeping', learn: 'learning',
  make: 'making', meet: 'meeting', organise: 'organising', organize: 'organizing', plan: 'planning',
  play: 'playing', practise: 'practising', practice: 'practising', prepare: 'preparing', put: 'putting',
  read: 'reading', record: 'recording', research: 'researching', run: 'running', save: 'saving',
  see: 'seeing', send: 'sending', set: 'setting', share: 'sharing', shop: 'shopping', show: 'showing',
  sit: 'sitting', speak: 'speaking', spend: 'spending', split: 'splitting', start: 'starting',
  stay: 'staying', swim: 'swimming', take: 'taking', talk: 'talking', teach: 'teaching', tell: 'telling',
  travel: 'travelling', try: 'trying', use: 'using', visit: 'visiting', volunteer: 'volunteering',
  wait: 'waiting', walk: 'walking', watch: 'watching', work: 'working', write: 'writing',
  change: 'changing', build: 'building', test: 'testing', grow: 'growing', measure: 'measuring',
  review: 'reviewing', track: 'tracking', consider: 'considering', listen: 'listening', explain: 'explaining',
  block: 'blocking', install: 'installing', call: 'calling',
});

const GERUND_VALUES = new Set(Object.values(OPTION_VERB_GERUNDS));
const DETERMINER = /^(?:a|an|the|some|any|one|two|three|four|five|my|our|your|their|his|her|its|this|that|these|those|no|every|each|more|less|fewer|better|several|all|both|wherever|whatever|online|outdoors|indoors)\b/i;
const PREPOSITIONS = new Set(['on', 'in', 'at', 'with', 'from', 'of', 'for', 'by', 'near', 'to', 'about', 'after', 'before']);

function lowerFirst(text) {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** The option as a verb phrase in "-ing" form, or null when it does not start with a known verb. */
function gerundPhrase(text) {
  const words = text.split(/\s+/);
  const gerund = OPTION_VERB_GERUNDS[words[0].toLowerCase()];
  if (!gerund) return null;
  words[0] = gerund;
  // A coordinated second verb: "watch or read", "try it … and then decide",
  // "cook a meal and talk about it". Only a table verb right after "and",
  // "or" or "and then", and never the last word: "a good tool or book" keeps
  // its noun.
  for (let i = 1; i < words.length - 1 || (i === words.length - 1 && words[i - 1].toLowerCase() === 'then'); i++) {
    const joiner = words[i - 1].toLowerCase();
    const previous = i >= 2 ? words[i - 2].toLowerCase() : '';
    const coordinated = joiner === 'and' || joiner === 'or' || (joiner === 'then' && previous === 'and');
    const next = OPTION_VERB_GERUNDS[words[i].toLowerCase()];
    if (coordinated && next) words[i] = next;
  }
  return words.join(' ');
}

/**
 * The option as it should appear inside a partner sentence or a feedback
 * rewrite. Never invents a word.
 *
 * @param {string} option
 * @returns {string}
 */
export function optionPhrase(option) {
  const raw = String(option ?? '').trim().replace(/[.!?]+$/, '');
  if (!raw) return 'that option';
  const text = lowerFirst(raw);
  const words = text.split(/\s+/);
  // A two-word "-ing" compound is a noun: "cleaning rota", "swimming pool".
  const startsWithIng = /^[a-z]{2,}ing$/.test(words[0]) && !OPTION_VERB_GERUNDS[words[0]];
  if (words.length === 2 && startsWithIng && !/s$/.test(words[1])) return `the ${text}`;
  // Already an "-ing" phrase ("growing plants…", "making a volcano…") or
  // already has a determiner ("a phone with…", "more parks…").
  if (startsWithIng && words.length > 1) return text;
  // One "-ing" word is an activity ("volunteering"), so it takes no article.
  if (words.length === 1 && GERUND_VALUES.has(words[0])) return text;
  if (DETERMINER.test(text)) return text;
  // "just talk about it and change nothing yet" → "just talking about it and changing nothing yet".
  if (/^(?:just|only)$/.test(words[0]) && words.length > 1) {
    const rest = gerundPhrase(words.slice(1).join(' '));
    return rest ? `${words[0]} ${rest}` : text;
  }
  // Debate topics (week 31): "should homework be banned" → "whether homework should be banned".
  const debate = /^should\s+(\S+)\s+(.+)$/i.exec(text);
  if (debate) return `whether ${debate[1]} should ${debate[2]}`;
  const verb = gerundPhrase(text);
  if (verb) return verb;
  // A bare plural before a preposition reads naturally without an article
  // ("solar panels on every roof", "past papers from last year").
  const prepositionAt = words.findIndex((word, index) => index > 0 && PREPOSITIONS.has(word));
  if (prepositionAt > 0 && /[^s]s$/.test(words[prepositionAt - 1])) return text;
  // A plain noun phrase: "the museum", "the mountain walk", "the food market".
  return `the ${text}`;
}

const PRONOUN = /^(?:it|this|that|these|those|both|them|him|her|you|me|us)$/i;

/**
 * The option for a learner who has already talked about it: "a food market"
 * becomes "the food market". A plural with no article ("solar panels on every
 * roof"), an activity ("chatting to neighbours") and a name ("London", "Hyde
 * Park") stay as they are.
 *
 * @param {string} option an option, or the learner's own words
 * @param {{ ownWords?: boolean }} [source] own words come from the middle of a
 *   sentence, so a capital letter there means a name
 * @returns {string}
 */
export function knownOptionPhrase(option, { ownWords = false } = {}) {
  const raw = String(option ?? '').trim().replace(/[.!?]+$/, '');
  const [first = '', second = ''] = raw.split(/\s+/);
  const isName = /^\p{Lu}/u.test(first) && !OPTION_VERB_GERUNDS[first.toLowerCase()] && !DETERMINER.test(raw)
    && (ownWords || /^\p{Lu}/u.test(second));
  if (isName || PRONOUN.test(raw)) return raw;
  return optionPhrase(raw).replace(/^(?:a|an)\s+/i, 'the ');
}

/**
 * Invented "-ing" forms built from an option's noun ("museuming", "beaching",
 * "mountaining walk", "fooding market"), found in `text`. A word that is a real
 * verb form in the table ("walking", "shopping") is never reported.
 *
 * @param {string} text
 * @param {string[]} options
 * @returns {{ found: string, option: string }[]}
 */
export function inventedOptionForms(text, options = []) {
  const source = String(text ?? '');
  const hits = [];
  for (const option of Array.isArray(options) ? options : []) {
    const words = String(option ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const word of words) {
      if (word.length < 3 || OPTION_VERB_GERUNDS[word]) continue;
      const stems = [word, word.replace(/e$/, '')];
      for (const stem of new Set(stems)) {
        const pattern = new RegExp(`\\b${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:ing|ying)\\b`, 'gi');
        for (const match of source.matchAll(pattern)) {
          if (!GERUND_VALUES.has(match[0].toLowerCase())) hits.push({ found: match[0], option });
        }
      }
    }
  }
  return hits;
}

/**
 * Replace each invented option form with the option's correct phrase:
 * "I think museuming is good" → "I think the museum is good";
 * "mountaining walk" → "the mountain walk".
 *
 * @param {string} text
 * @param {string[]} options
 * @returns {string}
 */
export function repairInventedOptionForms(text, options = []) {
  let out = String(text ?? '');
  for (const option of Array.isArray(options) ? options : []) {
    const words = String(option ?? '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    const phrase = optionPhrase(option);
    const first = words[0].toLowerCase();
    if (OPTION_VERB_GERUNDS[first]) continue;
    const rest = words.slice(1).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const stems = [...new Set([first, first.replace(/e$/, '')])].map((stem) => stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    for (const stem of stems) {
      // An article already in front is absorbed, so "the beaching" never becomes "the the beach".
      const pattern = new RegExp(`\\b(?:(?:the|a|an)\\s+)?${stem}(?:ing|ying)${rest ? `(?:\\s+${rest})?` : ''}\\b`, 'gi');
      out = out.replace(pattern, (match) => {
        const head = match.replace(/^(?:the|a|an)\s+/i, '').split(/\s+/)[0].toLowerCase();
        if (GERUND_VALUES.has(head)) return match;
        return /^[A-Z]/.test(match) ? phrase.charAt(0).toUpperCase() + phrase.slice(1) : phrase;
      });
    }
  }
  return out;
}

/**
 * Task 42 · 20: how many options the week's decision goal asks for. "Agree on
 * the two most important" needs two; "Agree on the best phone and give two
 * reasons" needs one — two reasons are not two choices.
 */
export function decisionChoiceCount(decisionTask) {
  const goal = String(decisionTask ?? '').toLowerCase()
    .replace(/\b(?:give|with|for|and)\s+(?:two|2)\s+(?:reasons?|examples?|ways? to check)\b/g, ' ');
  return /\b(?:two|2)\b/.test(goal) ? 2 : 1;
}
