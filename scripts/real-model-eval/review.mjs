/**
 * Task 39 · B2: false corrections and unnecessary edits are counted
 * SEPARATELY, and only after a human has reviewed every change in Better.
 *
 * `buildWorksheet` turns the eval's per-run changes into a list a reviewer
 * fills in. `countReview` reads the filled list and returns the two counts the
 * report needs. The eval never guesses a verdict: a change without a recorded
 * verdict stays "unreviewed" and is reported as such.
 *
 * Verdicts:
 *   false_correction     the change makes correct English wrong
 *   unnecessary_edit     the change keeps the meaning and the English is still
 *                        correct (e.g. "big" → "large"), so it was not needed
 *   valid                the change fixed a real error
 *   unclear              a human could not decide
 */

export const VERDICTS = ['false_correction', 'unnecessary_edit', 'valid', 'unclear'];

/** One row per change, in run order, with a blank verdict to fill in. */
export function buildWorksheet(results) {
  const rows = [];
  for (const run of results.filter((item) => item.complete)) {
    for (const [index, change] of (run.betterChanges ?? []).entries()) {
      rows.push({
        // Index included: one run can make several changes, and each verdict
        // must attach to exactly one of them.
        key: `${run.id}#${run.run}#${run.provider}#${index + 1}`,
        fixture: run.id,
        run: run.run,
        provider: run.provider,
        swap: run.swap ?? null,
        before: change.before,
        after: change.after,
        verdict: '',
        note: '',
      });
    }
  }
  return rows;
}

/** A small, readable table the reviewer can annotate in a PR comment. */
export function worksheetMarkdown(rows) {
  const lines = [
    'Fill the verdict for every row: false_correction, unnecessary_edit, valid or unclear.',
    '',
    '| Key | Fixture | Provider | Their words | Better | Verdict | Note |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    lines.push(`| ${row.key} | ${row.fixture} | ${row.provider} | ${row.before || '∅'} | ${row.after || '∅'} |  |  |`);
  }
  return lines.join('\n');
}

/**
 * Reads reviewer answers back. `answers` is `{ [key]: { verdict, note } }` or
 * an array of `{ key, verdict, note }`. Unknown verdicts are rejected so a
 * typo cannot silently vanish from the counts.
 */
export function countReview(answers) {
  const list = Array.isArray(answers) ? answers : Object.entries(answers ?? {}).map(([key, value]) => ({ key, ...value }));
  const counts = { false_correction: 0, unnecessary_edit: 0, valid: 0, unclear: 0, unreviewed: 0 };
  for (const answer of list) {
    const verdict = String(answer?.verdict ?? '').trim() || 'unreviewed';
    if (verdict === 'unreviewed') { counts.unreviewed++; continue; }
    if (!VERDICTS.includes(verdict)) throw new Error(`Unknown review verdict: ${verdict}`);
    counts[verdict]++;
  }
  return counts;
}

/** Per-provider summary of the review, with false corrections and
 * unnecessary edits kept apart. */
export function reviewByProvider(rows, answers) {
  const byKey = new Map((Array.isArray(answers) ? answers : Object.entries(answers ?? {}).map(([key, value]) => ({ key, ...value })))
    .map((answer) => [answer.key, answer]));
  const providers = {};
  for (const row of rows) {
    const bucket = (providers[row.provider] ??= { changes: 0, false_correction: 0, unnecessary_edit: 0, valid: 0, unclear: 0, unreviewed: 0 });
    bucket.changes++;
    const verdict = String(byKey.get(row.key)?.verdict ?? '').trim() || 'unreviewed';
    bucket[verdict]++;
  }
  return providers;
}
