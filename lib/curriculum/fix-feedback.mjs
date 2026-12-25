/**
 * Shared deterministic feedback for "Fix this sentence" cards and perfect
 * tenses. Used by weekly grammar, Review and (through the same record) Labs
 * cards, so a repair is accepted or explained the same way everywhere.
 */
import { answersEquivalent, normalizeDiffWord } from '../b1b2/contractions.mjs';
import {
  acceptedParticipleForms,
  likeExample,
  PAST_PARTICIPLES,
  participleFor,
  participleGroupExample,
  perfectFormBox,
  regularPastForm,
  verbForParticiple,
} from './past-participles.mjs';
import { onlyTimePhraseMoved, provenMistake } from './word-proof.mjs';

const ADVERBS = new Set(['already', 'never', 'just', 'ever', 'not', 'still', 'always', 'often']);
const STATIVE = new Set(['know', 'like', 'love', 'hate', 'want', 'need', 'believe', 'understand', 'remember', 'mean', 'own', 'belong']);

function rawWords(value) {
  return String(value ?? '').trim().split(/\s+/).filter(Boolean);
}

/**
 * Fix-this-sentence comparison keeps meaningful commas, but still allows the
 * optional comma after one introductory when/while/as-soon-as clause.
 */
function fixEquivalent(attempt, reference) {
  if (answersEquivalent(attempt, reference, { preserveCommas: true })) return true;
  // The authored reference may have one comma after an introductory
  // when/while/as-soon-as clause; the learner may leave that comma out. Never
  // strip a comma from the learner's side: moving it somewhere else is a
  // different sentence, not a missing introductory comma.
  const text = String(reference ?? '').trim();
  if (!/^(?:when|while|as soon as)\b/i.test(text)) return false;
  if ((text.match(/,/g) ?? []).length !== 1) return false;
  const withoutIntroComma = text.replace(/^(when|while|as soon as)\b([^,]*),\s*/i, '$1$2 ');
  return answersEquivalent(attempt, withoutIntroComma, { preserveCommas: true });
}

function normWords(value) {
  return rawWords(value).map((word) => normalizeDiffWord(word)).filter(Boolean);
}

function lcsPairs(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] && b[j] && a[i] === b[j]
        ? 1 + dp[i + 1][j + 1]
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] && a[i] === b[j]) { pairs.push([i, j]); i += 1; j += 1; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i += 1;
    else j += 1;
  }
  return pairs;
}

function runs(indices) {
  const sorted = [...indices].sort((a, b) => a - b);
  if (!sorted.length) return [];
  const found = [];
  let start = sorted[0];
  let previous = sorted[0];
  for (const index of sorted.slice(1)) {
    if (index === previous + 1) { previous = index; continue; }
    found.push([start, previous]);
    start = index;
    previous = index;
  }
  found.push([start, previous]);
  return found;
}

function spanText(words, [start, end]) {
  return words.slice(start, end + 1).join(' ');
}

/**
 * A teaching prompt can contain context sentences as well as the sentence to
 * repair. Use the sentence closest to the correction for bare-fix and
 * wrong-phrase checks, so "I will visit" is still the wrong phrase when the
 * full prompt also says "We arranged it last week.".
 */
function relevantFixSentence(prompt, corrected) {
  const text = String(prompt ?? '').trim();
  if (!text) return text;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length <= 1) return text;
  const correctedWords = normWords(corrected);
  let best = sentences[0];
  let bestScore = -1;
  for (const sentence of sentences) {
    const words = normWords(sentence);
    const pairs = lcsPairs(words, correctedWords);
    if (pairs.length > bestScore) {
      bestScore = pairs.length;
      best = sentence;
    }
  }
  return best;
}

/** The words the key adds to the flawed prompt, e.g. was knowing → had known. */
export function correctionSpan(prompt, corrected) {
  const promptWords = normWords(prompt);
  const correctedWords = normWords(corrected);
  const pairs = lcsPairs(promptWords, correctedWords);
  const matched = new Set(pairs.map(([, j]) => j));
  const added = [...correctedWords.keys()].filter((index) => !matched.has(index));
  return {
    words: added.map((index) => correctedWords[index]),
    indices: added,
    text: added.map((index) => rawWords(corrected)[index]).join(' '),
  };
}

