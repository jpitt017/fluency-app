/**
 * The Grammar and Vocabulary mark agrees with the checked feedback. The AI
 * gives its mark before the app checks its corrections, so a false correction
 * can keep a good talk one mark too low. Speaking uses the same rule as the
 * Language mark in writing: it can add one mark, and it never takes one away.
 */
import { correctFormReason } from './correct-form-guards.mjs';
import { extractCorrectionEdits } from './correction-edits.mjs';
import { countPlainWords } from './level-guard.mjs';
import { leavesDoubt } from './possible-mistake.mjs';
import { cleanSpokenVersion, hasObviousLeftoverError, speakingCorrectionDropReason } from './speaking-quality.mjs';
import { spokenFixesOnly } from './spoken-display.mjs';
import { transcriptSentences } from './speaking-corrections.mjs';
import { withUnclearWordsKept } from './unclear-words.mjs';
import { consistentWritingLanguageScore } from './writing-language-score.mjs';

/** Only speaking has these: the learner's words are right, or only the recording is unclear. */
const NO_DOUBT = new Set(['already_grammatical', 'must_to_have_to_tip', 'going_to_to_will', 'unclear_word']);
const lower = (value) => String(value ?? '').toLowerCase();

/**
 * The corrections from the AI that a fixed check removed and that may still
 * point at a mistake. Each part of a long correction is judged alone.
 * @param {unknown} proposed every correction that any check suggested
 * @param {{ original: string }[]} kept what the fixed checks left
 * @param {string} transcript
 * @param {{ weekNumber?: number | null, misheardWords?: readonly string[] }} [options]
 *   `misheardWords`: words that speech-to-text probably heard wrong, or that the app repaired
 */
export function doubtedSpeakingCorrections(proposed, kept, transcript, { weekNumber = null, misheardWords = [] } = {}) {
  const text = String(transcript ?? '');
  const placeOf = (original) => {
    const at = lower(text).indexOf(lower(original));
    return at < 0 ? null : { at, end: at + String(original).length };
  };
  const keptPlaces = kept.map((item) => placeOf(item.original)).filter(Boolean);
  const doubts = [];
  for (const item of Array.isArray(proposed) ? proposed : []) {
    const original = String(item?.original ?? '').trim();
    const given = String(item?.corrected_sentence ?? item?.alternative ?? item?.corrected ?? '').trim();
    const whole = placeOf(original);
    // Words that are not in the talk say nothing about it.
    if (!original || !whole) continue;
    const corrected = given && withUnclearWordsKept(original, given, misheardWords, { preceding: text.slice(0, whole.at), following: text.slice(whole.end) }).text;
    const proposal = { ...item, original, corrected_sentence: corrected, explanation: String(item?.explanation ?? item?.reason ?? '') };
    const { edits, rejected } = corrected ? extractCorrectionEdits(proposal, text) : { edits: [], rejected: [] };
    const alone = edits.length + rejected.length < 2;
    const parts = [...edits.map((edit) => ({ ...edit, explanation: proposal.explanation })), ...(rejected.length || !edits.length ? [proposal] : [])];
    for (const part of parts) {
      const place = placeOf(part.original);
      // The learner sees this part, or the second AI check read it.
      if (part !== proposal && place && keptPlaces.some(({ at, end }) => place.at < end && at < place.end)) continue;
      const reasons = !corrected ? ['missing_field'] : [
        correctFormReason(part.original, part.corrected_sentence, text, place?.at ?? null)
          ?? speakingCorrectionDropReason(part, text, weekNumber) ?? 'overlap',
        ...(alone && part !== proposal ? [speakingCorrectionDropReason(proposal, text, weekNumber) ?? 'overlap'] : []),
      ];
      if (!spokenFixesOnly([{ ...part, corrected_sentence: part.corrected_sentence || '–' }]).length) continue;
      if (reasons.every((reason) => !NO_DOUBT.has(reason) && leavesDoubt({ reason, original: part.original, corrected: part.corrected_sentence }))) {
        doubts.push({ original: part.original, ...place });
      }
    }
  }
  return doubts;
}

/**
 * @param {number | null} score the AI's 0–5 mark, or null when it gave none
 * @param {object} evidence
 * @param {string} evidence.transcript
 * @param {boolean} evidence.everyCheckFinished false when any AI check failed or gave no full answer
 * @param {{ original: string }[]} [evidence.shown] corrections the learner sees
 * @param {{ original: string }[]} [evidence.doubted] removed corrections that may still point at a mistake
 */
export function consistentGrammarVocabularyScore(score, { transcript, everyCheckFinished, shown = [], doubted = [] }) {
  // "everyday" and "every day" sound the same, so that is no mistake here.
  const mistakes = spokenFixesOnly(shown);
  const doubts = [...spokenFixesOnly(doubted), ...transcriptSentences(transcript).filter(hasObviousLeftoverError).map((original) => ({ original }))];
  return consistentWritingLanguageScore(score, {
    text: transcript,
    // "um" and "er" are not words.
    wordCount: countPlainWords(cleanSpokenVersion(transcript)),
    everyCheckFinished,
    shown: mistakes,
    doubted: doubts,
    refused: [],
    possibleMistake: doubts.length > 0,
    knownErrorLeft: false,
    highest: 5,
  });
}
