/**
 * Detect the form the learner actually wrote, for the "You used …" label, and
 * extract the whole verb form from their answer (never only the participle,
 * never the target form when a different one was written).
 *
 * Detection is structural, not model-based: auxiliary + participle/-ing
 * patterns over the expanded answer tokens. What we cannot classify falls
 * back to the item's own rule family, which is honest for the bare-present
 * and bare-past simple items in this bank.
 */
import { answersEquivalent, tokenizeForMarking } from '../b1b2/contractions.mjs';
import { PAST_PARTICIPLES } from './past-participles.mjs';

const PARTICIPLES = new Set();
for (const entry of PAST_PARTICIPLES) {
  for (const form of String(entry.participle).split('/')) PARTICIPLES.add(form.trim().toLowerCase());
  for (const form of String(entry.past).split('/')) PARTICIPLES.add(form.trim().toLowerCase());
}

const ADVERBS = new Set([
  'never', 'ever', 'just', 'already', 'usually', 'always', 'often', 'sometimes',
  'not', 'really', 'actually', 'also', 'still', 'only', 'recently', 'lately',
  'yet', 'quite', 'almost', 'probably', 'certainly', 'surely', 'maybe', 'perhaps',
  'hardly', 'nearly', 'almost',
]);
const SUBJECTS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they']);
const BOUNDARIES = new Set([
  'a', 'an', 'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this', 'that', 'these', 'those',
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'us', 'them',
  'in', 'on', 'at', 'to', 'of', 'for', 'with', 'about', 'by', 'from', 'as', 'into', 'over', 'before', 'after', 'since', 'during', 'until', 'till', 'while', 'when', 'if', 'because', 'and', 'but', 'so', 'or', 'then', 'than', 'there', 'here',
]);

/** Joined, normalised answer text (arrays become ' ... ' as elsewhere). */
export function answerTextOf(answer) {
  return (Array.isArray(answer) ? answer.join(' ... ') : String(answer ?? '')).trim();
}

function tokensOf(answer) {
  return tokenizeForMarking(answerTextOf(answer));
}

const isIng = (token) => /ing$/.test(token) && token.length > 4;
const isPastToken = (token) => (PARTICIPLES.has(token) || /ed$|ied$/.test(token)) && !['was', 'were', 'been'].includes(token);
const looksParticiple = (token) => /(ed|en|wn|ne|ung|unk|led|oid|ood|ought|aught|ought|ade|ook|own|ew|ought|ought)$/.test(token) || PARTICIPLES.has(token);

const DETERMINERS = new Set(['a', 'an', 'the', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'this', 'that', 'these', 'those']);

/** "We're going to the cinema" is the verb go, not "going to" + verb. */
const isGoingToPlace = (tokens, index) => tokens[index] === 'going' && tokens[index + 1] === 'to' && DETERMINERS.has(tokens[index + 2]);

/** Index of the auxiliary the answer hangs off, or -1. */
function auxiliaryIndex(tokens) {
  const index = plainAuxiliaryIndex(tokens);
  // "didn't use to" has no other auxiliary; "don't have to" starts at "don't".
  const useTo = tokens.findIndex((token, at) => token === 'use' && tokens[at + 1] === 'to');
  let start = index === -1 ? useTo : index;
  while (start > 0 && ['do', 'does', 'did', 'not'].includes(tokens[start - 1])) start -= 1;
  return start;
}

function plainAuxiliaryIndex(tokens) {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (['had', 'have', 'has', "'ve", "'d", "'s", "'m", 'was', 'were', 'am', 'is', 'are', 'will', "'ll", 'would', 'can', 'could', 'should', 'must', 'may', 'might'].includes(token)) return index;
    // 'have to' / 'has to' / 'going to' / 'used to' / 'do not have to'
    if ((token === 'have' || token === 'has') && tokens[index + 1] === 'to') return index;
    if (token === 'going' && tokens[index + 1] === 'to') return index;
    if (token === 'used' && tokens[index + 1] === 'to') return index;
    if (token === 'to' && tokens[index - 1] === 'used') continue;
  }
  return -1;
}

/**
 * The whole verb form the learner wrote, e.g. "had known", "were driving",
 * "drove". For a single gap answer that is the answer; for a full-sentence
 * answer the auxiliary chain plus the lexical verb are isolated, written in
 * the learner's own words ("I'm meeting", "Can I leave").
 */
