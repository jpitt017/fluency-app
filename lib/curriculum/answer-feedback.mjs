/**
 * Shared, deterministic feedback helpers for fixed-answer items.
 *
 * These functions decide what a learner sees after a check. They never see the
 * network or the database, so the same rules can be exercised in CI without a
 * model, a browser, or Supabase.
 */
import { answersEquivalent, tokenizeForMarking } from '../b1b2/contractions.mjs';

/** Contractions belong to the previous word: "it'll", never "it 'll". */
export function normaliseContractionSpacing(value) {
  return String(value ?? '').replace(/\s+((?:['’](?:ll|re|ve|m|s|d))\b)/gu, '$1');
}

/** The sentence an answer belongs in, for the "correct answer" feedback. */
export function fullSentenceFor(prompt, key) {
  const question = String(prompt ?? '').trim();
  if (Array.isArray(key)) {
    let index = 0;
    const filled = question.replace(/___(?:\s*\([^)]*\))?/g, () => {
      const part = key[index];
      index += 1;
      return typeof part === 'string' ? part : '';
    });
    return normaliseContractionSpacing(filled.replace(/\s+/g, ' ').trim());
  }
  const answer = typeof key === 'string' ? key.trim() : '';
  if (!answer) return question;
  if (/^put the words in order:/i.test(question)) return normaliseContractionSpacing(answer);
  if (question.includes('___')) {
    return normaliseContractionSpacing(question
      .replace(/___(?:\s*\([^)]*\))?/g, answer)
      .replace(/\s+/g, ' ')
      .trim());
  }
  // A Fix/Rewrite prompt is instructions, not a sentence with a gap.
  return normaliseContractionSpacing(answer);
}

/** Lower-case tokens for comparing meaning, with contractions expanded. */
export function answerTokens(value) {
  return tokenizeForMarking(String(value ?? ''));
}

/**
 * Find a single omitted or added word against the closest authored answer.
 * Used for the "Nearly! You missed one word: here." feedback.
 */
export function missingOrExtraWord(answer, candidates) {
  const actual = answerTokens(answer);
  if (!actual.length) return null;
  let best = null;
  for (const candidate of candidates) {
    const expected = answerTokens(candidate);
    if (!expected.length) continue;
    if (expected.length === actual.length + 1) {
      let i = 0;
      let j = 0;
      let missing = null;
      while (i < actual.length && j < expected.length) {
        if (actual[i] === expected[j]) { i += 1; j += 1; continue; }
        if (missing !== null) break;
        missing = expected[j];
        j += 1;
      }
      if (i === actual.length && missing === null) { missing = expected[j]; j += 1; }
      if (i === actual.length && j === expected.length && missing) {
        const result = { kind: 'missing', word: missing, candidate };
        if (!best || expected.length < best.expectedLength) best = { ...result, expectedLength: expected.length };
      }
    } else if (actual.length === expected.length + 1) {
      let i = 0;
      let j = 0;
      let extra = null;
      while (i < actual.length && j < expected.length) {
        if (actual[i] === expected[j]) { i += 1; j += 1; continue; }
        if (extra !== null) break;
        extra = actual[i];
        i += 1;
      }
      if (j === expected.length && extra === null) { extra = actual[i]; i += 1; }
      if (j === expected.length && i === actual.length && extra) {
        const result = { kind: 'extra', word: extra, candidate };
        if (!best || expected.length < best.expectedLength) best = { ...result, expectedLength: expected.length };
      }
    }
  }
  if (!best) return null;
  return { kind: best.kind, word: best.word, candidate: best.candidate };
}

/** Compare only letter case and the final sentence punctuation. */
function sameIgnoringCaseAndFinalStop(answer, correct) {
  const strip = (value) => String(value ?? '').trim().replace(/[.!?]+$/, '').trim();
  return strip(answer).toLocaleLowerCase('en-GB') === strip(correct).toLocaleLowerCase('en-GB');
}

/**
 * A small note when an answer is correct except for capital letters or the last
 * full stop. Returns null when the difference is anything more than that.
 */
export function capitalisationNote(answer, correct) {
  const original = String(answer ?? '').trim();
  const expected = String(correct ?? '').trim();
  if (!original || !expected || original === expected) return null;
  if (!sameIgnoringCaseAndFinalStop(original, expected)) return null;

  const notes = [];
  const actualWords = original.split(/\s+/);
  const expectedWords = expected.split(/\s+/);
  const capitalWords = [];
  for (let index = 0; index < Math.min(actualWords.length, expectedWords.length); index += 1) {
    const actual = actualWords[index];
    const wanted = expectedWords[index];
    if (actual === wanted) continue;
    if (actual.toLocaleLowerCase('en-GB') !== wanted.toLocaleLowerCase('en-GB')) continue;
    const wantedLetters = wanted.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    if (!wantedLetters) continue;
    if (wantedLetters === 'I') {
      if (!capitalWords.includes('I')) capitalWords.push('I');
    } else if (index === 0) {
      if (!capitalWords.includes(wantedLetters)) capitalWords.push(wantedLetters);
    } else if (/^\p{Lu}/u.test(wantedLetters)) {
      if (!capitalWords.includes(wantedLetters)) capitalWords.push(wantedLetters);
    }
  }
  if (capitalWords.length === 1 && capitalWords[0] !== 'I') {
    notes.push(`Start with a capital letter: ${capitalWords[0]}.`);
  } else if (capitalWords.length) {
    notes.push(`Use capital letters: ${capitalWords.join(', ')}.`);
  }
  const expectedEnd = /[.!?]$/.exec(expected)?.[0];
  const actualEnd = /[.!?]$/.exec(original)?.[0];
  // One small note is enough: when the capital letters need fixing, leave the
  // final full stop out of it rather than giving two notes for one sentence.
  if (!capitalWords.length && expectedEnd && expectedEnd !== actualEnd) {
    notes.push(expectedEnd === '.' ? 'Remember the full stop at the end.' : `Remember the ${expectedEnd === '?' ? 'question mark' : 'exclamation mark'} at the end.`);
  }
  return notes.length ? notes.join(' ') : null;
}

/** True when the difference is only letter case or final punctuation. */
export function onlySurfaceDifference(answer, correct) {
  const original = String(answer ?? '').trim();
  const expected = String(correct ?? '').trim();
  return Boolean(original && expected && original !== expected && sameIgnoringCaseAndFinalStop(original, expected));
}

/**
 * Reordered time/place phrases keep the same meaning: "on Thursday at 3pm" and
 * "at 3pm on Thursday". We only accept this when the rest of the sentence is
 * identical, so arbitrary word-order changes still need the AI.
 */
export function equivalentWithPhraseReorder(a, b) {
  if (answersEquivalent(a, b, { preserveCommas: true })) return true;
  const starters = /^(?:on|at|in|from|to|with|for|by|after|before|during|near|outside|inside|under|over|between|towards?|until|since|as|when|while)$/;
  const frontableAdverbs = /^(?:here|there|outside|inside|upstairs|downstairs|abroad|today|tomorrow|yesterday|tonight)$/;
  const wordsOf = (value) => String(value ?? '')
    .normalize('NFKC')
    .replace(/[’‘]/g, "'")
    .replace(/[.!?]+$/, '')
    .replace(/\b(\d{1,2})\s*([ap])\.?\s*m\.?/gi, '$1$2m')
    .replace(/,/g, ' ')
    .trim()
    .toLocaleLowerCase('en-GB')
    .split(/\s+/)
    .filter(Boolean);
  const chunkPhrases = (words) => {
    const chunks = [];
    for (const word of words) {
      if (starters.test(word) || !chunks.length) chunks.push([word]);
      else chunks[chunks.length - 1].push(word);
    }
    return chunks.map((chunk) => chunk.join(' ')).sort().join('|');
  };
  const forms = (value) => {
    const words = wordsOf(value);
    if (words.length < 2) return [];
    const found = [];
    const add = (coreWords, phraseWords) => {
      if (!coreWords.length || !phraseWords.length) return;
      if (!starters.test(phraseWords[0]) && !frontableAdverbs.test(phraseWords[0])) return;
      found.push({ core: coreWords.join(' '), phrases: chunkPhrases(phraseWords) });
    };
    // A phrase at the end: "the castle was built in the 12th century".
    const firstStarter = words.findIndex((word) => starters.test(word));
    if (firstStarter > 0) add(words.slice(0, firstStarter), words.slice(firstStarter));
    // A place/time adverb at the end: "You mustn't smoke here".
    if (frontableAdverbs.test(words[words.length - 1])) {
      add(words.slice(0, -1), words.slice(-1));
    }
    // A phrase moved to the front: "In the 12th century, the castle was built".
    // Try each boundary; the exact core and phrase set still have to match, so
    // a different sentence cannot become equivalent through a wrong split.
    if (starters.test(words[0]) || frontableAdverbs.test(words[0])) {
      for (let index = 1; index < words.length; index += 1) {
        add(words.slice(index), words.slice(0, index));
      }
    }
    return found;
  };
  const left = forms(a);
  const right = forms(b);
  return left.some((one) => right.some((other) => one.core === other.core && one.phrases === other.phrases));
}

/** A single neutral line when the model's wording must not be shown as praise. */
export function neutralWrongFeedback(good) {
  const text = String(good ?? '').trim();
  if (!text) return 'Your sentence needs one change.';
  if (/\b(good job|well done|great|excellent|perfect|nice|correct|right|amazing|fantastic)\b/i.test(text)) {
    return 'Your sentence needs one change.';
  }
  return text;
}

/** Join feedback pieces without ".." or a missing space. */
export function joinFeedback(...parts) {
  return parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/([.!?])\.(?=$|\s)/g, '$1')
    .replace(/\s+([.,!?])/g, '$1')
    .trim();
}

/**
 * The only capital-letter feedback for a personal writing task. It is a small
 * note, never a verdict, and it is deliberately not part of a Review card's
 * explanation. The wording is the same for one sentence or several.
 */
// Known proper names are deliberately handled as small writing notes, not as
// grammar mistakes. Include the common missing-i spelling as well as an
// unaccented version; do not guess at unrelated names.
const SAGRADA_FAMILIA = /\bsagrada\s+fam[ií]li?a\b/giu;

/** Keep the learner's proper-name spelling out of the main correction. */
export function preservePersonalProperNames(answer, corrected) {
  const original = String(answer ?? '').match(SAGRADA_FAMILIA)?.[0];
  return original ? String(corrected ?? '').replace(SAGRADA_FAMILIA, original) : String(corrected ?? '');
}

export function writingCapitalisationNote(answer) {
  const text = String(answer ?? '').trim();
  if (!text) return null;
  const properNames = [...text.matchAll(SAGRADA_FAMILIA)];
  const needsNameNote = properNames.some((match) => match[0] !== 'Sagrada Família');
  let needsCapital = false;
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/u)) {
    const first = sentence.match(/[\p{L}]/u)?.[0];
    if (first && first === first.toLocaleLowerCase('en-GB') && first !== first.toLocaleUpperCase('en-GB')) {
      needsCapital = true;
      break;
    }
  }
  if (!needsCapital && /\bi\b/u.test(text)) needsCapital = true;
  const notes = [];
  if (needsCapital) notes.push('Remember: start each sentence with a capital letter.');
  if (needsNameNote) notes.push('Remember: write the name Sagrada Família.');
  return notes.length ? notes.join(' ') : null;
}

