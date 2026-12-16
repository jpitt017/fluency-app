/**
 * Subject guard (hotfix 41c · 1).
 *
 * A correction may change a verb, a preposition or a word form, but it may
 * not silently drop the subject of the clause it repairs. The Week 1 Part 1
 * retest showed a model proposal "I lived there since three years" →
 * "have lived there for three years": every validator accepted it, so
 * Better read "… city centre. have lived there for three years." and the
 * practice card said "Have lived there for three years."
 *
 * This module is shared by every route into Better — model proposals, the
 * edits extracted from them, and the deterministic atomic repairs — so the
 * rule holds for all weeks:
 *
 *   - `droppedSubject(before, after)` names the subject a replacement removes
 *     (a subject pronoun such as I/she/we, a quantifier subject such as
 *     nobody/everyone, or a determiner + noun such as "my sister"), or null.
 *     Removing a repeated word ("I I lived") or a resumptive pronoun after a
 *     noun subject that stays ("My brother he works" → "My brother works") is
 *     a real correction and is not reported.
 *   - `withSubjectKept(item)` rebuilds a model proposal whose replacement
 *     starts at the verb by putting the learner's subject back in front of
 *     it, so the edit can still be validated as a whole-clause repair.
 *
 * Pure functions only; plain `.mjs` so unit tests import it with no build.
 */

const CONTRACTIONS = {
  "i'm": ['i', 'am'], "i've": ['i', 'have'], "i'll": ['i', 'will'], "i'd": ['i', 'would'],
  "you're": ['you', 'are'], "you've": ['you', 'have'], "you'll": ['you', 'will'], "you'd": ['you', 'would'],
  "we're": ['we', 'are'], "we've": ['we', 'have'], "we'll": ['we', 'will'], "we'd": ['we', 'would'],
  "they're": ['they', 'are'], "they've": ['they', 'have'], "they'll": ['they', 'will'], "they'd": ['they', 'would'],
  "he's": ['he', 'is'], "he'll": ['he', 'will'], "he'd": ['he', 'would'],
  "she's": ['she', 'is'], "she'll": ['she', 'will'], "she'd": ['she', 'would'],
  "it's": ['it', 'is'], "it'll": ['it', 'will'],
};

/** Always subjects when present: the nominative pronouns. */
const NOMINATIVE = new Set(['i', 'he', 'she', 'we', 'they']);
/** Subjects only before a verb: "you are", "it is" — not "tell you", "like it". */
const AMBIGUOUS = new Set(['you', 'it']);
/** Pronoun-like subjects that are not personal pronouns. */
const QUANTIFIER = new Set(['nobody', 'everybody', 'everyone', 'somebody', 'someone', 'anyone', 'anybody', 'people']);
const DETERMINER = new Set(['the', 'my', 'your', 'his', 'her', 'our', 'their', 'this', 'that', 'these', 'those']);
const AUXILIARY = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'do', 'does', 'did',
  'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'shall',
]);
const ADVERB = new Set(['usually', 'always', 'often', 'never', 'sometimes', 'really', 'also', 'still', 'just', 'already', 'normally', 'generally', 'only', 'even']);

function tokens(text) {
  return [...String(text ?? '').matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)].flatMap((m) => {
    const word = m[0].toLowerCase().replace(/’/g, "'");
    if (CONTRACTIONS[word]) return CONTRACTIONS[word];
    // can't / doesn't / isn't → can not / does not / is not
    if (word === "can't") return ['can', 'not'];
    if (word === "won't") return ['will', 'not'];
    if (/n't$/.test(word)) return [word.slice(0, -3), 'not'];
    return [word];
  });
}

function looksVerbal(word) {
  if (!word) return false;
  return AUXILIARY.has(word) || ADVERB.has(word) || /(?:s|ed|ing|en|wn)$/.test(word)
    || /^(?:live|work|know|go|went|like|love|want|need|think|feel|study|stay|wait|eat|ate|have|get|got|make|made|take|took|come|came|play|watch|meet|met|see|saw|say|said|enjoy|prefer|agree|built|bought|became|become|left|kept|felt|thought|knew)$/.test(word);
}

const CLAUSE_OPENER = /^(?:and|but|so|or|because|when|if|unless|while|although|then|now|that)$/;

/** The subjects in a span, in order. */
function subjectsIn(list) {
  const found = [];
  for (let index = 0; index < list.length; index += 1) {
    const word = list[index];
    const next = list[index + 1];
    const prior = list[index - 1];
    // A repeated word ("I I lived") is one subject, said twice.
    if (index > 0 && prior === word) continue;
    const clauseStart = index === 0 || CLAUSE_OPENER.test(prior);
    if (NOMINATIVE.has(word)) found.push({ word, index });
    else if ((AMBIGUOUS.has(word) || QUANTIFIER.has(word)) && (looksVerbal(next) || (clauseStart && next))) found.push({ word, index });
    else if (DETERMINER.has(word) && next && !DETERMINER.has(next) && !AUXILIARY.has(next) && !ADVERB.has(next)
      && looksVerbal(list[index + 2]) && clauseStart) {
      found.push({ word: next, index: index + 1, noun: true });
    }
  }
  return found;
}