export function extractVerbPhrase(answer) {
  const raw = answerTextOf(answer);
  const rawWords = raw.split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return null;
  // Keep only words that produce tokens, so separators like "..." never land
  // inside the extracted phrase.
  const words = [];
  const flat = [];
  const owner = []; // flat token index -> kept word index
  for (const word of rawWords) {
    const tokens = tokenizeForMarking(word);
    if (tokens.length === 0) continue;
    words.push(word);
    for (const token of tokens) {
      flat.push(token);
      owner.push(words.length - 1);
    }
  }
  if (flat.length === 0) return null;
  const phraseWords = (firstFlat, lastFlat) => words.slice(owner[firstFlat], owner[lastFlat] + 1).join(' ').replace(/[.,;:!?]+$/, '');

  const start = auxiliaryIndex(flat);
  if (start === -1) {
    // Multi-blank answers are shown part by part: ['Have', 'lived'] -> "Have lived".
    if (Array.isArray(answer) && flat.length <= 4) {
      return answer.map((part) => String(part).trim()).filter(Boolean).join(' ');
    }
    // "I knew her for years" -> "knew"; "never saw" -> "saw".
    for (let index = 0; index < flat.length; index += 1) {
      const token = flat[index];
      if (ADVERBS.has(token) || BOUNDARIES.has(token) || SUBJECTS.has(token)) continue;
      if (isPastToken(token)) return flat[index - 1] === 'never' ? `${words[owner[index] - 1]} ${words[owner[index]]}` : words[owner[index]];
    }
    if (flat.length <= 3) return Array.isArray(answer) ? answer.map((part) => String(part).trim()).filter(Boolean).join(' ') : raw;
    return null;
  }
  let lexical = 0;
  let last = start;
  for (let index = start; index < flat.length; index += 1) {
    const token = flat[index];
    if (index > start && isGoingToPlace(flat, index)) return phraseWords(start, index);
    if (SUBJECTS.has(token)) continue; // a pronoun inside the chain is not the lexical verb
    const isAux = /^(had|have|has|'ve|'d|'s|'m|was|were|am|is|are|will|'ll|would|can|could|should|must|may|might|be|been|being|to|not|going|used|use|do|does|did|n't|re)$/.test(token)
      || ADVERBS.has(token);
    last = index;
    if (!isAux) {
      lexical += 1;
      break; // the first lexical verb closes the phrase ("have been learning")
    }
  }
  if (lexical === 0) last = flat.length - 1;
  return phraseWords(start, last);
}

/**
 * The family of form the answer is written in. Returns one of the rule ids
 * used in the item banks, or null when the structure cannot be told apart
 * (callers then fall back to the item's rule, which is honest for bare
 * simple-tense answers).
 */
