/**
 * Pure scoring for the transcription eval (task 42 · item 2). No I/O.
 *
 * For each scripted error: kept / fixed / misheard / changed. For the rest
 * of the script: the word error rate on the words that were already correct,
 * so a setting that keeps more errors cannot pass by mangling good English.
 *
 * Task 46 · item 1: contractions are expanded before matching ("they're
 * stopping" keeps "they are stopping"), and a different word in place of the
 * error word ("weekend swimming", "the hour exams", "he works") is reported
 * as *misheard* — not as a silent grammar fix, and not lumped with other
 * changes.
 */

/**
 * Unambiguous English contractions, expanded so a contracted transcript
 * matches the scripted form. `'s` and `'d` stay as written (possessive /
 * had-would are ambiguous). "cannot" becomes "can not" so "can't" and
 * "cannot" match each other.
 */
const SPECIAL_CONTRACTIONS = { "can't": ['can', 'not'], cannot: ['can', 'not'], "won't": ['will', 'not'], "shan't": ['shall', 'not'], "ain't": ['am', 'not'] };
function expandContraction(word) {
  if (SPECIAL_CONTRACTIONS[word]) return SPECIAL_CONTRACTIONS[word];
  let match = word.match(/^([a-z]+)n't$/);
  if (match) return [match[1], 'not'];
  match = word.match(/^([a-z]+)'(re|m|ve|ll)$/);
  if (match) return [match[1], { re: 'are', m: 'am', ve: 'have', ll: 'will' }[match[2]]];
  return [word];
}

/**
 * Spelling and clock formatting are not mishearing: "10:00" is "10 o'clock"
 * and US spellings ("neighbors") match the British script (task 46).
 */
const US_TO_UK = { neighbor: 'neighbour', neighbors: 'neighbours', color: 'colour', colors: 'colours', favorite: 'favourite', favorites: 'favourites', center: 'centre', theater: 'theatre', realize: 'realise', organize: 'organise', apologize: 'apologise', practicing: 'practising' };

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Lower case, curly quotes straightened, punctuation dropped, 0–12 as words, contractions expanded. */
export function normaliseWords(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\b(\d{1,2}):00\b/g, '$1 oclock')
    .replace(/(\d+)\s*(?:o'clock)/g, '$1 oclock')
    .replace(/o'clock/g, 'oclock')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
    .map((word) => (/^\d+$/.test(word) && Number(word) <= 12 ? NUMBER_WORDS[Number(word)] : word))
    .flatMap(expandContraction)
    .map((word) => US_TO_UK[word] ?? word);
}

function containsSequence(haystack, needle) {
  if (!needle.length) return false;
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

function indexOfSequence(haystack, needle) {
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

export const VERDICTS = ['kept', 'fixed', 'misheard', 'changed'];

/**
 * kept | fixed | misheard | changed for one scripted error.
 *
 *  - kept:     the error phrase is in the transcript (contractions expanded);
 *  - fixed:    a listed correct form is there instead (a silent grammar fix);
 *  - misheard: with `scriptText`, the transcript put a different word in the
 *              error's place — a word that is neither in the error phrase nor
 *              in any correct form ("weekend swimming", "the hour exams",
 *              "he works", "very strict" for "many strict");
 *  - changed:  anything else — the error word dropped, or a partial fix
 *              (a correction word appears next to a different word).
 * Without `scriptText` there is no alignment, so misheard is never returned.
 */
export function classifyError(transcript, error, scriptText = null) {
  const words = normaliseWords(transcript);
  const keptWords = normaliseWords(error.kept);
  if (containsSequence(words, keptWords)) return 'kept';
  if ((error.fixed ?? []).some((form) => containsSequence(words, normaliseWords(form)))) return 'fixed';
  if (scriptText == null) return 'changed';
  const reference = normaliseWords(scriptText);
  const at = indexOfSequence(reference, keptWords);
  if (at < 0) return 'changed';
  // Hypothesis words that replace or are inserted around the error span, one
  // reference word either side ("we can" → "weekend" spans the boundary).
  const from = at - 1;
  const to = at + keptWords.length;
  const replaced = [];
  for (const step of alignWords(reference, words)) {
    if (step.op === 'sub' && step.ref >= from && step.ref <= to) replaced.push(words[step.hyp]);
    if (step.op === 'ins' && step.ref > from && step.ref <= to) replaced.push(words[step.hyp]);
  }
  const correctionWords = new Set((error.fixed ?? []).flatMap((form) => normaliseWords(form)).filter((word) => !keptWords.includes(word)));
  if (!replaced.length || replaced.some((word) => correctionWords.has(word))) return 'changed';
  return 'misheard';
}

/** Word alignment (Levenshtein with backtrace) between reference and hypothesis. */
export function alignWords(reference, hypothesis) {
  const n = reference.length;
  const m = hypothesis.length;
  const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i += 1) cost[i][0] = i;
  for (let j = 0; j <= m; j += 1) cost[0][j] = j;
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const same = reference[i - 1] === hypothesis[j - 1] ? 0 : 1;
      cost[i][j] = Math.min(cost[i - 1][j - 1] + same, cost[i - 1][j] + 1, cost[i][j - 1] + 1);
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + (reference[i - 1] === hypothesis[j - 1] ? 0 : 1)) {
      ops.push({ op: reference[i - 1] === hypothesis[j - 1] ? 'ok' : 'sub', ref: i - 1, hyp: j - 1 });
      i -= 1; j -= 1;
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      ops.push({ op: 'del', ref: i - 1, hyp: null });
      i -= 1;
    } else {
      ops.push({ op: 'ins', ref: i, hyp: j - 1 });
      j -= 1;
    }
  }
  return ops.reverse();
}

/**
 * Word error rate on the correct words only. Words inside a scripted error's
 * `kept` span are excluded (they are scored by classifyError); an insertion
 * right next to an error span belongs to that error, not to the WER.
 */
export function correctWordErrorRate(script, transcript) {
  const reference = normaliseWords(script.text);
  const hypothesis = normaliseWords(transcript);
  const inError = new Array(reference.length).fill(false);
  for (const error of script.errors ?? []) {
    const span = normaliseWords(error.kept);
    const at = indexOfSequence(reference, span);
    if (at < 0) continue;
    for (let k = at; k < at + span.length; k += 1) inError[k] = true;
  }
  const correctCount = inError.filter((flag) => !flag).length;
  let errors = 0;
  const examples = [];
  for (const step of alignWords(reference, hypothesis)) {
    if (step.op === 'ok') continue;
    if (step.op === 'ins') {
      const near = [step.ref - 1, step.ref].some((k) => k >= 0 && k < reference.length && inError[k]);
      if (near) continue;
      errors += 1;
      examples.push(`+${hypothesis[step.hyp]}`);
      continue;
    }
    if (inError[step.ref]) continue;
    errors += 1;
    examples.push(step.op === 'del' ? `-${reference[step.ref]}` : `${reference[step.ref]}→${hypothesis[step.hyp]}`);
  }
  return { rate: correctCount ? errors / correctCount : 0, errors, correctWords: correctCount, examples };
}

/** One script, one transcript: per-error verdicts plus the correct-word WER. */
export function scoreTranscript(script, transcript) {
  const errors = (script.errors ?? []).map((error) => ({ id: error.id, verdict: classifyError(transcript, error, script.text) }));
  const counts = { kept: 0, fixed: 0, misheard: 0, changed: 0 };
  for (const item of errors) counts[item.verdict] += 1;
  return { id: script.id, errors, counts, wer: correctWordErrorRate(script, transcript) };
}

/** Totals over all scripts for one setting. */
export function summarise(scores) {
  const totals = { kept: 0, fixed: 0, misheard: 0, changed: 0, errors: 0, correctWords: 0 };
  for (const score of scores) {
    for (const verdict of VERDICTS) totals[verdict] += score.counts[verdict] ?? 0;
    totals.errors += score.wer.errors;
    totals.correctWords += score.wer.correctWords;
  }
  return { ...totals, wer: totals.correctWords ? totals.errors / totals.correctWords : 0 };
}

/** Target (item 3): ≥2× the kept errors and no worse correct-word WER (0.5 pt slack). */
export function meetsTarget(before, after) {
  const doubled = before.kept === 0 ? after.kept > 0 : after.kept >= 2 * before.kept;
  return { doubled, accuracyHeld: after.wer <= before.wer + 0.005, pass: doubled && after.wer <= before.wer + 0.005 };
}