/**
 * The subject word a replacement drops, or null.
 * @param {string} before the learner's words
 * @param {string} after the proposed replacement
 */
export function droppedSubject(before, after) {
  const left = tokens(before);
  const right = tokens(after);
  if (!left.length || !right.length) return null;
  const leftSubjects = subjectsIn(left);
  if (!leftSubjects.length) return null;
  // Another subject in the replacement (I → it, neighbour → neighbourhood)
  // still gives the clause a subject; only a net loss is a dropped subject.
  if (subjectsIn(right).length >= leftSubjects.length) return null;
  const countIn = (list, word) => list.filter((item) => item === word).length;
  for (const subject of leftSubjects) {
    const said = leftSubjects.filter((item) => item.word === subject.word).length;
    if (countIn(right, subject.word) >= said) continue;
    // A resumptive pronoun after a noun subject that stays is a real error:
    // "My brother he works" → "My brother works".
    const prior = left[subject.index - 1];
    if (!subject.noun && prior && !DETERMINER.has(prior) && !AUXILIARY.has(prior) && !ADVERB.has(prior)
      && !CLAUSE_OPENER.test(prior) && !NOMINATIVE.has(prior) && right.includes(prior)) continue;
    return subject.word;
  }
  return null;
}

function leadingSubjectPhrase(before) {
  const text = String(before ?? '');
  const pronoun = /^\s*((?:I|you|he|she|it|we|they|nobody|everybody|everyone|somebody|someone|people)\b)\s+/i.exec(text);
  if (pronoun) return pronoun[1];
  const noun = /^\s*((?:the|my|your|his|her|our|their|this|that|these|those)\s+[\p{L}]+)\s+/iu.exec(text);
  return noun ? noun[1] : '';
}

/**
 * A proposal whose replacement starts at the verb gets the learner's subject
 * back in front of it. Anything else is returned unchanged; the validators
 * then reject a replacement that still drops its subject.
 * @template {{ original?: unknown, corrected_sentence?: unknown }} T
 * @param {T} item
 * @returns {T}
 */
export function withSubjectKept(item) {
  const before = String(item?.original ?? '');
  const after = String(item?.corrected_sentence ?? '');
  if (!before || !after || !droppedSubject(before, after)) return item;
  const subject = leadingSubjectPhrase(before);
  if (!subject) return item;
  const first = tokens(after)[0];
  // Only a replacement that starts at the verb phrase can take the subject
  // back; a replacement that starts with another noun is left to the guard.
  if (!first || !(AUXILIARY.has(first) || ADVERB.has(first) || /(?:s|ed)$/.test(first))) return item;
  const leadingSpace = /^\s*/.exec(after)?.[0] ?? '';
  const rest = after.slice(leadingSpace.length);
  const restLower = /^I\b/.test(rest) ? rest : rest.charAt(0).toLowerCase() + rest.slice(1);
  const rebuilt = `${leadingSpace}${subject} ${restLower}`;
  if (droppedSubject(before, rebuilt)) return item;
  return { ...item, corrected_sentence: rebuilt };
}

/**
 * A proposal that starts at the verb ("lived there since three years" →
 * "have lived there for three years") is widened to include the subject the
 * learner said right before it, so the clause-level repair rules see the
 * whole clause ("I lived there since three years" → "I have lived there for
 * three years"). Only a single, unambiguous occurrence is widened.
 * @template {{ original?: unknown, corrected_sentence?: unknown }} T
 * @param {T} item
 * @param {string} transcript
 * @returns {T}
 */
export function withSubjectInSpan(item, transcript) {
  const before = String(item?.original ?? '');
  const after = String(item?.corrected_sentence ?? '');
  const source = String(transcript ?? '');
  if (!before.trim() || !after.trim()) return item;
  if (!/^\s*(?:have|has|had)\b/i.test(after) || /^\s*(?:have|has|had)\b/i.test(before)) return item;
  if (leadingSubjectPhrase(before)) return item;
  const lower = source.toLowerCase();
  const at = lower.indexOf(before.toLowerCase());
  if (at < 0 || lower.indexOf(before.toLowerCase(), at + 1) >= 0) return item;
  const prior = /(?:^|[\s,.!?;])((?:I|you|he|she|we|they))\s+$/i.exec(source.slice(Math.max(0, at - 12), at));
  if (!prior) return item;
  const subject = prior[1];
  const original = `${subject} ${before.trimStart()}`;
  if (lower.indexOf(original.toLowerCase()) < 0) return item;
  return { ...item, original, corrected_sentence: `${subject} ${after.trimStart()}` };
}