export function detectStructuralFamily(item, answer) {
  const tokens = tokensOf(answer);
  if (tokens.length === 0) return null;
  const has = (token) => tokens.includes(token);
  const nextAfter = (index) => tokens[index + 1];
  const find = (pred) => tokens.findIndex(pred);

  // Going-to / used-to / will decide the form before helper verbs do,
  // so "am going to have" is not read as a present perfect.
  const going = find((token) => token === 'going');
  if (going !== -1 && tokens[going + 1] === 'to' && !isGoingToPlace(tokens, going)) return 'going-to-plan-prediction';
  const used = find((token) => token === 'used' || token === 'use');
  if (used !== -1 && tokens[used + 1] === 'to') return 'used-to-would';

  // "be allowed to" / "be able to" are modal-like; read them before the passive rules do.
  if (has('allowed')) return has('not') ? 'prohibition-mustnt' : 'permission-can-could';
  if (has('able')) return 'ability-can-could';
  // have to / has to (+ optional not), must, should, can/could
  const to = find((token) => token === 'to');
  if (to !== -1) {
    const before = tokens.slice(Math.max(0, to - 3), to);
    if (before.some((token) => token === 'have' || token === 'has')) {
      return before.includes('not') ? 'no-obligation-dont-have-to' : 'obligation-have-to-must';
    }
  }
  if (has('must')) return has('not') ? 'prohibition-mustnt' : 'obligation-have-to-must';
  if (has('should')) return 'advice-should';
  if (has('will') || has("'ll")) return 'will-offer-opinion';
  if (has('can') || has('could') || has('may')) return 'ability-can-could';
  // 'would' is the past of 'will' here only for the used-to/would item family;
  // a bare 'would' elsewhere is a conditional, so leave the item's rule to decide.
  if (has('would') && item?.rule === 'used-to-would') return 'used-to-would';

  // have/has (+ optional adverb) + been + -ing → present perfect continuous
  const been = find((token) => token === 'been');
  // "'s" is also "is": "'s coming", or "'s held" in an exercise on the passive.
  const isFor = (index) => {
    if (tokens[index] !== "'s") return false;
    const next = tokens.slice(index + 1).find((token) => !ADVERBS.has(token)) ?? '';
    return isIng(next) || String(item?.rule ?? '').endsWith('-passive');
  };
  const haveLike = tokens.findIndex((token, index) => ['have', 'has', "'ve", "'s"].includes(token) && !isFor(index));
  if (haveLike !== -1 && been > haveLike && isIng(nextAfter(been) ?? '')) {
    return 'present-perfect-continuous';
  }
  // had (+ adverbs) + participle → past perfect
  const had = find((token) => token === 'had' || token === "'d");
  if (had !== -1) {
    for (let index = had + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (ADVERBS.has(token)) continue;
      if (isIng(token)) return null;
      if (looksParticiple(token) || /ed$|en$/.test(token)) return 'past-perfect';
      return null;
    }
    return 'past-perfect';
  }
  // have/has (+ adverbs) + non-ing participle → present perfect
  if (haveLike !== -1 && haveLike !== been) {
    for (let index = haveLike + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (ADVERBS.has(token) || token === "'s") continue;
      if (isIng(token)) return 'present-perfect-continuous';
      if (token === 'been') continue;
      if (looksParticiple(token) || /ed$|en$|wn$/.test(token)) return 'present-perfect-experience';
      return null;
    }
    return null;
  }
  // was/were + -ing → past continuous; + participle → past passive
  const wasWere = find((token) => token === 'was' || token === 'were');
  if (wasWere !== -1) {
    for (let index = wasWere + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (ADVERBS.has(token)) continue;
      if (isIng(token)) return 'past-continuous';
      if (looksParticiple(token) || /ed$|en$/.test(token)) return 'past-simple-passive';
      return null;
    }
    return null;
  }
  // am/is/are + -ing → present continuous; + participle → present passive
  const bePresent = find((token) => ['am', 'is', 'are', "'s", "'m", 're'].includes(token));
  if (bePresent !== -1) {
    for (let index = bePresent + 1; index < tokens.length; index += 1) {
      const token = tokens[index];
      if (ADVERBS.has(token)) continue;
      if (token === 'been') continue;
      if (isIng(token)) return 'present-continuous-arrangement';
      if (looksParticiple(token) || /ed$|en$/.test(token)) return 'present-simple-passive';
      return null;
    }
    return null;
  }
  // comparatives: 'more … than' or '-er than'
  if (has('than') && (has('more') || tokens.some((token) => /(?:er|ier)$/.test(token)))) return 'comparatives';
  // contrast linkers
  for (const linker of ['however', 'nevertheless', 'instead', 'although', 'though', 'yet']) {
    if (has(linker)) return 'contrast-linkers';
  }
  if (tokens[0] === 'on' && tokens[1] === 'the' && tokens[2] === 'other' && tokens[3] === 'hand') return 'contrast-linkers';
  // relative clauses: a relative pronoun or adverb
  for (const relative of ['who', 'whose', 'which', 'where', 'that']) {
    if (has(relative)) return 'relative-clauses';
  }
  if (has('did')) return 'past-simple-finished';
  // No auxiliary anywhere: a bare past-simple answer such as 'drove' or a
  // full sentence like "I knew her for years before we worked together."
  for (const token of tokens) {
    if (ADVERBS.has(token) || BOUNDARIES.has(token) || SUBJECTS.has(token)) continue;
    if (isPastToken(token)) return 'past-simple-finished';
  }
  return null;
}

const RULE_FAMILIES = new Map(Object.entries({
  'past-perfect': 'past-perfect',
  'past-simple-finished': 'past-simple-finished',
  'past-continuous': 'past-continuous',
  'used-to-would': 'used-to-would',
  'present-perfect-experience': 'present-perfect-experience',
  'present-perfect-continuous': 'present-perfect-continuous',
  'present-continuous-arrangement': 'present-continuous-arrangement',
  'present-simple-timetable': 'present-simple-timetable',
  'present-simple-habit': 'present-simple-habit',
  'time-clauses-present-simple': 'time-clauses-present-simple',
  'going-to-plan-prediction': 'going-to-plan-prediction',
  'will-offer-opinion': 'will-offer-opinion',
  'present-simple-passive': 'present-simple-passive',
  'past-simple-passive': 'past-simple-passive',
  'conditionals-0-2': 'conditionals-0-2',
  'obligation-have-to-must': 'obligation-have-to-must',
  'no-obligation-dont-have-to': 'no-obligation-dont-have-to',
  'advice-should': 'advice-should',
  'prohibition-mustnt': 'prohibition-mustnt',
  'question-word-order': 'question-word-order',
  'contrast-linkers': 'contrast-linkers',
  'relative-clauses': 'relative-clauses',
  'comparatives': 'comparatives',
  'ability-can-could': 'ability-can-could',
  'permission-can-could': 'permission-can-could',
}));