function changedWords(answer, corrected) {
  const before = new Set(tokenizeForMarking(answer));
  const after = new Set(tokenizeForMarking(corrected));
  return [...after].filter((word) => !before.has(word));
}

function looksLikeSpellingChange(answer, corrected) {
  const before = tokenizeForMarking(answer);
  const after = tokenizeForMarking(corrected);
  if (before.length !== after.length) return false;
  const distance = (a, b) => {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j += 1) rows[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) {
      for (let j = 1; j <= b.length; j += 1) {
        rows[i][j] = Math.min(
          rows[i - 1][j] + 1,
          rows[i][j - 1] + 1,
          rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
      }
    }
    return rows[a.length][b.length];
  };
  return before.some((word, index) => word !== after[index] && distance(word, after[index]) <= 2);
}

/**
 * Keep only AI advice that belongs to this answer. A short sentence does not
 * need "keep it short", a correct sentence does not need "read it again", and
 * capitals are already covered by the separate note. When the advice is
 * generic, the caller shows the concrete correction instead.
 *
 * @param {string} tip
 * @param {{ answer?: string, corrected?: string, targetTerms?: string[] }} options
 */
export function specificWritingTip(tip, { answer, corrected, targetTerms = [] } = {}) {
  const text = String(tip ?? '').trim();
  if (!text) return '';
  const lower = text.toLocaleLowerCase('en-GB');
  const answerWords = String(answer ?? '').trim().split(/\s+/).filter(Boolean).length;

  if (/\b(capital(?:s|i[sz]ation)?|upper\s*case|lower\s*case)\b/i.test(text)) return '';
  if (/\b(one|two|three|\d+)\s+sentences?\b/i.test(text)) return '';
  if (/\b(keep\s+(?:it|your\s+sentence)\s+short|be\s+concise|shorten\s+(?:it|your\s+sentence)|too\s+long)\b/i.test(text)) {
    return answerWords > 20 ? text : '';
  }
  if (/\b(add\s+more\s+detail|write\s+more|more\s+information|say\s+more)\b/i.test(text)) {
    return answerWords <= 8 ? '' : text;
  }
  if (/\b(good\s+job|well\s+done|nice\s+work|great\s+work|excellent|perfect|amazing|fantastic)\b/i.test(text)) return '';
  if (/^(?:please\s+)?(?:read|check|look\s+at)\s+(?:it|your\s+sentence|the\s+sentence)?\s*(?:again|carefully|once\s+more)?[.!]?$/i.test(text)) return '';
  if (/^(?:please\s+)?(?:check|correct)\s+your\s+(?:grammar|english|sentence)[.!]?$/i.test(text)) return '';
  if (/^(?:please\s+)?(?:try\s+again|be\s+careful|take\s+your\s+time|keep\s+practising|keep\s+practicing)[.!]?$/i.test(text)) return '';
  if (/\bspelling\b/i.test(text) && !looksLikeSpellingChange(answer, corrected)) return '';

  const terms = targetTerms.map((term) => String(term).toLocaleLowerCase('en-GB')).filter(Boolean);
  if (terms.some((term) => lower.includes(term))) return text;
  const changed = changedWords(answer, corrected);
  if (changed.some((word) => lower.includes(word))) return text;

  // Vague advice is not feedback. Keep a tip only when it names the target,
  // a word that changed, or a concrete language point; otherwise the learner
  // is left with a correction but no idea what to do next.
  const generic = [
    /\b(?:make|improve)\s+(?:it|your\s+(?:sentence|answer|writing))\s+(?:better|clearer|more\s+\w+)/i,
    /\b(?:make\s+sure|ensure)\s+(?:that\s+)?(?:it|your\s+(?:sentence|answer))\s+(?:is|sounds|makes\s+sense)\b/i,
    /\b(?:check|correct|improve|work\s+on)\s+your\s+(?:grammar|english|sentence|writing|vocabulary|word\s+choice|punctuation)\b/i,
    /\buse\s+correct\s+(?:grammar|english)\b/i,
    /\b(?:use|choose)\s+(?:better|correct|appropriate|natural)\s+(?:words|vocabulary|grammar|language)\b/i,
    /\b(?:be|try\s+to\s+be)\s+(?:clear|concise|specific)\b/i,
    /\b(?:think\s+about|consider)\s+(?:the|your)\s+(?:meaning|grammar|word\s+choice|sentence\s+structure)\b/i,
    /\bwrite\s+(?:a|one)\s+(?:complete|full|clear|correct)\s+sentence\b/i,
    /\byour\s+sentence\s+(?:needs|could\s+use)\s+(?:some\s+)?(?:work|improvement)\b/i,
  ];
  if (generic.some((pattern) => pattern.test(text))) return '';

  // An unrecognised tip may still be the model's concrete diagnosis, so keep it.
  return text;
}
