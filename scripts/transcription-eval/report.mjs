/**
 * Task 46 · item 4: pure aggregation of the transcription calls. No I/O.
 */
import { summarise, VERDICTS } from './score.mjs';

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * One setting's calls → per-run totals, mean, worst run, time and cost.
 * A run counts only if every script was transcribed in it (a failed call is
 * reported in `failures`, not scored as a lost error).
 */
export function aggregate(calls, scripts, durations, secondsPerMonth) {
  const runIds = [...new Set(calls.map((c) => c.run))].sort((a, b) => a - b);
  const perRun = [];
  for (const run of runIds) {
    const mine = calls.filter((c) => c.run === run);
    if (scripts.some((s) => !mine.find((c) => c.script === s.id && !c.error))) continue;
    perRun.push({ run, ...summarise(mine.map((c) => c.score)) });
  }
  const keys = [...VERDICTS, 'wer'];
  const mean = perRun.length ? Object.fromEntries(keys.map((k) => [k, perRun.reduce((sum, r) => sum + r[k], 0) / perRun.length])) : Object.fromEntries(keys.map((k) => [k, null]));
  const worst = perRun.length ? [...perRun].sort((a, b) => a.kept - b.kept || b.wer - a.wer)[0] : null;
  const worstOf = perRun.length
    ? { kept: Math.min(...perRun.map((r) => r.kept)), fixed: Math.max(...perRun.map((r) => r.fixed)), misheard: Math.max(...perRun.map((r) => r.misheard)), changed: Math.max(...perRun.map((r) => r.changed)), wer: Math.max(...perRun.map((r) => r.wer)) }
    : { kept: null, fixed: null, misheard: null, changed: null, wer: null };
  const ok = calls.filter((c) => !c.error);
  const ms = ok.map((c) => c.ms).filter((v) => Number.isFinite(v));
  const costed = ok.filter((c) => c.cost != null && durations[c.script]);
  const spent = costed.reduce((sum, c) => sum + c.cost, 0);
  const seconds = costed.reduce((sum, c) => sum + durations[c.script], 0);
  return {
    perRun,
    mean,
    worst,
    worstOf,
    medianMs: median(ms),
    maxMs: ms.length ? Math.max(...ms) : null,
    failures: calls.length - ok.length,
    costPerAudioSecond: seconds ? spent / seconds : null,
    costPerLearnerMonth: seconds ? (spent / seconds) * secondsPerMonth : null,
  };
}

/** "kept×3", or "kept×2, misheard×1"; failed calls show as "failed×n". */
export function perErrorCell(calls, errorId) {
  if (!calls.length) return '—';
  const counts = new Map();
  for (const call of calls) {
    const verdict = call.error ? 'failed' : call.score.errors.find((e) => e.id === errorId)?.verdict ?? '?';
    counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
  }
  const order = [...VERDICTS, 'failed', '?'];
  return [...counts.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([v, n]) => `${v}×${n}`).join(', ');
}
