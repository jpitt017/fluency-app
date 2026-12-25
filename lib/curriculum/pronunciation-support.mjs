/**
 * Weekly pronunciation support for the speaking feedback (task 30).
 *
 * One Spanish/Catalan-speaker focus per week (all 32 weeks), the model
 * sentence with its stress, and the key phrases with British IPA that the
 * "words that were hard to understand" block shows. Word IPA comes from the
 * authored dictionary next to it.
 *
 * Plain `.mjs` so unit tests and server routes import it with no build step.
 */
import { setPronunciationFocus } from './pronunciation-focus.mjs';
import pronunciationJson from '../../supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json' with { type: 'json' };
import ipaJson from '../../supabase-b1-b2/content/curriculum/british-ipa-words.json' with { type: 'json' };
import { usedIpa } from './used-to.mjs';

/** The seven focus areas a week may use (Spanish/Catalan-speaker support). */
export const PRONUNCIATION_FOCUS_KEYS = Object.freeze([
  'word-stress',
  'ed-endings',
  'weak-forms',
  'final-consonants',
  'v-sound',
  'short-long-vowels',
  'starting-with-s',
]);

const weeks = Array.isArray(pronunciationJson?.weeks) ? pronunciationJson.weeks : [];
const byWeek = new Map(weeks.map((entry) => [entry.week, entry]));
const wordIpa = new Map(
  Object.entries(ipaJson?.words ?? {}).map(([word, ipa]) => [word.toLowerCase(), ipa]),
);

/** The authored pronunciation entry for a week, or null. */
export function pronunciationWeek(weekNumber) {
  const week = Number(weekNumber);
  return Number.isInteger(week) ? byWeek.get(week) ?? null : null;
}

// The browser's list has published weeks only; the server uses them all.
setPronunciationFocus(Object.fromEntries([...byWeek.values()].map((week) => [
  week.week, { focus: week.focus, keyPhrases: (week.keyPhrases ?? []).map((item) => item.phrase).filter(Boolean) },
])));

/**
 * Authored British IPA for a word (stress marked), or null. "used" has two
 * sounds, so `text`, everything the learner said, decides which one it is.
 */
export function ipaForWord(word, text) {
  const normalized = String(word ?? '')
    .replace(/[’]/g, "'")
    .toLowerCase()
    .replace(/[^a-z'-]/g, '');
  if (!normalized) return null;
  if (normalized === 'used' && text !== undefined) return usedIpa(text);
  return wordIpa.get(normalized) ?? null;
}

export { keyPhrasesForWeek, pronunciationFocusForWeek } from './pronunciation-focus.mjs';

/**
 * Resolve the key phrases that did not come through into the authored
 * display notes: stress, weak forms and a B1 tip. Prefers the week's
 * pronunciation key phrases, then falls back to the grammar "Say it" boxes
 * for the same phrase.
 *
 * @param {number} weekNumber
 * @param {string[]} unclearPhrases
 * @param {Array<{ written: string, said?: string, tip?: string }>} [sayItEntries]
 */
export function resolveKeyPhraseNotes(weekNumber, unclearPhrases, sayItEntries = []) {
  const entry = pronunciationWeek(weekNumber);
  const notes = [];
  const seen = new Set();
  for (const phrase of Array.isArray(unclearPhrases) ? unclearPhrases : []) {
    const needle = String(phrase ?? '').trim().toLowerCase();
    if (!needle || seen.has(needle)) continue;
    seen.add(needle);
    const authored = (entry?.keyPhrases ?? []).find(
      (item) => String(item.phrase).trim().toLowerCase() === needle,
    );
    if (authored) {
      notes.push({
        phrase: authored.phrase,
        ipa: authored.ipa,
        stress: authored.stress,
        weakForms: authored.weakForms,
        tip: authored.tip,
      });
      continue;
    }
    const sayIt = (Array.isArray(sayItEntries) ? sayItEntries : []).find((item) => {
      const written = String(item?.written ?? '').trim().toLowerCase();
      if (!written) return false;
      return written.includes(needle) || needle.includes(written);
    });
    if (sayIt?.said && /\//.test(sayIt.said)) {
      notes.push({
        phrase: String(phrase).trim(),
        ipa: sayIt.said,
        ...(sayIt.tip ? { tip: sayIt.tip } : {}),
      });
    }
  }
  return notes;
}
