/**
 * Week 5 grammar for the checker: guesses (must, might, may, could, can't) and
 * reported statements (said, told + person). Used from Week 5 on.
 *
 * WEEK5_RULES go into LEARNER_ERROR_RULES (same shape, with `fromWeek`).
 * week5EditReason() stops an AI suggestion that changes a correct guess, a rule
 * with must or mustn't, or a general statement with can.
 *
 * Correct English comes first: when a sentence can be a rule, a general
 * statement or a guess, nothing is corrected.
 */
export const WEEK5_START = 5;

const plain = (value) => String(value ?? '').toLowerCase().replace(/[’‘]/g, "'");
/** The sentence around a place, and the two sentences before it. */
function around(text, at) {
  const open = Math.max(...['.', '!', '?', '\n'].map((mark) => text.lastIndexOf(mark, at - 1))) + 1;
  const stop = text.slice(at).search(/[.!?\n]/);
  return {
    sentence: plain(text.slice(open, stop < 0 ? text.length : at + stop)),
    isQuestion: stop >= 0 && text[at + stop] === '?',
    before: plain(text.slice(0, open)).split(/(?<=[.!?\n])/).filter((part) => part.trim()).slice(-2).join(' '),
  };
}

const OWNER = "the|my|your|his|her|our|their|some|a|an|[a-z]+'s";
/** Things and people that explain what is happening ("the battery", "the postman"). */
const CAUSE = 'batter(?:y|ies)|charger|cable|plug|socket|fuse|screen|wi-?fi|router|connection|signal|internet|network|server|engine|app|virus|software|update|password|bank|post office|postman|postwoman|courier|driver|delivery (?:man|woman|driver)|neighbours?|landlord|landlady|police|boss|manager|doctor|teacher|plumber|electrician|(?:best )?friend|brother|sister|mum|dad|mother|father|son|daughter|cousin|flatmate|husband|wife|cat|dog|wind|rain|weather|traffic|heating|boiler|fridge|washing machine|alarm|doorbell|scam|joke|mistake|trick';
/** People that a rule or an advert asks for. */
const WANTED = 'drivers?|players?|speakers?|students?|members?|residents?|citizens?|person|teachers?|adults?|graduates?|cooks?|nurses?|engineers?|workers?|learners?|leaders?|child|parents?';
const PHRASE_END = "(?=\\s*(?:[.,;!\\n]|$)|\\s+(?:because|so|again|and|but|or)\\b)";

