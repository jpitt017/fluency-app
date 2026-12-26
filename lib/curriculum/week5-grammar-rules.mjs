/**
 * Week 5 grammar for the checker: guesses (must, might, may, could, can't) and
 * reported statements (said, told + person). Used from Week 5 on.
 *
 * WEEK5_RULES go into LEARNER_ERROR_RULES (same shape, with `fromWeek`).
 * week5EditReason() stops an AI suggestion that changes a correct guess, a rule
 * with must or mustn't, or a general statement with can.
 *
 * A hit is `certain` (the second AI check cannot stop it), `contextual` (the
 * second check decides) or missing: then nothing is corrected by a rule.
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
    /** Only the sentence just before, and the words before the place. */
    previous: (plain(text.slice(0, open)).split(/(?<=[.!?\n])/).filter((part) => part.trim()).at(-1) ?? '').trim(),
    lead: plain(text.slice(open, at)).trim(),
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
/** A clause starts here. "In winter the car won't start" is a habit, so other
 * words before the subject make a situation unclear. */
const CLAUSE_START = '(?:^|[.!?;\\n]\\s*|\\b(?:and|but|so|now|today)\\s+)';
const NOW_END = '(?=\\s*(?:[.!,;\\n]|$)|\\s+(?:now|today|again|any more|anymore|properly|this morning|this evening|tonight|at the moment|and|so|but)\\b)';
/** Something is not working now. */
const NOT_WORKING = new RegExp(`${CLAUSE_START}(?:my|his|her|our|their|your|this|the)\\s+(?:[a-z-]+\\s+){1,2}(?:(?:won't|will not)\\s+(?:turn on|switch on|start|work|charge|connect|open|load|ring|print)|(?:isn't|is not|aren't|are not|has stopped|have stopped|stopped)\\s+(?:working|charging|printing)|(?:doesn't|does not|don't|do not)\\s+work|(?:is|are)\\s+(?:broken|dead))${NOW_END}`);
/** Somebody is at the door, or there is a noise or a call now. */
const PLACE_END = "(?=\\s*(?:[.!,;\\n]|$)|\\s+(?:now|again|outside|upstairs|downstairs|at the moment|(?:in|from|at|behind|under)\\s+(?:the|my|our)\\s+[a-z]+(?=\\s*(?:[.!,;\\n]|$))|and|so|but)\\b)";
const AT_THE_DOOR = new RegExp(`${CLAUSE_START}(?:(?:someone|somebody)(?:'s| is)\\s+(?:at the (?:front |back )?door|outside|knocking(?: (?:at|on) the door)?|ringing(?: the (?:door)?bell)?|calling(?: me| us)?)|there(?:'s| is)\\s+(?:someone|somebody)\\s+(?:at the (?:front |back )?door|outside)|(?:the|my|our)\\s+(?:doorbell|phone|bell)\\s+is\\s+ringing|(?:there(?:'s| is)|i (?:can )?hear)\\s+(?:a|some)\\s+(?:[a-z]+\\s+)?noises?)${PLACE_END}`);
const THING_CAUSE = 'batter(?:y|ies)|charger|cable|plug|socket|fuse|screen|wi-?fi|router|connection|signal|internet|network|server|engine|software|update|weather|heating|boiler';
const PERSON_CAUSE = 'postman|postwoman|courier|driver|delivery (?:man|woman|driver)|neighbours?|landlord|landlady|police|bank|boss|manager|doctor|teacher|plumber|electrician|friend|brother|sister|mum|dad|mother|father|son|daughter|cousin|flatmate|husband|wife|cat|dog|wind|rain';
/** "It can be the battery or the charger" can be a correct list of causes. */
const FULL_END = '(?=\\s*(?:[.!\\n]|$)|,?\\s+because\\b)';
const THE_THING = new RegExp(`^it can be (?:the|my|your|his|her|our|their) (?:${THING_CAUSE})${FULL_END}`);
const THE_PERSON = new RegExp(`^it can be (?:the|my|your|his|her|our|their) (?:${PERSON_CAUSE})${FULL_END}`);
/** Words that show a guess, but not what is happening. */
const UNSURE = /\b(?:i think|i guess|maybe|perhaps|i'm not sure|i am not sure|i don't know why|i don't know who)\b/;
/** The writer says that something is not true. */
const DOUBT = /(?:\b(?:i|we) (?:don't|do not|can't|cannot) believe (?:it|this|that|him|her|them)|\b(?:that's|that is|it's|it is) impossible|\b(?:i'm|i am) sure (?:that )?(?:it's|it is|this is|that is) (?:false|fake|not true|a lie|a scam))(?=\s*(?:[.!,;\n]|$)|\s+(?:and|so|because)\b)/;
const CLAUSE_SUBJECT = "i|you|he|she|it|we|they|there|this|these|those|everyone|everybody|someone|somebody|nobody";
const NOUN_VERB = "(?:is|are|was|were|has|have|had|isn't|aren't|wasn't|weren't|hasn't|hadn't|can|can't|could|couldn't|will|won't|would|wouldn't|must|might|did|didn't|does|doesn't|do|don't|[a-z]{2,}ed)";

/** Somebody gave some news, so "It mustn't be true" can be a guess about it. */
const NEWS = /\b(?:(?:he|she|it|they|[a-z]+) (?:says|said|tells|told)|(?:i|we) (?:just )?(?:heard|read|got|received))\b/;
/** One person tells a fact: "He says that he is a prince.", "She told me that…". */
const REPORTED_CLAUSE = `(?:that\\s+)?(?:(?:${CLAUSE_SUBJECT})\\s+[a-z']+|(?:the|a|an|my|your|his|her|our|their)\\s+(?:[a-z]+\\s+){1,3}${NOUN_VERB}|[a-z]+\\s+${NOUN_VERB})\\b`;
const TELLS_NEWS = new RegExp(`^(?:(?:yesterday|today|last night|this morning|and|but|so),?\\s+)?(?:(?:the|my|your|his|her|our|their|a|an)\\s+(?:[a-z]+\\s+)?[a-z]+|(?!(?:i|you|we|who|nobody|never|not)\\b)[a-z]+)\\s+(?:just\\s+)?(?:(?:says?|said)\\s+|(?:tells?|told)\\s+(?:me|us|him|her|them|everyone|everybody)\\s+)${REPORTED_CLAUSE}[^?]*$`);
/** The news may be about a task: then the second check decides. */
const MAYBE_TASK = /\b(?:teacher|tutor|examiner|exam|test|quiz|class|lesson|exercise|activity|story|sentence|statement|answer|example|text|play|pretend|imagine|invent|invented|choose|make up|fake|false|must|mustn't|should|have to|has to|need|needs|(?:i|you|we) (?:can|could|may))\b/;
/** Before the news, must counts only in an instruction ("You must…"), not in a
 * guess: "It must be a trick. He says that he is a prince." */
const mayBeTask = (before, news) => MAYBE_TASK.test(news)
  || MAYBE_TASK.test(before.trim().slice(0, -news.length).replace(/(?<!\b(?:i|you|we|they|students|learners|everyone|everybody) )\b(?:must|mustn't)\b/g, ''));

/** A strange or broken thing, told as a fact. */
const STRANGE = /\b(?:got|received|have|had|saw|see|heard|hear|found|is|was|looks?|looked|seems?|seemed|sounds?|sounded|makes?|made|there's)\b[^.!?\n]*\b(?:strange|weird|odd|suspicious|unusual)\b/;
const WISH = /\b(?:want|wants|need|needs|looking for|look for|would like|i'd like|tips?|ideas?|advice|list|please|let's)\b/;

/** The text gives rules or a task, so mustn't and a missing subject are normal. */
const RULE_TEXT = /\b(?:rules?|requirements?|applicants?|candidates?|instructions?|game|homework|task|write|you (?:must|have to|need to|should))\b/;

/** What a guess about a strange or broken thing says: "Must be a scam." */
const EXPLAINS = new RegExp(`^(?:must|might|could|can't) be (?:an? (?:(?:bad|big|silly|stupid) )?(?:scam|joke|mistake|trick|virus)|(?:the|my|your|his|her|our|their) (?:${THING_CAUSE}|${PERSON_CAUSE})|fake)(?=\\s*(?:[.!,;\\n]|$)|\\s+(?:because|and|so|but)\\b)`);

const TELL = { say: 'tell', says: 'tells', said: 'told', saying: 'telling' };
const SAY = { tells: 'says', told: 'said' };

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
    id: 'mustnt-guess', category: 'modal_verb', fromWeek: WEEK5_START,
    find(text) {
      const out = [];
      const pattern = new RegExp(`\\b(it|this|that)\\s+(mustn['’]t|must not)\\s+be\\s+(?:(true|possible)|real|(?:the|my|your|his|her|our|their)\\s+(?:${CAUSE}))${PHRASE_END}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const { sentence, before, previous, lead } = around(text, m.index);
        // "A false name is fine. It mustn't be real." is a rule.
        const certain = DOUBT.test(previous) || DOUBT.test(lead);
        // After news from somebody, "It mustn't be true" is a guess. Only "true":
        // "It mustn't be real" can still be a rule.
        const doubtsNews = m[3]?.toLowerCase() === 'true' && /^it$/i.test(m[1]) && /^(?:(?:but|and|so|well),?)?$/.test(lead)
          && TELLS_NEWS.test(previous) && !mayBeTask(before, previous);
        if (GENERAL.test(sentence) || (!certain && !doubtsNews && previous && !NEWS.test(previous))) continue;
        if (RULE_TEXT.test(before) || RULE_TEXT.test(sentence.replace(/\b(?:my|the) teacher\b/, ''))) continue;
        const length = m[1].length + m[0].slice(m[1].length).indexOf(m[2]) + m[2].length + ' be'.length;
        out.push({ start: m.index, end: m.index + length, replacement: `${m[1]} can't be`,
          ...(doubtsNews || (certain && /\s(?:true|real|possible)$/i.test(m[0])) ? { certain: true, intentRepair: true } : { contextual: true }),
          explanation: "For a guess, use can't be when you are almost sure that something is not true. Mustn't is for rules." });
      }
      return out;
    },
  },
  {
    // "My phone won't turn on. It can be the battery." → "It might be the
    // battery." Only for one situation now; "it can be the battery" after "if a
    // phone won't turn on" is a correct general statement.
    id: 'can-guess', category: 'modal_verb', fromWeek: WEEK5_START,
    find(text) {
      const out = [];
      const pattern = new RegExp(`\\b(it|this|that)\\s+can\\s+be\\s+(?:${OWNER})\\s+(?:${CAUSE})(?!\\s+or\\b|,\\s+(?:or|and|the|my|your|a|an)\\b)${PHRASE_END}`, 'gi');
      for (const m of text.matchAll(pattern)) {
        const { sentence, before, previous, lead, isQuestion } = around(text, m.index);
        if (isQuestion || GENERAL.test(sentence) || GENERAL.test(before)) continue;
        // "My phone is old, but it can be an alarm": what it is good for.
        const seen = lead || previous;
        const broken = NOT_WORKING.test(seen), visitor = AT_THE_DOOR.test(seen);
        if (!broken && !visitor && !UNSURE.test(lead) && !UNSURE.test(previous)) continue;
        const guess = plain(text.slice(m.index)).replace(/\s+/g, ' ');
        const certain = /^$|[.!;,]$|\b(?:so|and)$/.test(lead) && ((broken && THE_THING.test(guess)) || (visitor && (THE_PERSON.test(guess) || (/noise/.test(seen) && THE_THING.test(guess)))));
        out.push({ start: m.index, end: m.index + m[0].search(/\s+be\b/i) + ' be'.length, replacement: `${m[1]} might be`,
          ...(certain ? { certain: true, intentRepair: true } : { contextual: true }),
          explanation: 'For a guess about one situation, use might, may or could, not can: it might be.' });
      }
      return out;
    },
  },
  {
    // "Must be a scam." has no subject: add It. Friendly speech leaves it out, so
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
        const { before, previous, isQuestion } = around(text, at);
        if (isQuestion || RULE_TEXT.test(before) || WISH.test(previous)) continue;
        const opensSentence = !/[a-z]\s*$/i.test(m[1]);
        const strange = !GENERAL.test(previous) && (STRANGE.test(previous) || NOT_WORKING.test(previous));
        // Notes, lists and requirements also start with Must: "Must be a cheap
        // one." A rule corrects only a guess about something strange or broken,
        // and the second check decides about a guess that stands alone.
        if (opensSentence && previous && !strange) continue;
        const explains = EXPLAINS.test(plain(text.slice(at)).replace(/\s+/g, ' '));
        if (opensSentence && !explains) continue;
        const certain = opensSentence && strange;
        // The learner's capital goes to It: "Must be" → "It must be".
        out.push({ start: at, end: at + m[2].length, replacement: `it ${m[2].charAt(0).toLowerCase()}${m[2].slice(1)}`,
          ...(certain ? { certain: true, intentRepair: true } : { contextual: true }),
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

/** "Must be a cheap one.": a sentence that starts with a modal and no subject. */
const BARE_GUESS = /(?:^|[.!?\n]["')]*\s*)(must|might|could|can(?:'|no)t|can not) be\b/g;
const SPOKEN_BARE_GUESS = /(?:^|[.!?\n]["')]*\s*)(must|might|may|could|can(?:'|no)t|can not) be\b/g;
const bareGuesses = (text, pattern) => [...plain(text).matchAll(pattern)].map((m) => m.index + m[0].indexOf(m[1]));
/** Places where our own rule finds a guess without its subject. */
const ownGuesses = (text) => new Set(WEEK5_RULES.find((rule) => rule.id === 'guess-needs-subject').find(text).map((hit) => hit.start));

/**
 * A note ("I want a phone. Must be a cheap one.") and friendly speech ("Must be
 * a scam.") need no subject. True when a suggestion adds one, or joins the note
 * to the sentence before, in a place where our own rule finds no guess.
 */
function completesNote(before, after, source, place, channel) {
  const pattern = channel === 'speaking' ? SPOKEN_BARE_GUESS : BARE_GUESS;
  const end = place + String(before).length;
  const own = channel === 'speaking' ? new Set() : ownGuesses(source);
  const all = bareGuesses(source, pattern);
  // Inside the learner's words, or straight after them.
  const touched = all.filter((start) => start >= place && start <= end + 3);
  // "a phone, and it. Must be": the subject landed on the wrong side of the stop.
  const added = plain(after).slice(plain(before).length);
  if (touched.some((start) => start > end) && plain(after).startsWith(plain(before)) && /\b(?:it|this|that|they)$/.test(added)) return true;
  if (!touched.length || touched.every((start) => own.has(start))) return false;
  return bareGuesses(source.slice(0, place) + after + source.slice(end), pattern).length < all.length;
}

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
  if (completesNote(before, after, source, place, channel)) return 'meaning_changed';
  // "She said him too". "She said me too" is in correct-english-guard.mjs, for every week.
  if (/\bsaid (?:you|him|her|us|them) (?:too|neither)\b/.test(sentence) && /\btold\b/.test(fixed) && !/\btold\b/.test(sentence)) return 'meaning_changed';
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

/**
 * An AI version of a typed sentence with the learner's own "will be" put back:
 * "It will be the postman" is a correct guess, never "It might be" or "must be".
 */
export function withWillBeKept(answer, corrected, weekNumber = /** @type {number|null} */ (null)) {
  if (!(Number(weekNumber) >= WEEK5_START)) return corrected;
  let kept = String(corrected ?? '');
  for (const [own, subject] of String(answer ?? '').matchAll(/([\p{L}]+)(?:\s+will|['’]ll)\s+(?:(?:probably|definitely)\s+)?be\b/giu)) {
    if (plain(kept).includes(plain(own))) continue;
    kept = kept.replace(new RegExp(`(?<!\\p{L})${subject}\\s+(?:must|might|may|could)\\s+(?:(?:probably|definitely)\\s+)?be(?!\\p{L})`, 'iu'), own);
  }
  return kept;
}

/** An AI version of a typed sentence without the subject it added to a note. */
export function withNotesKept(answer, corrected, weekNumber = /** @type {number|null} */ (null)) {
  if (!(Number(weekNumber) >= WEEK5_START)) return corrected;
  const source = String(answer ?? '');
  if (!completesNote(source, String(corrected ?? ''), source, 0, 'writing')) return corrected;
  const own = ownGuesses(source);
  let kept = String(corrected ?? '');
  for (const start of bareGuesses(source, BARE_GUESS)) {
    if (own.has(start)) continue;
    const words = /^\S+(?: not)? be(?: \S+)?/i.exec(source.slice(start))?.[0] ?? '';
    kept = kept.replace(new RegExp(`(?<![\\p{L}])(?:it|this|that) ${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu'), words);
  }
  // Joined to the sentence before, or other words: the learner's text stays.
  return completesNote(source, kept, source, 0, 'writing') ? source : kept;
}