/**
 * Accept a repair on its own as well as the full sentence:
 * "i had known" for "I had known her for years …".
 *
 * The short answer must be a contiguous piece of the corrected sentence and
 * must contain the actual correction, so "for years" alone is not a fix.
 */
export function bareFixMatches(prompt, corrected, attempt) {
  prompt = relevantFixSentence(prompt, corrected);
  const correctedWords = rawWords(corrected);
  if (!correctedWords.length || !String(attempt ?? '').trim()) return false;
  if (fixEquivalent(attempt, corrected)) return true;

  const normCorrected = normWords(corrected);
  const normPrompt = normWords(prompt);
  const pairs = lcsPairs(normPrompt, normCorrected);
  const matchedCorrected = new Set(pairs.map(([, j]) => j));
  const added = [...normCorrected.keys()].filter((index) => !matchedCorrected.has(index));

  // A one-word answer may name the corrected verb itself, e.g. "moved"
  // for "I have moved ...". Keep this narrow: it must be an inflected verb
  // near the start of the canonical sentence, never a time/place word.
  const single = normWords(attempt);
  const inflectedVerbs = new Set(['moved', 'known', 'gone', 'been', 'done', 'seen', 'made', 'taken', 'written', 'spoken', 'eaten', 'bought', 'brought', 'thought', 'taught', 'built', 'left', 'found', 'given', 'shown', 'held', 'sent', 'kept', 'felt', 'heard', 'said', 'told', 'paid', 'sold', 'won', 'lost', 'got', 'did', 'went', 'came', 'ran', 'read', 'grew', 'flew', 'drove']);
  // When the repair adds a word, that word must be in the answer: "lost" does
  // not repair "I have lost" → "I had lost".
  if (single.length === 1 && (!added.length || !normPrompt.includes(single[0])) && inflectedVerbs.has(single[0]) && normCorrected.slice(1, 4).includes(single[0])) return true;

  if (added.length) {
    const first = Math.min(...added);
    const last = Math.max(...added);
    // Prefix + the correction ("I had known") or the correction + the rest
    // ("had known her for years …"). A prefix AND a suffix would leave out
    // part of the sentence, which is a partial answer, not a bare fix.
    for (let start = 0; start <= first; start += 1) {
      if (fixEquivalent(attempt, correctedWords.slice(start, last + 1).join(' '))) return true;
    }
    for (let end = last; end < correctedWords.length; end += 1) {
      if (fixEquivalent(attempt, correctedWords.slice(first, end + 1).join(' '))) return true;
    }
    return false;
  }

  // A deletion-only fix ("must to show" → "must show") has no added word.
  // Accept a short answer that crosses the join where the word was removed.
  const matchedPrompt = new Set(pairs.map(([i]) => i));
  const deleted = [...normPrompt.keys()].filter((index) => !matchedPrompt.has(index));
  if (!deleted.length) return false;
  const before = pairs.filter(([i]) => i < deleted[0]).at(-1);
  const after = pairs.find(([i]) => i > deleted[deleted.length - 1]);
  const starts = before ? Array.from({ length: before[1] + 1 }, (_, index) => index) : [0];
  const ends = after
    ? Array.from({ length: correctedWords.length - after[1] }, (_, index) => after[1] + index)
    : [correctedWords.length - 1];
  // Prefix through the join, or the join through the end, but not a middle
  // fragment that leaves out both ends of the sentence.
  for (const start of starts) {
    const end = after ? after[1] : correctedWords.length - 1;
    if (fixEquivalent(attempt, correctedWords.slice(start, end + 1).join(' '))) return true;
  }
  for (const end of ends) {
    const start = before ? before[1] : 0;
    if (fixEquivalent(attempt, correctedWords.slice(start, end + 1).join(' '))) return true;
  }
  return false;
}

