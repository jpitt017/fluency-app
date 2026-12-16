/**
 * Conservative recognisers for common same-meaning grammar repairs. The model
 * must still give a matching rule; these patterns only avoid mislabelling a
 * correctly explained form change as `unexplained_change`.
 */
import {
  acceptedParticipleForms,
  ingForm,
  participleFor,
  regularPastForm,
  verbForParticiple,
  verbForPast,
} from '../curriculum/past-participles.mjs';

const words = (text) => String(text ?? '').toLowerCase().replace(/[’‘]/g, "'")
  .match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
const normalized = (text) => words(text).join(' ');
const punctuationSignature = (text) => (String(text ?? '').match(/[.,!?;:]/g) ?? []).join('');
const samePunctuation = (before, after) => punctuationSignature(before) === punctuationSignature(after);

function hunks(before, after) {
  const a = words(before), b = words(after);
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const changes = [];
  let i = 0, j = 0, current = null;
  const flush = () => { if (current) changes.push(current); current = null; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; continue; }
    current ??= { removed: [], added: [] };
    if (j < b.length && (i === a.length || dp[i][j + 1] > dp[i + 1][j])) current.added.push(b[j++]);
    else if (i < a.length) current.removed.push(a[i++]);
  }
  flush();
  return changes;
}

function sentencePairs(before, after, context) {
  const source = String(context ?? before);
  const needle = String(before ?? '').trim();
  if (!needle) return [{ source: String(before ?? ''), target: String(after ?? '') }];
  const at = source.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0 || source.toLowerCase().indexOf(needle.toLowerCase(), at + needle.length) >= 0) {
    return [{ source: String(before ?? ''), target: String(after ?? '') }];
  }
  let start = 0, end = source.length;
  for (const match of source.matchAll(/[.!?\n]/g)) {
    if (match.index < at) start = match.index + 1;
    else { end = match.index; break; }
  }
  const sentence = source.slice(start, end);
  const localAt = at - start;
  const target = sentence.slice(0, localAt) + String(after ?? '') + sentence.slice(localAt + needle.length);
  const pairs = [{ source: sentence, target }];
  // Some providers put a whole corrected sentence in corrected_sentence even
  // when original is only a fragment. Keep it as a candidate only if it is
  // longer; exact diff classification below remains fail-closed.
  if (words(after).length > words(before).length + 3) pairs.push({ source: sentence, target: String(after) });
  return pairs;
}