/** Words that make a statement general, not about one situation. */
const GENERAL = /\b(?:if|when|whenever|unless|often|usually|sometimes|always|never|generally|in general|for example|normally|many|most|some people|people|anyone|every|typical(?:ly)?|common(?:ly)?)\b|\b(?:a|an|some|any)\s+[a-z]+\s+(?:won't|doesn't|does not|will not|isn't|stops|breaks|is broken)\b/;
/** One situation now: this phone, somebody at the door, a doubt. */
const ONE_SITUATION = /\b(?:my|his|her|our|their|your|this|the)\s+[a-z]+(?:\s+[a-z]+)?\s+(?:won't|doesn't|does not|will not|isn't|is|has|keeps|stopped|broke|died|went)\b|\b(?:someone|somebody|there's|there is)\b[^.!?]*\b(?:at the door|outside|noise|knocking|ringing|calling|here|now)\b|\b(?:i think|i guess|maybe|perhaps|i'm not sure|i am not sure|right now|at the moment)\b/;
/** The text gives rules or a task, so mustn't and a missing subject are normal. */
const RULE_TEXT = /\b(?:rules?|requirements?|applicants?|candidates?|instructions?|game|homework|task|write|you (?:must|have to|need to|should))\b/;

const TELL = { say: 'tell', says: 'tells', said: 'told', saying: 'telling' };
const SAY = { tells: 'says', told: 'said' };
const CLAUSE_SUBJECT = "i|you|he|she|it|we|they|there|this|these|those|everyone|everybody|someone|somebody|nobody";
const NOUN_VERB = "(?:is|are|was|were|has|have|had|isn't|aren't|wasn't|weren't|hasn't|hadn't|can|can't|could|couldn't|will|won't|would|wouldn't|must|might|did|didn't|does|doesn't|do|don't|[a-z]{2,}ed)";

export const WEEK5_RULES = [
  {
    // "She said me that she was tired." → "She told me that she was tired."
    id: 'said-person', category: 'word_choice', fromWeek: WEEK5_START,
    find(text) {
      const out = [];
      const next = `(?=\\s+(?:that|to|what|where|why|how|when|who|if|about|${CLAUSE_SUBJECT}|(?:the|a|an|my|your|his|her|our|their)\\s+[a-z]+)\\b)`;
      const pattern = new RegExp(`\\b(said|says|say|saying)\\s+(?:(?:me|him|us|them)${next}|(?:her|you)(?=\\s+that\\s+(?:${CLAUSE_SUBJECT}|the|a|an|my|your|his|her|our|their)\\b))`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const verb = m[1].toLowerCase(), person = m[0].split(/\s+/)[1].toLowerCase();
        const fixed = `${TELL[verb]}${m[0].slice(m[1].length)}`;
        out.push({ start: m.index, end: m.index + m[0].length, replacement: fixed,
          explanation: `Use tell, not say, before a person: ${TELL[verb]} ${person}.` });
      }
      return out;
    },
  },
  {
    // "She told that it was fake." → "She said that it was fake." Never "I was
    // told that…", "She told that story well" or "the man I told that…".
    id: 'told-no-person', category: 'word_choice', fromWeek: WEEK5_START,
    find(text) {
      const out = [];
      const clause = `(?=\\s+that\\s+(?:(?:${CLAUSE_SUBJECT})\\s+[a-z']+|(?:the|a|an|my|your|his|her|our|their)\\s+(?!way\\b)(?:[a-z]+\\s+){1,3}${NOUN_VERB})\\b)`;
      const subject = "(?:(?:I|you|he|she|it|we|they|everyone|everybody|someone|somebody)|(?<noun>(?:the|my|your|his|her|our|their)\\s+[a-z]+))";
      const pattern = new RegExp(`(^|[.!?,;:\\n]\\s*|\\b(?:and|but|so|because|then|when|yesterday|also)\\s+)${subject}\\s+(?:(?:also|just|later|then|once|had|has|have)\\s+)?(?<verb>told|tells)${clause}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const wrong = m.groups.verb, at = m.index + m[0].length - wrong.length;
        const verb = SAY[wrong.toLowerCase()];
        // "The people told that it was fake were angry": the people were told.
        const rest = plain(text.slice(at)).split(/[.!?\n]/)[0];
        if (m.groups.noun && (rest.match(/\b(?:is|are|was|were|has|have|had)\b/g) ?? []).length > 1 && !/\b(?:and|but|so|because|when|who|which)\b|,/.test(rest)) continue;
        out.push({ start: at, end: at + wrong.length + ' that'.length, replacement: `${verb} that`,
          // A noun before told may be the person who was told.
          ...(m.groups.noun ? { contextual: true } : {}),
          explanation: `Use say when you do not name the person: ${verb} that. Use tell with a person: ${wrong.toLowerCase()} me that.` });
      }
      return out;
    },
  },
  {
    // "It mustn't be true" as a guess → "It can't be true". "It mustn't be late"
    // is a rule and stays.
    id: 'mustnt-guess', category: 'modal_verb', fromWeek: WEEK5_START, intentRepair: true,
    find(text) {
      const out = [];
      const pattern = new RegExp(`\\b(it|this|that)\\s+(mustn['’]t|must not)\\s+be\\s+(?:(true|possible)|real|(?:the|my|your|his|her|our|their)\\s+(?:${CAUSE}))${PHRASE_END}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const { sentence, before } = around(text, m.index);
        if (RULE_TEXT.test(before) || RULE_TEXT.test(sentence.replace(/\b(?:my|the) teacher\b/, ''))) continue;
        const length = m[1].length + m[0].slice(m[1].length).indexOf(m[2]) + m[2].length + ' be'.length;
        out.push({ start: m.index, end: m.index + length, replacement: `${m[1]} can't be`,
          ...(m[3] ? {} : { contextual: true }),
          explanation: "For a guess, use can't be when you are almost sure that something is not true. Mustn't is for rules." });
      }
      return out;
    },
  },
  {
    // "My phone won't turn on. It can be the battery." → "It might be the
    // battery." Only for one situation now; "it can be the battery" after "if a
    // phone won't turn on" is a correct general statement.
    id: 'can-guess', category: 'modal_verb', fromWeek: WEEK5_START, intentRepair: true,
    find(text) {
      const out = [];
      const pattern = new RegExp(`\\b(it|this|that)\\s+can\\s+be\\s+(?:${OWNER})\\s+(?:${CAUSE})${PHRASE_END}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const { sentence, before, isQuestion } = around(text, m.index);
        if (isQuestion || GENERAL.test(sentence) || GENERAL.test(before)) continue;
        if (!ONE_SITUATION.test(sentence) && !ONE_SITUATION.test(before)) continue;
        out.push({ start: m.index, end: m.index + m[0].search(/\s+be\b/i) + ' be'.length, replacement: `${m[1]} might be`, contextual: true,
          explanation: 'For a guess about one situation, use might, may or could, not can: it might be.' });
      }
      return out;
    },
  },
  {
    // "Must be a scam." → "It must be a scam." Friendly speech leaves it out, so
    // this is for writing and typed answers only.
    id: 'guess-needs-subject', category: 'word_order', fromWeek: WEEK5_START, channel: 'writing',
    find(text) {
      const out = [];
      const guess = "(must|might|could|can['’]t)\\s+be";
      // "Must be a good driver" is what a job advert asks for, not a guess.
      const complement = `(?:an?\\s+(?!(?:[a-z]+\\s+){0,2}(?:${WANTED})\\b)[a-z]+|(?:the|my|your|his|her|our|their)\\s+(?:[a-z]+\\s+)?(?!driver)(?:${CAUSE})|true|fake|real)\\b`;
      const pattern = new RegExp(`(^\\s*|[.!?]\\s+|\\n\\s*|\\b(?:I think|I guess|I'm sure|because|maybe|perhaps)\\s+)(${guess})\\s+${complement}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const at = m.index + m[1].length;
        const { before, isQuestion } = around(text, at);
        if (isQuestion || RULE_TEXT.test(before)) continue;
        // The learner's capital goes to It: "Must be" → "It must be".
        out.push({ start: at, end: at + m[2].length, replacement: `it ${m[2].charAt(0).toLowerCase()}${m[2].slice(1)}`,
          explanation: `In writing, start with a subject: it ${plain(m[3])} be.` });
      }
      return out;
    },
  },
];

const GUESS = "mustn't|must|might|may|could|can't|cannot|can|will|won't|should|has to|have to|needs to|would";
/** Each "<modal> be" or "<modal> + verb" in a text, in order. */
const modals = (text) => [...plain(text).replace(/\bmust not\b/g, "mustn't").replace(/\bcan not\b/g, 'cannot').matchAll(new RegExp(`\\b(${GUESS})\\b`, 'g'))].map((m) => (m[1] === 'cannot' ? "can't" : m[1]));
/** A complement that "mustn't be" can have in a guess, not in a rule. */
const GUESS_COMPLEMENT = new RegExp(`^\\s*(?:true|real|possible|serious|at (?:home|work|school)|here|there|in|asleep|easy|[a-z]+ing|(?:${OWNER})\\s+(?:${CAUSE}))\\b`);

/**
 * Why an AI suggestion must not be made from Week 5 on, or null. A pair that one
 * of the rules above makes never comes here.
 *
 * @param {string} before the learner's words
 * @param {string} after the suggestion
 * @param {string} text the learner's text
 * @param {{ weekNumber?: number|null, channel?: string, at?: number|null }} options
 */
export function week5EditReason(before, after, text, { weekNumber = null, channel = 'speaking', at = null } = {}) {
  if (!(Number(weekNumber) >= WEEK5_START)) return null;
  const source = String(text || before);
  const place = Number.isInteger(at) ? at : plain(source).indexOf(plain(before));
  if (place < 0) return null;
  const { sentence } = around(source, place);
  const open = Math.max(...['.', '!', '?', '\n'].map((mark) => source.lastIndexOf(mark, place - 1))) + 1;
  const lead = plain(source.slice(open, place));
  const rest = plain(source.slice(place + String(before).length)).split(/[.!?\n]/)[0];
  const fixed = `${lead}${plain(after)}${rest}`;
  // Friendly speech can leave out it: "Must be a scam."
  if (channel === 'speaking' && /^\s*(?:must|might|may|could|can't) be\b/.test(sentence) && /^\s*(?:it|this|that|he|she|they|there) (?:must|might|may|could|can't) be\b/.test(fixed)) return 'meaning_changed';
  const from = modals(sentence), to = modals(fixed);
  if (from.length !== to.length) return null;
  for (let i = 0; i < from.length; i += 1) {
    if (from[i] === to[i]) continue;
    // A guess, a rule and a general statement each keep their own modal.
    if (/^(?:can|will)$/.test(from[i]) && /^(?:must|might|may|could)$/.test(to[i])) return 'meaning_changed';
    if (from[i] === 'must' && /^(?:has to|have to|needs to|should|will|can)$/.test(to[i])) return 'meaning_changed';
    // A correct guess with can't, and a rule with mustn't.
    if (from[i] === "can't" && /^(?:mustn't|might|may|could)$/.test(to[i])) return 'meaning_changed';
    if (from[i] === "mustn't") {
      const [, subject = '', complement = ''] = /([a-z']+)\s+(?:mustn't|must not)\s+be\b(.*)$/.exec(sentence) ?? [];
      if (/^(?:you|i|we)$/.test(subject) || !GUESS_COMPLEMENT.test(complement)) return 'meaning_changed';
    }
  }
  return null;
}