const REPORTING_THAT = /\b(say|says|said|think|thinks|thought|know|knows|knew|believe|believes|believed|hope|hopes|hoped|sure|glad|sorry|afraid|(?:tell|tells|told)\s+(?:me|you|him|her|us|them))\s+that\s+(?=(?:I|you|he|she|it|we|they|there|the|my|your|his|her|our|their)\b)/i;

/**
 * "Before we left" → "before leaving" needs one shared subject: "She left
 * before I arrived" is not "She left before arriving".
 */
function sharesSubject(sentence, clauseSubject) {
  const subjects = (sentence.toLowerCase().match(/\b(?:i|he|she|we|they)\b/g) ?? []);
  const own = clauseSubject.toLowerCase();
  const firstPerson = (word) => word === 'i' || word === 'we';
  return subjects.length > 1
    && subjects.every((word) => word === own || (firstPerson(word) && firstPerson(own)));
}

/**
 * Shared sentence-level equivalence for harmless, grammatical Fix variants.
 * Every variant here is accepted with no AI, so each one must be certain.
 * Pass the card's flawed sentence: an answer that repeats it is never right.
 */
export function fixAnswerEquivalent(attempt, corrected, prompt = '') {
  const variants = new Set([String(corrected ?? '')]);
  for (const value of [...variants]) variants.add(value.replace(REPORTING_THAT, '$1 '));
  // A same-time clause can use a subject + past verb or a reduced -ing clause.
  for (const value of [...variants]) {
    const reduced = value.replace(/\b(before|after)\s+(we|I|they|he|she)\s+([a-z]+)\b/gi, (all, linker, subject, verb) => {
      if (!sharesSubject(value, subject)) return all;
      const irregular = { went: 'going', came: 'coming', knew: 'knowing', saw: 'seeing', made: 'making', took: 'taking', wrote: 'writing', ran: 'running', sat: 'sitting', got: 'getting' };
      const lower = verb.toLowerCase();
      let stem = lower;
      if (lower.endsWith('ied')) stem = `${lower.slice(0, -3)}y`;
      else if (/(?:v|s|z|g|c)ed$/.test(lower)) stem = lower.slice(0, -1);
      else if (lower.endsWith('ed')) {
        stem = lower.slice(0, -2);
        if (/(.)\1$/.test(stem)) stem = stem.slice(0, -1);
      }
      const ing = irregular[lower] ?? `${stem}ing`;
      return `${linker} ${ing}`;
    });
    variants.add(reduced);
  }
  if ([...variants].some((candidate) => answersEquivalent(attempt, candidate, { preserveCommas: true }))) return true;
  // The same plain sentence with its time phrase at the other end.
  return onlyTimePhraseMoved(attempt, corrected) && !answersEquivalent(attempt, prompt);
}

/**
 * Feedback for a mistake the word rules can prove, or null when they cannot.
 * A different word, an extra or missing word, or another word order is not
 * proof: null means "ask the AI", never "wrong".
 *
 * @returns {{ message: string, nearly: boolean } | null}
 */
export function provenMistakeFeedback(prompt, corrected, attempt, reason = '') {
  prompt = relevantFixSentence(prompt, corrected);
  const mistake = provenMistake(prompt, corrected, attempt);
  if (!mistake) return null;
  if (mistake.kind === 'form') {
    return { message: `'${mistake.phrase}' is not the right verb form. ${formsLine(mistake.entry)}.`, nearly: true };
  }
  if (mistake.phrase) {
    const promptWords = normWords(prompt);
    const correctedWords = normWords(corrected);
    const attemptWords = normWords(attempt);
    const phraseWords = normWords(mistake.phrase);
    const otherFixed = promptWords.some((word) => !correctedWords.includes(word)
      && !phraseWords.includes(word) && !attemptWords.includes(word))
      || correctionSpan(prompt, corrected).words.some((word) => !promptWords.includes(word) && attemptWords.includes(word));
    if (otherFixed) return { message: `You fixed part of it, but '${mistake.phrase}' is still wrong here.`, nearly: true };
  }
  const authored = String(reason ?? '').trim();
  if (authored) return { message: `Not yet. ${authored.replace(/[.]+$/, '')}.`, nearly: false };
  return { message: mistake.phrase ? `Not yet. '${mistake.phrase}' is still wrong here.` : 'Not yet. The mistake is still there.', nearly: false };
}