function thirdPersonVerb(base) {
  if (base === 'be') return 'is';
  if (base === 'have') return 'has';
  if (base === 'do') return 'does';
  if (/[^aeiou]y$/.test(base)) return `${base.slice(0, -1)}ies`;
  if (/(?:s|x|z|ch|sh|o)$/.test(base)) return `${base}es`;
  return `${base}s`;
}
function possibleBases(word) {
  const value = String(word ?? '').toLowerCase().replace(/[’‘]/g, "'");
  if (!value) return new Set();
  const bases = new Set([value]);
  if (/^(?:am|is|are|was|were|be|been|being)$/.test(value)) bases.add('be');
  if (/^(?:has|had)$/.test(value)) bases.add('have');
  if (/^(?:does|did)$/.test(value)) bases.add('do');
  const irregular = verbForPast(value) ?? verbForParticiple(value);
  if (irregular) bases.add(irregular.base);
  const candidates = new Set();
  if (value.endsWith('ing')) {
    const stem = value.slice(0, -3);
    candidates.add(stem); candidates.add(`${stem}e`);
    if (/(.)\1$/.test(stem)) candidates.add(stem.slice(0, -1));
    if (value.endsWith('ying')) {
      candidates.add(`${value.slice(0, -4)}y`);
      candidates.add(`${value.slice(0, -4)}ie`);
    }
  }
  if (value.endsWith('ied')) candidates.add(`${value.slice(0, -3)}y`);
  if (value.endsWith('ed')) {
    const stem = value.slice(0, -2);
    candidates.add(stem); candidates.add(`${stem}e`);
    if (/(.)\1$/.test(stem)) candidates.add(stem.slice(0, -1));
  }
  if (value.endsWith('ies')) candidates.add(`${value.slice(0, -3)}y`);
  if (value.endsWith('es')) candidates.add(value.slice(0, -2));
  if (value.endsWith('s')) candidates.add(value.slice(0, -1));
  for (const candidate of candidates) {
    if (!candidate || candidate === value) continue;
    if (ingForm(candidate) === value || regularPastForm(candidate) === value || thirdPersonVerb(candidate) === value) bases.add(candidate);
  }
  return bases;
}
function sharedBase(from, to) {
  const target = possibleBases(to);
  return [...possibleBases(from)].find((base) => target.has(base) && (base === from || base === to)) ?? null;
}
function participleOf(base, form) {
  const entry = participleFor(base);
  return entry ? acceptedParticipleForms(entry).includes(form) : regularPastForm(base) === form;
}
function subjectTypeBefore(text, verb) {
  const tokens = words(text);
  const at = tokens.indexOf(verb);
  if (at < 1 || tokens.lastIndexOf(verb) !== at) return null;
  const ignored = new Set(['always', 'usually', 'often', 'sometimes', 'never', 'still', 'already', 'just', 'not']);
  let index = at - 1;
  while (index >= 0 && ignored.has(tokens[index])) index--;
  let subject = tokens[index];
  if (['who', 'that', 'which'].includes(subject)) subject = tokens[index - 1];
  if (subject === 'i') return 'first';
  if (['you', 'we', 'they'].includes(subject)) return 'plural';
  if (['he', 'she', 'it', 'this', 'that'].includes(subject)) return 'third';
  if (['people', 'children', 'men', 'women', 'teeth', 'feet', 'mice', 'geese'].includes(subject)) return 'plural';
  if (['news', 'series', 'species', 'mathematics', 'physics', 'politics'].includes(subject)) return 'third';
  if (!subject) return null;
  return subject.endsWith('s') ? 'plural' : 'third';
}
function expectedAgreement(base, type, sourceForm) {
  if (base === 'be') {
    if (sourceForm === 'was' || sourceForm === 'were') return type === 'plural' ? 'were' : 'was';
    if (type === 'first') return 'am';
    return type === 'third' ? 'is' : 'are';
  }
  if (base === 'have') return type === 'third' ? 'has' : 'have';
  if (base === 'do') return type === 'third' ? 'does' : 'do';
  return type === 'third' ? thirdPersonVerb(base) : base;
}
function isAgreementRepair(source, from, to) {
  const base = sharedBase(from, to);
  if (!base) return false;
  const type = subjectTypeBefore(source, from);
  return Boolean(type) && expectedAgreement(base, type, from) === to && expectedAgreement(base, type, from) !== from;
}

const WEEKDAY = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
function weekdayAfterNextWeek(text) {
  return String(text ?? '').toLowerCase().match(new RegExp(`\\bnext week,?\\s+(?:on\\s+)?(${WEEKDAY})\\b`))?.[1] ?? null;
}
function weekdayAfterPreposition(text) {
  return String(text ?? '').toLowerCase().match(new RegExp(`\\b(?:in|at|on)\\s+(${WEEKDAY})\\b`))?.[1] ?? null;
}

const signals = {
  timeClause: /\b(?:time clauses?|present simple after|after (?:when|before|after|as soon as|once|until|if)|first conditional)\b/i,
  modal: /\b(?:modal|base (?:form|verb)|after (?:can|could|will|would|should|must|may|might|shall))\b/i,
  timePreposition: /\b(?:preposition|time expression|next week|day of the week|time of day)\b/i,
  passive: /\b(?:passive|past participle)\b/i,
  agreement: /\b(?:subject.?verb|agreement|plural subject|singular subject|plural verb|singular verb)\b/i,
  continuous: /\b(?:present continuous|continuous form|action happening now|at the moment|right now)\b/i,
  habit: /\b(?:habit|regular routine|regular action|present simple)\b/i,
  verbPattern: /\b(?:verb pattern|gerund|infinitive|base verb|base form after|followed by a gerund|followed by an infinitive)\b/i,
};

