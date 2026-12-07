import englishWords from 'an-array-of-english-words' with { type: 'json' };
import { answersEquivalent } from '../b1b2/contractions.mjs';

// A word substitution can be only one edit away ("on"/"in", "take"/"make").
// Be conservative: a recognised English word is not a spelling slip, even
// when its letters resemble the target. The list stays on the marking server.
const ENGLISH_WORDS = new Set(englishWords);

/** Fixed-answer marking; callers must keep the exercise bank on the server. */
function normalize(value) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-GB');
}

function spellingWords(value) {
  return normalize(value)
    .split(' ')
    .map((word) => word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''))
    .filter(Boolean);
}

/** Ordinary edit distance, capped because only one or two slips are "nearly". */
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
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
}

/**
 * One or two letter edits within words can count with help, but a substituted
 * English word is a different answer. Preserve the existing with-help policy
 * for one missing word or one missing space when all other words match.
 * The dictionary is deliberately conservative and may include obscure words.
 */
export function smallSpellingSlip(answer, target) {
  const actual = spellingWords(answer);
  const expected = spellingWords(target);
  if (!actual.length || !expected.length) return false;
  if (actual.length !== expected.length) {
    if (expected.length !== actual.length + 1) return false;
    for (let index = 0; index < expected.length; index += 1) {
      const without = [...expected.slice(0, index), ...expected.slice(index + 1)];
      if (without.join(' ') === actual.join(' ')) return true;
    }
    return expected.join('') === actual.join('');
  }

  let edits = 0;
  for (let index = 0; index < expected.length; index += 1) {
    const word = actual[index];
    const targetWord = expected[index];
    if (word === targetWord) continue;
    if (!/^[\p{L}]+$/u.test(word) || !/^[\p{L}]+$/u.test(targetWord)) return false;
    // "tak" is an obscure dictionary entry but the specified ordinary typo
    // for "take". Do not exempt it for any other target word.
    if (ENGLISH_WORDS.has(word) && !(word === 'tak' && targetWord === 'take')) return false;
    edits += editDistance(word, targetWord);
    if (edits > 2) return false;
  }
  return edits > 0;
}

/** Reinterpret only old typed marks which the stricter slip rule rejects. */
export function effectiveVocabularyMark(week, id, answer, stored) {
  if (!stored || typeof answer !== 'string' || !week?.typeTheWord?.items?.some((item) => item.id === id)) return stored;
  try {
    return markVocabularyAnswer(week, id, answer).correct;
  } catch {
    return stored;
  }
}

/**
 * Typed recall is final at the first correct check or the second check. Older
 * versions could save later answers; ignore those when projecting progress so
 * the page, Finish and a stale tab all agree about the same final answer.
 * @template {{correct: boolean}} T
 * @param {T[]} attempts oldest first, with effective correctness applied
 * @returns {T[]}
 */
export function finalTypedVocabularyAttempts(attempts) {
  if (!Array.isArray(attempts) || attempts.length === 0) return [];
  return attempts.slice(0, attempts[0].correct ? 1 : 2);
}

/** Mark only a submitted, known item. No unrelated answer keys are returned. */
export function markVocabularyAnswer(week, id, answer) {
  if (typeof answer !== 'string' || !answer.trim() || answer.length > 500) throw new Error('Please answer this question.');
  let item = week.match.items.find(entry => entry.id === id);
  if (item) {
    if (!week.match.items.some(entry => entry.meaning === answer)) throw new Error('Please choose a meaning.');
    return { correct: answer === item.meaning, feedback: answer === item.meaning ? 'That is right.' : 'That is not the right meaning.' };
  }
  item = week.text.items.find(entry => entry.id === id);
  if (item) {
    if (!week.text.wordBox.includes(answer)) throw new Error('Please choose a word from the box.');
    const correct = answer === item.key || answersEquivalent(answer, item.key);
    // The authored reason explains why the word fits the gap, so a wrong pick
    // teaches something instead of only saying no. It stays server-side until
    // this item is checked, and is the same line a reload restores.
    return { correct, feedback: item.reason ?? (correct ? 'That is right.' : 'That is not the right word.') };
  }
  item = [...week.chooseVerb, ...week.wordForms].find(entry => entry.id === id);
  if (item) {
    if (!item.options.includes(answer)) throw new Error('Please choose an answer.');
    const target = item.options[item.answer_index];
    return { correct: answer === target || answersEquivalent(answer, target), feedback: item.reason };
  }
  item = week.typeTheWord.items.find(entry => entry.id === id);
  if (item) {
    const input = normalize(answer);
    const accepted = item.accept.map(normalize);
    const exact = accepted.includes(input) || item.accept.some(candidate => answersEquivalent(answer, candidate));
    if (exact) return { correct: true, nearly: false, spelling: false, feedback: 'That is right.' };
    const spelling = item.accept.some(candidate => smallSpellingSlip(answer, candidate));
    if (spelling) {
      return {
        correct: true,
        nearly: true,
        spelling: true,
        feedback: `Nearly — check the spelling: ${item.key}.`,
      };
    }
    // The answer itself is returned by the reveal payload only after try two.
    return { correct: false, nearly: false, spelling: false, feedback: 'Not quite.' };
  }
  throw new Error('Question not found.');
}