function capitalise(word) {
  const text = String(word ?? '');
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "I was known by everyone" is not "I had known"; other passives may be good answers. */
function passiveChangesMeaning(target, words, index, corrected) {
  if (target.base !== 'know') return false;
  if (index === 0) return true;
  const right = String(corrected).toLowerCase().replace(/[’‘]/g, "'").split(/\s+/);
  const subject = words[index - 1];
  return ONE_WORD_SUBJECTS.has(subject) && right.some((word, at) => word === `${subject}'d` || word === `${subject}'ve`
    || (word === subject && ['had', 'have', 'has'].includes(right[at + 1])));
}

function auxiliaryAt(words, index) {
  const word = words[index];
  if (['had', 'have', 'has'].includes(word)) return word;
  if (word === 'hadn’t' || word === "hadn't") return 'had';
  if (word === 'haven’t' || word === "haven't" || word === 'hasn’t' || word === "hasn't") return 'have';
  if (/'ve$/.test(word)) return 'have';
  if (/'d$/.test(word)) return 'had';
  return null;
}

function formsLine(entry) {
  return `${entry.base} → ${entry.past} → ${entry.participle}`;
}

function likeLine(entry) {
  const like = likeExample(entry);
  return like ? ` Like: ${like}.` : '';
}

/** These base forms are also nouns or adjectives: "I have leave in May", "we had mean teachers". */
const ALSO_NOUNS = new Set(['sleep', 'drink', 'ring', 'show', 'ride', 'rise', 'break', 'fall', 'fly', 'draw', 'shake', 'blow', 'win', 'stand', 'fight', 'catch', 'find', 'hold', 'leave', 'mean', 'say', 'spend', 'build', 'feel', 'think', 'swim', 'wear', 'wake', 'steal', 'drive', 'buy', 'meet']);
const OBJECT_STARTS = new Set(['the', 'a', 'an', 'my', 'your', 'his', 'her', 'our', 'their', 'me', 'him', 'us', 'them', 'it', 'up']);
const CLAUSE_LINKS = new Set(['when', 'before', 'after', 'because', 'if', 'and', 'but', 'so', 'while', 'until', 'although']);
const ONE_WORD_SUBJECTS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they']);
const SUBJECT_DETERMINERS = new Set(['the', 'a', 'an', 'my', 'your', 'his', 'her', 'our', 'their', 'this', 'that']);

/**
 * "The money I had went on rent" is right, so a wrong form after "had" is only
 * certain when the words before "had" are one short subject.
 */
function hasOneShortSubject(words, breaks, auxiliaryIndex) {
  // "I'd", "we've": the subject and the auxiliary are one word.
  const end = /'(?:d|ve)$/.test(words[auxiliaryIndex]) ? auxiliaryIndex + 1 : auxiliaryIndex;
  let start = end;
  while (start > 0 && !breaks.has(start) && !CLAUSE_LINKS.has(words[start - 1])) start -= 1;
  const subject = words.slice(start, end);
  if (subject.length <= 1) return true;
  return subject.length === 2 && SUBJECT_DETERMINERS.has(subject[0])
    && !ONE_WORD_SUBJECTS.has(subject[1].replace(/'.*$/, ''));
}

/**
 * Catch had/have + base or past simple (and regularised irregulars) before the
 * answer can be accepted or sent to a model. The message names the exact
 * participle and the three forms, using the shared verb list.
 *
 * Pass `corrected` when the result decides the mark. Then a passive counts as
 * a mistake only when it must change the meaning ("I was known" for "I had
 * known"); "My bike had been stolen" can be a good answer.
 *
 * @param {{ verb: string, tense?: string, attempt: string, corrected?: string | null }} options
 * @returns {string | null}
 */
export function participleErrorFeedback({ verb, tense = 'past', attempt, corrected = null }) {
  const words = [];
  const breaks = new Set();
  for (const raw of String(attempt ?? '').toLowerCase().replace(/[’‘]/g, "'").split(/\s+/)) {
    const word = raw.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, '');
    if (word) words.push(word);
    if (/[,.;:!?]$/.test(raw)) breaks.add(words.length);
  }
  if (!words.length) return null;
  const irregular = participleFor(verb);
  // A regular verb has no row in the shared irregular list, but the same rule
  // still applies: after had/have use the -ed participle, not the base form.
  // Build its three forms rather than letting the mistake fall through to a
  // generic wrong-answer message.
  const target = irregular ?? (String(verb ?? '').trim()
    ? {
        base: String(verb).trim().toLowerCase(),
        past: regularPastForm(verb),
        participle: regularPastForm(verb),
        group: 'regular',
      }
    : null);

  // "was known" is a passive, not the past perfect.
  if (target) {
    const participles = target.participle.split(' / ');
    for (let index = 0; index < words.length - 1; index += 1) {
      if (!['was', 'were', 'is', 'are', 'been'].includes(words[index])) continue;
      if (!participles.includes(words[index + 1])) continue;
      if (corrected !== null && !passiveChangesMeaning(target, words, index, corrected)) continue;
      if (target.base === 'know' && tense === 'past') {
        return 'This means other people knew her (passive). Use had known.';
      }
      return `This is a passive form. Use ${tense === 'present' ? 'have/has' : 'had'} ${participles[0]}.`;
    }
  }

  const checkEntry = (entry, auxiliary, index, next) => {
    const following = words[next];
    if (!entry || !following) return null;
    const pastForms = entry.past.split(' / ');
    const participleForms = entry.participle.split(' / ');
    if (acceptedParticipleForms(entry).includes(following) || participleForms.includes(following)) return null;
    const forms = formsLine(entry);
    const like = likeLine(entry);
    const isPast = following !== entry.base && pastForms.includes(following);
    if ((isPast || following === entry.base) && !hasOneShortSubject(words, breaks, index)) return null;
    if (following === entry.base) {
      // "I'd go" is "I would go".
      if (/'d$/.test(words[index])) return null;
      if (ALSO_NOUNS.has(following) && !OBJECT_STARTS.has(words[next + 1])
        && !(entry === target && next === words.length - 1)) return null;
    }
    if (pastForms.includes(following) && !pastForms.every((form) => participleForms.includes(form))) {
      return `Nearly. After ${auxiliary}, use the past participle: ${participleForms[0]}. ${capitalise(following)} is the past simple. ${forms}.${like}`;
    }
    if (following === entry.base) {
      return `Nearly. After ${auxiliary}, use the past participle: ${participleForms[0]}. ${forms}.${like}`;
    }
    if (following === `${entry.base}ed`) {
      return `Nearly. ${capitalise(entry.base)} is irregular: ${forms}.${like}`;
    }
    return null;
  };

  for (let index = 0; index < words.length - 1; index += 1) {
    const auxiliary = auxiliaryAt(words, index);
    if (!auxiliary) continue;
    let next = index + 1;
    while (next < words.length && ADVERBS.has(words[next])) next += 1;
    // "Remember: have, not be": a comma ends the verb group.
    if (next >= words.length || [...breaks].some((at) => at > index && at <= next)) continue;
    const own = checkEntry(target, auxiliary, index, next);
    if (own) return own;
    // Find the verb whose base or past simple the learner used after the
    // auxiliary. This is the shared-list general rule for any perfect card.
    for (const entry of PAST_PARTICIPLES) {
      if (entry === target) continue;
      const found = checkEntry(entry, auxiliary, index, next);
      if (found) return found;
    }
    // The target may be a regular verb, which is not in the irregular list.
    // Its own base and -ed forms still need the "Nearly" correction.
    if (!irregular) {
      const found = checkEntry(target, auxiliary, index, next);
      if (found) return found;
    }
  }
  return null;
}

/** First-try hint for a perfect-tense item, from the shared verb groups. */
export function participleGroupHint(verb) {
  const entry = participleFor(verb);
  if (!entry) return null;
  const label = participleGroupExample(entry.group, entry.base);
  if (!label) return null;
  return `Hint: this verb changes like ${label}.${entry.group === 'ABC' ? ' The participle often ends in -n.' : ''}`;
}

/**
 * The original wrong phrase on its own ("was knowing") is not a repair.
 * An authored B1 reason can be supplied so a wrong phrase and a correct answer
 * explain the same rule in the same words.
 */
export function wrongPhraseFeedback(prompt, corrected, attempt, verb, reason = '') {
  prompt = relevantFixSentence(prompt, corrected);
  const promptWords = rawWords(prompt);
  const normPrompt = normWords(prompt);
  const normCorrected = normWords(corrected);
  const pairs = lcsPairs(normPrompt, normCorrected);
  const matchedPrompt = new Set(pairs.map(([i]) => i));
  const removedRuns = runs([...normPrompt.keys()].filter((index) => !matchedPrompt.has(index)));
  if (removedRuns.length !== 1) return null;
  const removed = spanText(promptWords, removedRuns[0]);
  const isOriginal = fixEquivalent(attempt, prompt);
  if (!isOriginal && !fixEquivalent(attempt, removed)) return null;
  const correction = correctionSpan(prompt, corrected).text || corrected;
  const authored = String(reason ?? '').trim();
  if (authored) return `Not yet. ${authored.replace(/[.]+$/, '')}.`;
  const entry = participleFor(verb);
  if (entry && STATIVE.has(entry.base)) {
    return `Not yet. ${capitalise(entry.base)} is a state verb, so we don't say '${removed}'. Use ${correction}.`;
  }
  return `Not yet. '${removed}' is the mistake. Use ${correction}.`;
}

/**
 * Infer a form box from a corrected sentence. Used for Review cards that came
 * from Labs/AI and therefore have no authored formBox field.
 */
export function inferPerfectFormBox(sentence) {
  const words = String(sentence ?? '').toLowerCase().replace(/[’‘]/g, "'").split(/\s+/)
    .map((word) => word.replace(/^[^\p{L}']+|[^\p{L}']+$/gu, ''))
    .filter(Boolean);
  for (let index = 0; index < words.length - 1; index += 1) {
    const auxiliary = auxiliaryAt(words, index);
    if (!auxiliary) continue;
    let next = index + 1;
    while (next < words.length && ADVERBS.has(words[next])) next += 1;
    if (next >= words.length) continue;
    const tense = auxiliary === 'had' ? 'past' : 'present';
    if (words[next] === 'been' && next + 1 < words.length && /ing$/.test(words[next + 1])) {
      const ing = words[next + 1];
      const base = baseFromIng(ing);
      if (base) return perfectFormBox({ verb: base, tense, continuous: true, ing });
      continue;
    }
    const entry = verbForParticiple(words[next]);
    if (entry) return perfectFormBox({ verb: entry.base, tense });
    const regularBase = regularBaseFromParticiple(words[next]);
    if (regularBase) {
      return perfectFormBox({
        verb: regularBase,
        tense,
        regularPast: words[next],
        regularParticiple: words[next],
      });
    }
  }
  return null;
}

function baseFromIng(ing) {
  const irregular = {
    being: 'be', seeing: 'see', doing: 'do', going: 'go', having: 'have',
    making: 'make', taking: 'take', coming: 'come', writing: 'write',
    driving: 'drive', riding: 'ride', giving: 'give', leaving: 'leave',
    living: 'live', loving: 'love', moving: 'move', using: 'use',
    studying: 'study', learning: 'learn', running: 'run', swimming: 'swim',
    sitting: 'sit', stopping: 'stop', planning: 'plan', beginning: 'begin',
    forgetting: 'forget', winning: 'win', shopping: 'shop',
  };
  if (irregular[ing]) return irregular[ing];
  for (const suffix of ['ing']) {
    if (!ing.endsWith(suffix)) continue;
    const stem = ing.slice(0, -suffix.length);
    if (participleFor(stem)) return stem;
    if (participleFor(`${stem}e`)) return `${stem}e`;
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) {
      const single = stem.slice(0, -1);
      if (participleFor(single)) return single;
    }
    if (COMMON_REGULAR_BASES.has(stem)) return stem;
    if (COMMON_REGULAR_BASES.has(`${stem}e`)) return `${stem}e`;
    if (stem.length > 2 && stem.at(-1) === stem.at(-2)) {
      const single = stem.slice(0, -1);
      if (COMMON_REGULAR_BASES.has(single)) return single;
    }
    // Unknown regular -ing form: keep the plain stem rather than inventing
    // an irregular verb. The form box only needs a consistent regular form.
    if (stem.length >= 3) return stem;
  }
  return null;
}

const COMMON_REGULAR_BASES = new Set([
  'accept', 'ache', 'adapt', 'add', 'agree', 'allow', 'answer', 'arrive', 'ask',
  'bake', 'believe', 'borrow', 'call', 'carry', 'change', 'chat', 'clean',
  'climb', 'close', 'collect', 'colour', 'cook', 'count', 'cover', 'cross',
  'dance', 'decide', 'deliver', 'describe', 'die', 'discover', 'discuss',
  'drop', 'end', 'enjoy', 'enter', 'escape', 'excuse', 'expect', 'explain',
  'fail', 'fancy', 'fear', 'fetch', 'fill', 'film', 'finish', 'fit', 'fix',
  'follow', 'forgive', 'form', 'gather', 'gaze', 'glue', 'grab', 'graduate',
  'happen', 'hate', 'heal', 'hear', 'help', 'hope', 'hug', 'hurry', 'imagine',
  'improve', 'include', 'increase', 'introduce', 'invent', 'invite', 'jog',
  'join', 'joke', 'judge', 'jump', 'kick', 'kiss', 'knit', 'knock', 'laugh',
  'learn', 'lie', 'like', 'listen', 'live', 'look', 'love', 'manage', 'marry',
  'measure', 'miss', 'mix', 'move', 'name', 'need', 'notice', 'obey', 'offer',
  'open', 'order', 'paint', 'pass', 'pause', 'phone', 'pick', 'plan', 'play',
  'post', 'practise', 'prefer', 'prepare', 'promise', 'pull', 'question',
  'rain', 'reach', 'realise', 'receive', 'recommend', 'record', 'reduce',
  'refuse', 'remember', 'repeat', 'reply', 'rest', 'retire', 'return', 'rhyme',
  'rub', 'sail', 'save', 'share', 'shop', 'shout', 'show', 'sigh', 'sign',
  'skate', 'smile', 'snow', 'solve', 'sound', 'spell', 'start', 'stay', 'stop',
  'store', 'study', 'subtract', 'succeed', 'suppose', 'surprise', 'survive',
  'talk', 'travel', 'trim', 'try', 'turn', 'use', 'visit', 'wait', 'walk',
  'want', 'wash', 'watch', 'wish', 'wonder', 'work', 'worry',
]);

function regularBaseFromParticiple(word) {
  if (!/ed$/.test(word)) return null;
  if (word.endsWith('ied')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('eed')) return word.slice(0, -1);
  const stem = word.slice(0, -2);
  if (stem.length > 2 && stem.at(-1) === stem.at(-2)) {
    const single = stem.slice(0, -1);
    if (COMMON_REGULAR_BASES.has(single)) return single;
  }
  if (COMMON_REGULAR_BASES.has(stem)) return stem;
  if (COMMON_REGULAR_BASES.has(`${stem}e`)) return `${stem}e`;
  // A regular verb outside the common B1–B2 list still needs a form box.
  // Prefer the plain stem; the -e spelling is only guessed when the stem is
  // not a plausible word ending on its own.
  if (stem.length >= 3 && !/(?:[^aeiou]le|sh|ch|ss|zz|x|o)$/.test(stem)) return stem;
  if (stem.length >= 3) return `${stem}e`;
  return null;
}

/** A model's wording must never contradict the deterministic mark. */
export function safeReviewReason(reason, { fixed, partial }) {
  const text = String(reason ?? '').trim();
  if (partial) return partial;
  if (fixed && /still contains errors/i.test(text)) return 'This fixes the mistake.';
  if (/still contains errors/i.test(text)) return 'Compare your answer with the correct sentence below.';
  return text;
}

const CAPITAL_OR_PUNCTUATION = /\b(capital(?:s|i[sz]ed?)?|upper\s*case|lower\s*case|full[ -]?stop|period|punctuation|question mark|exclamation mark|comma|apostrophe)\b/i;
const MISSING_WORDS = /\b(missing|missed|forgot(?:ten)?|left out|omitted?|omits?|without)\b/i;
const GRAMMAR_WORDS = /\b(tense|verb|grammar|word order|subject|auxiliary|continuous|past|present|future|perfect|participle|preposition|article|singular|plural|meaning|form|pronoun|adjective|adverb|clause|agreement|modal|ending|suffix|contraction|arrangement|decision|plan|will|would|could|must|should|going to)\b/i;

function requiredCorrectionWords(prompt, corrected) {
  return correctionSpan(prompt, corrected).words.map((word) => normalizeDiffWord(word)).filter(Boolean);
}

function phraseIsPartOfTheRepair(phrase, requiredWords) {
  const words = normWords(phrase);
  if (!words.length) return false;
  return words.some((word) => requiredWords.includes(word));
}

/**
 * A model sometimes fails an answer only because of a capital letter, a final
 * full stop, or context words the learner did not need to type again. Those
 * are not mistakes in a Fix-this-sentence card. Return true only when the
 * whole reason is about such surface details; a real grammar comment is kept.
 */
export function aiReasonIsOnlySuperficial(reason, { prompt, corrected }) {
  const text = String(reason ?? '').trim();
  if (!text) return true;
  const requiredWords = requiredCorrectionWords(prompt, corrected);
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  return sentences.every((sentence) => {
    if (CAPITAL_OR_PUNCTUATION.test(sentence)) return true;
    if (!MISSING_WORDS.test(sentence)) return false;
    if (GRAMMAR_WORDS.test(sentence)) return false;
    const quoted = [...sentence.matchAll(/[\"'\u201c\u2018]([^\"'\u201d\u2019]+)[\"'\u201d\u2019]/g)].map((match) => match[1]);
    if (quoted.length) return quoted.every((phrase) => !phraseIsPartOfTheRepair(phrase, requiredWords));
    const after = /(?:missing|missed|forgot(?:ten)?|left out|omitted?|omits?|without)\s+(?:the\s+)?(?:words?\s+)?([^.!?,;]+)/i.exec(sentence);
    if (!after) return false;
    return !phraseIsPartOfTheRepair(after[1], requiredWords);
  });
}

/**
 * Remove sentences that talk only about capitals, punctuation, or context the
 * learner did not have to retype. If nothing is left, use the card's authored
 * reason. This keeps AI wording from contradicting the deterministic mark.
 */
export function safeAiReviewReason(reason, { prompt, corrected, fallback }) {
  const text = String(reason ?? '').trim();
  const authored = String(fallback ?? '').trim();
  if (!text) return authored;
  const requiredWords = requiredCorrectionWords(prompt, corrected);
  const kept = text.split(/(?<=[.!?])\s+/).filter(Boolean).filter((sentence) => {
    if (CAPITAL_OR_PUNCTUATION.test(sentence)) return false;
    if (!MISSING_WORDS.test(sentence)) return true;
    if (GRAMMAR_WORDS.test(sentence)) return true;
    const quoted = [...sentence.matchAll(/[\"'\u201c\u2018]([^\"'\u201d\u2019]+)[\"'\u201d\u2019]/g)].map((match) => match[1]);
    if (quoted.length) return quoted.some((phrase) => phraseIsPartOfTheRepair(phrase, requiredWords));
    const after = /(?:missing|missed|forgot(?:ten)?|left out|omitted?|omits?|without)\s+(?:the\s+)?(?:words?\s+)?([^.!?,;]+)/i.exec(sentence);
    if (!after) return true;
    return phraseIsPartOfTheRepair(after[1], requiredWords);
  });
  return kept.join(' ').trim() || authored;
}