/** The rule family the item targets (fall-back family when undetectable). */
export function ruleFamily(rule) {
  return RULE_FAMILIES.get(rule) ?? null;
}

/** The learner wrote our model answer, in its full or its short form. */
function isModelAnswer(item, answer) {
  if (item?.key == null) return false;
  const joined = (value) => answerTextOf(Array.isArray(value) ? value : String(value).split(/\s*\.{3}\s*/));
  return answersEquivalent(joined(answer), joined(item.key));
}

const TIME_CLAUSE = /\b(?:when|as soon as|before|after|until)\s+(?:i|you|he|she|it|we|they)\s+[\p{L}'’]+/iu;

/**
 * "as soon as I finish": the part of a whole sentence that shows the present
 * simple after a time word. The other half of the sentence uses will.
 */
export function timeClausePhrase(item, answer) {
  return item?.rule === 'time-clauses-present-simple' ? TIME_CLAUSE.exec(answerTextOf(answer))?.[0] ?? null : null;
}

/**
 * Best family for this answer in this item's context. One word on its own can
 * look like another form ("had" in "If I had more money"), so our own model
 * answer is always named by the item's own rule.
 */
export function detectFamily(item, answer) {
  const own = ruleFamily(item?.rule);
  if (own && (isModelAnswer(item, answer) || timeClausePhrase(item, answer))) return own;
  const structural = detectStructuralFamily(item, answer);
  if (structural === 'ability-can-could' && item?.rule === 'permission-can-could') return 'permission-can-could';
  return structural ?? own;
}

const FORM_LABELS = Object.freeze({
  'past-perfect': 'the past perfect',
  'past-simple-finished': 'the past simple',
  'past-continuous': 'the past continuous',
  'used-to-would': 'a form for past habits and states',
  'present-perfect-experience': 'the present perfect',
  'present-perfect-continuous': 'the present perfect continuous',
  'present-continuous-arrangement': 'the present continuous',
  'present-simple-timetable': 'the present simple for a timetable',
  'present-simple-habit': 'the present simple for a habit',
  'time-clauses-present-simple': 'the present simple after a time word',
  'present-simple-passive': 'the present passive',
  'past-simple-passive': 'the past passive',
  'conditionals-0-2': 'a conditional sentence',
  'obligation-have-to-must': 'have to or must for an obligation',
  'no-obligation-dont-have-to': 'don’t have to when something is not necessary',
  'advice-should': 'should for advice',
  'prohibition-mustnt': 'mustn’t for something that is not allowed',
  'question-word-order': 'the correct word order in a question',
  'contrast-linkers': 'a linking word to show a contrast',
  'relative-clauses': 'a relative clause',
  'comparatives': 'a comparative to compare two things',
  'ability-can-could': 'can or could for ability',
  'permission-can-could': 'can or could to ask permission',
});

/** The B1 label for the family the learner wrote. */
export function formLabel(item, answer) {
  // An item with no rule asks about the meaning: there is no form to name.
  if (!ruleFamily(item?.rule)) return null;
  const family = detectFamily(item, answer);
  if (!family) return null;
  if (family === 'going-to-plan-prediction') {
    return item?.rule === 'going-to-plan-prediction' && /predict|look/i.test(String(item?.hint ?? ''))
      ? 'going to for a prediction'
      : 'going to';
  }
  if (family === 'will-offer-opinion') return item.rule === family ? 'will for an offer or opinion' : 'will';
  if (family === 'comparatives' && /\bthe (?:most|least|best|worst|\w+est)\b/i.test(answerTextOf(answer))) {
    return 'a superlative to compare one thing with all the others';
  }
  // "Can't" where the item practises mustn't, or "wasn't able to" for couldn't:
  // the label would name a form or a use that is not the learner's.
  const text = answerTextOf(answer);
  if (family === 'ability-can-could' && (item.rule !== family || /\bable\b/i.test(text))) return null;
  if (/\ballowed\b/i.test(text) || /^may\b/i.test(text)) return null;
  return FORM_LABELS[family] ?? null;
}