function hunkIsExplained(hunk, source, target, reason) {
  const removed = hunk.removed;
  const added = hunk.added;
  const from = removed.length === 1 ? removed[0] : '';
  const to = added.length === 1 ? added[0] : '';
  const sourceText = normalized(source), targetText = normalized(target);

  if (signals.timeClause.test(reason) && removed.length === 1 && removed[0] === 'will' && !added.length) {
    const clauses = [...sourceText.matchAll(/\b(when|after|before|as soon as|once|until|if|unless)\s+(i|we|you|they|he|she|it)\s+will\s+([a-z]+)\b/g)];
    if (clauses.some((match) => targetText.includes(`${match[1]} ${match[2]} ${match[3]}`))) return true;
  }

  if (signals.modal.test(reason)) {
    const pattern = /\b(can|could|will|would|should|must|may|might|shall)\s+(not\s+)?(to\s+)?([a-z]+)\b/g;
    for (const match of sourceText.matchAll(pattern)) {
      const [, modal, negative = '', infinitive = '', sourceVerb] = match;
      if (infinitive && removed.length === 1 && removed[0] === 'to' && !added.length
          && targetText.includes(`${modal} ${negative}${sourceVerb}`)) return true;
      if (from && to && removed.length === 1 && removed[0] === sourceVerb
          && added.length === 1 && added[0] === to
          && possibleBases(sourceVerb).has(to)
          && targetText.includes(`${modal} ${negative}${to}`)) return true;
    }
  }

  if (signals.timePreposition.test(reason)) {
    const sourceDay = weekdayAfterNextWeek(sourceText), targetDay = weekdayAfterNextWeek(targetText);
    const sourceDayWithPreposition = weekdayAfterPreposition(sourceText);
    const targetDayWithPreposition = weekdayAfterPreposition(targetText);
    if (removed.length === 1 && removed[0] === 'in' && !added.length
        && /\bin next week\b/.test(sourceText)
        && /\bnext week\b/.test(targetText) && !/\bin next week\b/.test(targetText)) return true;
    if (!removed.length && added.length === 1 && added[0] === 'on'
        && sourceDay && targetDay && sourceDay === targetDay) return true;
    if (!removed.length && added.length > 0 && added.every((word) => word === 'in' || word === 'the')
        && /\b(?:coffee|tea|breakfast|lunch|dinner|work|get up|wake up)\b[^,.!?]{0,24}\b(?:morning|afternoon|evening)\b/.test(sourceText)
        && /\bin the (?:morning|afternoon|evening)\b/.test(targetText)) return true;
    if (removed.length === 1 && ['in', 'at', 'on'].includes(removed[0])
        && added.length === 1 && added[0] === 'on'
        && sourceDayWithPreposition && targetDayWithPreposition
        && sourceDayWithPreposition === targetDayWithPreposition) return true;
  }

  if (signals.passive.test(reason)) {
    if (added.length === 1 && ['was', 'were', 'is', 'are', 'been', 'being'].includes(added[0]) && !removed.length) {
      const sourceVerbs = [...sourceText.matchAll(/\b([a-z]+(?:ed|en|t|n))\b(?=[^.!?]{0,55}\bby\b)/g)].map((match) => match[1]);
      if (sourceVerbs.some((verb) => !new RegExp(`\\b(?:was|were|is|are|been|being) ${verb}\\b`).test(sourceText)
          && new RegExp(`\\b(?:was|were|is|are|been|being) ${verb}\\b[^.!?]{0,55}\\bby\\b`).test(targetText))) return true;
    }
    if (from && to) {
      const base = sharedBase(from, to);
      const beForms = '(?:am|is|are|was|were|be|been|being)';
      if (base && participleOf(base, to)
          && new RegExp(`\\b${beForms} ${from}\\b`).test(sourceText)
          && new RegExp(`\\b${beForms} ${to}\\b`).test(targetText)) return true;
    }
  }

  if (signals.agreement.test(reason) && from && to && isAgreementRepair(sourceText, from, to)) return true;

  if (signals.continuous.test(reason) && from && to && ingForm(from) === to) {
    const sourcePattern = new RegExp(`\\b(i|you|we|they|he|she|it)\\s+(am|is|are|was|were)\\s+(?:\\w+ly\\s+)?${from}\\b`);
    const targetPattern = new RegExp(`\\b(i|you|we|they|he|she|it)\\s+(am|is|are|was|were)\\s+(?:\\w+ly\\s+)?${to}\\b`);
    if (sourcePattern.test(sourceText) && targetPattern.test(targetText)) return true;
  }

  if (signals.habit.test(reason) && from && to
      && /\b(?:every|each|usually|normally|often|always|sometimes|on (?:sundays?|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|weekends?))\b/.test(sourceText)) {
    const base = sharedBase(from, to);
    const sourcePattern = new RegExp(`\\b(i|you|we|they|he|she|it)\\s+${from}\\b`);
    const targetPattern = new RegExp(`\\b(i|you|we|they|he|she|it)\\s+${to}\\b`);
    const sourceIsUnfinished = !new RegExp(`\\b(i|you|we|they|he|she|it)\\s+(?:am|is|are|was|were)\\s+${from}\\b`).test(sourceText);
    if (base && sourceIsUnfinished && sourcePattern.test(sourceText) && targetPattern.test(targetText)) {
      const subject = sourcePattern.exec(sourceText)?.[1];
      const type = subject === 'i' ? 'first' : ['he', 'she', 'it'].includes(subject) ? 'third' : 'plural';
      if (expectedAgreement(base, type, from) === to) return true;
    }
  }

  if (signals.verbPattern.test(reason)) {
    const infinitiveVerbs = '(?:intend|want|plan|hope|need|decide|learn|try|choose|promise|agree|offer|expect|refuse|manage|prepare|fail|would like)';
    if (from && to && possibleBases(from).has(to) && /\b[a-z]+ing\b/.test(from)
        && new RegExp(`\\b${infinitiveVerbs}\\s+to\\s+${from}\\b`).test(sourceText)
        && new RegExp(`\\b${infinitiveVerbs}\\s+to\\s+${to}\\b`).test(targetText)) return true;
    const gerundVerbs = '(?:recommend|enjoy|avoid|finish|consider|keep|practise|practice|suggest|mind|miss|risk|postpone|imagine|involve|admit|deny|quit)';
    const oldVerb = removed.length === 2 && removed[0] === 'to' ? removed[1] : from;
    if (oldVerb && to && ingForm(oldVerb) === to
        && new RegExp(`\\b${gerundVerbs}\\s+to\\s+${oldVerb}\\b`).test(sourceText)
        && new RegExp(`\\b${gerundVerbs}\\s+${to}\\b`).test(targetText)) return true;
    const gerundPrepositions = '(?:for|about|of|without|after|before|by|in|on|at)';
    if (from && to && ingForm(from) === to
        && new RegExp(`\\b${gerundPrepositions}\\s+${from}\\b`).test(sourceText)
        && new RegExp(`\\b${gerundPrepositions}\\s+${to}\\b`).test(targetText)) return true;
    if (from && to && possibleBases(from).has(to) && /\b[a-z]+ing\b/.test(from)
        && /\bused to\b/.test(sourceText) && new RegExp(`\\bused to ${from}\\b`).test(sourceText)
        && new RegExp(`\\bused to ${to}\\b`).test(targetText)) return true;
  }

  return false;
}
function timeWeekdayCommaNormalization(before, after, reason) {
  if (!signals.timePreposition.test(reason)) return false;
  const punctuation = (text) => String(text ?? '').match(/[.,!?;:]/g) ?? [];
  const oldMarks = punctuation(before), newMarks = punctuation(after);
  if (oldMarks.length !== newMarks.length + 1
      || oldMarks.filter((mark) => mark === ',').length !== newMarks.filter((mark) => mark === ',').length + 1
      || oldMarks.filter((mark) => mark !== ',').join('') !== newMarks.filter((mark) => mark !== ',').join('')) return false;
  const sourceDay = weekdayAfterNextWeek(before), targetDay = weekdayAfterNextWeek(after);
  return Boolean(sourceDay && sourceDay === targetDay
    && new RegExp(`\\bnext week,\\s*${sourceDay}\\b`, 'i').test(String(before ?? ''))
    && new RegExp(`\\bnext week\\s+on\\s+${sourceDay}\\b`, 'i').test(String(after ?? '')));
}
export function explainedCommonGrammarRepair(before, after, reason, context) {
  if (!samePunctuation(before, after) && !timeWeekdayCommaNormalization(before, after, reason)) return false;
  return sentencePairs(before, after, context).some(({ source, target }) => {
    const changes = hunks(source, target);
    return changes.length > 0 && changes.every((hunk) => hunkIsExplained(hunk, source, target, reason));
  });
}

