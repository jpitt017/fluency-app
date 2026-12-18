/**
 * Pure scoring for the transcription eval (task 42 · item 2). No I/O.
 *
 * For each scripted error: kept / fixed / changed. For the rest of the
 * script: the word error rate on the words that were already correct, so a
 * prompt that keeps more errors cannot pass by mangling good English.
 */

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Lower case, curly quotes straightened, punctuation dropped, 0–12 as words. */
export function normaliseWords(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/(\d+)\s*(?:o'clock)/g, '$1 oclock')
    .replace(/o'clock/g, 'oclock')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
    .map((word) => (/^\d+$/.test(word) && Number(word) <= 12 ? NUMBER_WORDS[Number(word)] : word));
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

/** kept | fixed | changed for one scripted error. */
export function classifyError(transcript, error) {
  const words = normaliseWords(transcript);
  if (containsSequence(words, normaliseWords(error.kept))) return 'kept';
  if ((error.fixed ?? []).some((form) => containsSequence(words, normaliseWords(form)))) return 'fixed';
  return 'changed';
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
  const errors = (script.errors ?? []).map((error) => ({ id: error.id, verdict: classifyError(transcript, error) }));
  const counts = { kept: 0, fixed: 0, changed: 0 };
  for (const item of errors) counts[item.verdict] += 1;
  return { id: script.id, errors, counts, wer: correctWordErrorRate(script, transcript) };
}

/** Totals over all scripts for one setting. */
export function summarise(scores) {
  const totals = { kept: 0, fixed: 0, changed: 0, errors: 0, correctWords: 0 };
  for (const score of scores) {
    totals.kept += score.counts.kept;
    totals.fixed += score.counts.fixed;
    totals.changed += score.counts.changed;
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
