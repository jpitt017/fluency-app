/**
 * Task 39 · B2: the report tables, split out so unit tests can exercise them
 * with synthetic runs and no provider call.
 */
import { pipelineDropReport } from './ledger.mjs';
import { PRICES_CHECKED } from './providers.mjs';
import { DATA_PROCESSING, TERMS_CHECKED, EU_NOTES } from './data-processing.mjs';

function protectedTextViolations(row) {
  return [
    ...(row.mustNotChangeChanges ?? []).map((phrase) => `CHANGED: ${phrase}`),
    ...(row.mustNotProduceChanges ?? []).map((phrase) => `MUST NOT PRODUCE: ${phrase}`),
    ...(row.protectedChanges ?? []).map((name) => `PROPER NOUN CHANGED: ${name}`),
  ];
}

function protectedTextCoverage(rows) {
  const hasCount = (row) => Number.isSafeInteger(row.protectedTextCheckCount) && row.protectedTextCheckCount >= 0;
  return rows.reduce((coverage, row) => {
    const countKnown = hasCount(row);
    const count = countKnown ? row.protectedTextCheckCount : 0;
    coverage.configured += count;
    if (row.betterAvailable === false) coverage.unobserved += count;
    else if (row.betterAvailable === true) coverage.observed += count;
    if (!countKnown || (count > 0 && typeof row.betterAvailable !== 'boolean')) coverage.unknownRuns += 1;
    return coverage;
  }, { configured: 0, observed: 0, unobserved: 0, unknownRuns: 0 });
}

function protectedTextSummary(rows) {
  const changes = [...new Set(rows.flatMap(protectedTextViolations))].map((item) => item.replaceAll('|', '/'));
  const coverage = protectedTextCoverage(rows);
  const details = [];
  if (changes.length) details.push(changes.join('; '));
  else if (coverage.observed > 0) details.push('none observed in available Better');
  if (coverage.unobserved > 0) details.push(`${coverage.unobserved} protected checks unobserved`);
  if (coverage.unknownRuns > 0) details.push(`protection metadata missing in ${coverage.unknownRuns} run(s)`);
  if (!details.length) return 'none';
  if (!changes.length && coverage.observed === 0) return `unverified (${details.join('; ')})`;
  return details.join('; ');
}

export function buildReport({ results, ledgers, skipped = [], availability = [], verifierSwap = false, runsPerFixture = 3, expectedFor = null }) {
  const lines = ['# Task 39 · cross-provider correction evaluation', ''];
  lines.push(`Runs per fixture: ${runsPerFixture}. Prices checked ${PRICES_CHECKED}; these are list prices, not billing. This eval never changes production.`);
  lines.push('');
  lines.push('## Providers');
  lines.push('');
  lines.push('| Provider | Model | Status |');
  lines.push('|---|---|---|');
  for (const item of availability) {
    const requested = [...new Set(results.map((row) => row.provider?.split('→')[0]))].includes(item.id);
    if (!requested && !skipped.some((s) => s.id === item.id)) continue;
    lines.push(`| ${item.label} | ${item.model} | ${skipped.some((s) => s.id === item.id) ? `skipped: ${skipped.find((s) => s.id === item.id).reason}` : 'ran'} |`);
  }
  lines.push('');
  // The owner's first question: does the PIPELINE drop valid corrections for
  // every provider, beginning with F17?
  // `expectedFor` lets a rebuilt report re-classify a saved ledger whose
  // evidence was stored with it; an unsaved one already carries its rows.
  const drops = pipelineDropReport(ledgers, {
    fixtureIds: [...new Set(ledgers.map((ledger) => ledger.id))],
    expectedFor: expectedFor ?? null,
  });
  lines.push('## Why a run ends with few or no corrections (diagnosis first)');
  lines.push('');
  lines.push('Every expected span, every run: `model_proposed_none` = no proposal overlapped the span; `model_proposed_no_fix` = a larger or partial proposal overlapped but did not produce an accepted correction; `validator_dropped`/`verifier_dropped` = the pipeline rejected a proposal that would fix the span; `better_unavailable` = the verifier approved that fix but no Better text could be built; `kept_elsewhere` = the verifier approved it but the fix did not land in Better.');
  lines.push('');
  lines.push('| Fixture | Provider | Runs | Kept | Model proposed none | Proposed, did not fix | Validator dropped | Verifier vetoed | Verifier fault | Better unavailable | Combined text lost it |');
  lines.push('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const fixture of drops.everyProvider) {
    for (const [provider, stats] of Object.entries(fixture.providers)) {
      lines.push(`| ${fixture.id} | ${provider} | ${stats.runs} | ${stats.kept} | ${stats.modelMisses} | ${stats.modelNoFixes ?? 0} | ${stats.drops.validator_dropped ?? 0} | ${stats.drops.verifier_dropped ?? 0} | ${stats.verifierFaults ?? 0} | ${stats.drops.better_unavailable ?? 0} | ${stats.drops.composition_failed ?? 0} |`);
    }
  }
  const pipelineFirst = drops.pipelineFirst;
  lines.push('');
  lines.push(pipelineFirst.length
    ? `**Pipeline first:** ${pipelineFirst.join(', ')} lose valid corrections to the pipeline with EVERY provider that ran. The reasons are in the table above.`
    : '**No fixture loses valid corrections to the pipeline with every provider.** Where a correction is missing, the model proposed nothing for that span in at least one provider; the per-fixture tables below show which.');
  lines.push('');
  // Per provider: errors found per fixture (≥2 of 3 runs) and in total, week grammar, tips, human-labelled protected-text violations, latency, tokens and cost.
  const providerIds = [...new Set(results.map((row) => row.provider))];
  const coverage = (rows, predicate) => {
    const byFixture = {};
    for (const row of rows) (byFixture[row.id] ??= []).push(row);
    return Object.entries(byFixture).map(([id, runs]) => {
      const complete = runs.filter((r) => r.complete);
      const passes = complete.filter(predicate).length;
      return { id, complete: complete.length, passes, total: runs.length };
    });
  };
  /*
   * A verifier that failed every call is a provider or adapter fault, not a
   * model that cannot correct. It must be named before any table, or a 400 on
   * the verifier's request reads as "this model found nothing".
   */
  const verifierFaults = [];
  for (const provider of [...new Set(results.map((row) => row.provider))]) {
    const rows = results.filter((row) => row.provider === provider && row.complete);
    if (!rows.length) continue;
    const failed = rows.filter((row) => row.verification?.failed).length;
    if (failed / rows.length < 0.5) continue;
    const reasons = [...new Set(rows.map((row) => {
      const verification = row.verification ?? {};
      const detail = verification.errorDetail ? `: ${verification.errorDetail}` : '';
      return verification.errorType ? `${verification.errorType}${detail}` : (verification.reason ?? null);
    }).filter(Boolean))];
    verifierFaults.push(`- **${provider}: the verifier failed on ${failed} of ${rows.length} runs**${reasons.length ? ` (${reasons.join(', ')})` : ''}. Those runs fell back to accepting only what the guards allow, so their recall is a floor, not a measurement of the provider.`);
  }
  if (verifierFaults.length) {
    lines.push('## Provider faults, before the numbers');
    lines.push('');
    lines.push(...verifierFaults);
    lines.push('');
  }
  lines.push('## Per provider');
  lines.push('');
  lines.push('Errors found: every expected error fixed in Better, in at least two of three complete runs. Week grammar: this week\'s own items only.');
  lines.push('Protected-text violations count observed breaches; configured checks with no Better text are unobserved, and saved rows without protection metadata are marked unknown, never clean.');
  lines.push('');
  lines.push('| Provider | Fixtures at target (all expected errors) | Expected errors found in total | Week-grammar items found | Tips found | Protected-text violations | Unobserved / unknown protected checks | Invalid/incomplete runs | Invalid JSON calls | Median call ms | p95 call ms | Median tokens in/out | Est. USD per answer | Est. USD per learner/month (30 answers) |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|');
  for (const provider of providerIds) {
    const rows = results.filter((row) => row.provider === provider);
    const complete = rows.filter((row) => row.complete);
    const allErrors = complete.reduce((acc, row) => acc + row.found.length, 0);
    const foundErrors = complete.reduce((acc, row) => acc + row.found.filter((item) => item.found).length, 0);
    const weekErrors = complete.reduce((acc, row) => acc + row.weekFound.length, 0);
    const weekFound = complete.reduce((acc, row) => acc + row.weekFound.filter((item) => item.found).length, 0);
    const tips = complete.reduce((acc, row) => acc + row.tipMatches.length, 0);
    const tipsFound = complete.reduce((acc, row) => acc + row.tipMatches.filter((item) => item.found).length, 0);
    const changed = complete.reduce((acc, row) => acc + protectedTextViolations(row).length, 0);
    const protectionCoverage = protectedTextCoverage(complete);
    const jsonFailures = complete.reduce((acc, row) => acc + (row.jsonFailures ?? 0), 0);
    const jsonCalls = complete.reduce((acc, row) => acc + (row.jsonCalls ?? 0), 0);
    const invalidRate = jsonCalls ? `${((jsonFailures / jsonCalls) * 100).toFixed(1)}%` : '—';
    const fixtures = coverage(rows, (row) => row.found.length > 0 && row.found.every((item) => item.found)).filter((item) => item.complete >= 2);
    const atTarget = fixtures.filter((item) => item.passes >= 2).length;
    // Per-call latency, so p95 means one request and not one answer.
    const latencies = complete.flatMap((row) => row.callLatencyMs ?? []).sort((a, b) => a - b);
    const median = quantile(latencies, 0.5);
    const p95 = quantile(latencies, 0.95);
    const inputs = complete.map((row) => row.inputTokens).sort((a, b) => a - b);
    const outputs = complete.map((row) => row.outputTokens).sort((a, b) => a - b);
    const costs = complete.map((row) => row.estimatedUsd).filter((value) => value != null).sort((a, b) => a - b);
    const medianCost = quantile(costs, 0.5);
    const unknownProtectionNote = protectionCoverage.unknownRuns ? `; ${protectionCoverage.unknownRuns} run(s) unknown` : '';
    lines.push(`| ${provider} | ${atTarget}/${fixtures.length} | ${foundErrors}/${allErrors} | ${weekFound}/${weekErrors} | ${tipsFound}/${tips} | ${changed} | ${protectionCoverage.unobserved}/${protectionCoverage.configured}${unknownProtectionNote} | ${rows.length - complete.length}/${rows.length} | ${jsonFailures}/${jsonCalls} (${invalidRate}) | ${fmt(median)} | ${fmt(p95)} | ${fmt(quantile(inputs, 0.5))}/${fmt(quantile(outputs, 0.5))} | ${medianCost == null ? '—' : medianCost.toFixed(6)} | ${medianCost == null ? '—' : (medianCost * 30).toFixed(3)} |`);
  }
  lines.push('');
  lines.push('## Errors found per fixture');
  lines.push('');
  const fixtureIds = [...new Set(results.map((row) => row.id))];
  lines.push(`| Fixture | ${providerIds.join(' | ')} |`);
  lines.push(`|---|${providerIds.map(() => '---').join('|')}|`);
  for (const id of fixtureIds) {
    const cells = providerIds.map((provider) => {
      const runs = results.filter((row) => row.id === id && row.provider === provider);
      const complete = runs.filter((row) => row.complete);
      if (!complete.length) return 'incomplete';
      const found = complete.map((row) => `${row.found.filter((item) => item.found).length}/${row.found.length}`);
      return `${found.join(' · ')}${complete.length >= 2 ? ` → ${complete.filter((row) => row.found.every((item) => item.found)).length >= 2 ? 'pass' : 'below target'}` : ''}`;
    });
    lines.push(`| ${id} | ${cells.join(' | ')} |`);
  }
  lines.push('');
  lines.push('## Human-labelled protected text');
  lines.push('');
  lines.push('A row is flagged when a must-not-change phrase disappears, a must-not-produce phrase appears, or a protected proper name changes.');
  lines.push('');
  lines.push(`| Fixture | ${providerIds.join(' | ')} |`);
  lines.push(`|---|${providerIds.map(() => '---').join('|')}|`);
  for (const id of fixtureIds) {
    const cells = providerIds.map((provider) => {
      const runs = results.filter((row) => row.id === id && row.provider === provider && row.complete);
      if (!runs.length) return 'incomplete';
      return protectedTextSummary(runs);
    });
    lines.push(`| ${id} | ${cells.join(' | ')} |`);
  }
  lines.push('');
  lines.push('## Every change in Better, for manual review');
  lines.push('');
  lines.push('False corrections and unnecessary edits can only be judged by a human; this section is the list to review. An edit that is not in the fixture\'s expected spans is a *candidate*, not a confirmed false correction.');
  lines.push('');
  for (const row of results.filter((item) => item.complete)) {
    lines.push(`### ${row.id} ${row.provider} run ${row.run}${row.swap ? ' (verifier swap)' : ''}`);
    lines.push('');
    if (!row.betterAvailable) lines.push('- Better unavailable');
    for (const change of row.betterChanges ?? []) lines.push(`- ${change.before || '∅'} → ${change.after || '∅'}`);
    const outside = row.possibleFalseCorrectionsForReview ?? [];
    if (outside.length) lines.push(`- outside expected spans (review): ${outside.map((e) => `${e.before || '∅'} → ${e.after || '∅'}`).join('; ')}`);
    lines.push('');
  }
  if (verifierSwap) {
    lines.push('## Verifier swap');
    lines.push('');
    lines.push('| Pair | Expected errors found | Protected-text violations | Verifier failed | Median answer ms | Est. USD per answer |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    for (const pair of [...new Set(results.filter((row) => row.swap).map((row) => row.swap))]) {
      const rows = results.filter((row) => row.swap === pair && row.complete);
      const errors = rows.reduce((acc, row) => acc + row.found.length, 0);
      const found = rows.reduce((acc, row) => acc + row.found.filter((item) => item.found).length, 0);
      const changed = rows.reduce((acc, row) => acc + protectedTextViolations(row).length, 0);
      const failed = rows.filter((row) => row.verification?.failed).length;
      const medianMs = quantile(rows.map((row) => row.latencyMs).sort((a, b) => a - b), 0.5);
      const costs = rows.map((row) => row.estimatedUsd).filter((value) => value != null).sort((a, b) => a - b);
      const medianCost = quantile(costs, 0.5);
      lines.push(`| ${pair} | ${found}/${errors} | ${changed} | ${failed}/${rows.length} | ${fmt(medianMs)} | ${medianCost == null ? '—' : medianCost.toFixed(6)} |`);
    }
    lines.push('');
  }
  lines.push('## Recommendation');
  lines.push('');
  lines.push(recommendation(results, providerIds));
  lines.push('');
  lines.push('## Data processing terms that matter for GDPR');
  lines.push('');
  lines.push(`Summaries checked ${TERMS_CHECKED}. The linked page is the source of truth; re-read it before any switch.`);
  lines.push('');
  lines.push('| Provider | Where inference runs | DPA | Retention / training | Links |');
  lines.push('|---|---|---|---|---|');
  for (const [id, row] of Object.entries(DATA_PROCESSING)) {
    if (!providerIds.some((provider) => provider.split('→')[0] === id) && !skipped.some((item) => item.id === id)) continue;
    lines.push(`| ${row.provider} | ${row.regions} | ${row.dpa} | ${row.retention} | ${row.links.map((link) => `<${link}>`).join(' ')} |`);
  }
  lines.push('');
  for (const note of EU_NOTES) lines.push(`- ${note}`);
  lines.push('');
  lines.push('## Data');
  lines.push('');
  lines.push('`results.json` has every run: proposed/kept/dropped counts and reasons, verifier verdicts by id, latency, tokens, cost and the review list above. `ledgers` summarise where each expected span was lost.');
  return { markdown: `${lines.join('\n')}\n`, pipelineFirst };
}

/**
 * C1: fully observed zero protected-text violations first, then recall, cost and latency.
 * This is a recommendation only — the switch is a separate task.
 */
export function recommendation(results, providerIds) {
  const scoreboard = providerIds.map((provider) => {
    const rows = results.filter((row) => row.provider === provider && row.complete);
    const errors = rows.reduce((acc, row) => acc + row.found.length, 0);
    const found = rows.reduce((acc, row) => acc + row.found.filter((item) => item.found).length, 0);
    const changed = rows.reduce((acc, row) => acc + protectedTextViolations(row).length, 0);
    const protectionCoverage = protectedTextCoverage(rows);
    const falseCorrections = rows.reduce((acc, row) => acc + (row.possibleFalseCorrectionsForReview?.length ?? 0), 0);
    const costs = rows.map((row) => row.estimatedUsd).filter((value) => value != null).sort((a, b) => a - b);
    const latencies = rows.map((row) => row.latencyMs).sort((a, b) => a - b);
    return {
      provider,
      recall: errors ? found / errors : 0,
      changed,
      protectedChecks: protectionCoverage.configured,
      unobservedProtectedChecks: protectionCoverage.unobserved,
      unknownProtectedRuns: protectionCoverage.unknownRuns,
      falseCorrections,
      medianCost: quantile(costs, 0.5),
      medianLatency: quantile(latencies, 0.5),
      complete: rows.length,
    };
  }).filter((row) => row.complete > 0).sort((a, b) => {
    // Fully observed, zero-violation results first; unknown coverage is not clean.
    const safetyRank = (row) => row.changed > 0 ? 2 : (row.unobservedProtectedChecks > 0 || row.unknownProtectedRuns > 0 ? 1 : 0);
    if (safetyRank(a) !== safetyRank(b)) return safetyRank(a) - safetyRank(b);
    if (b.recall !== a.recall) return b.recall - a.recall;
    if ((a.medianCost ?? Infinity) !== (b.medianCost ?? Infinity)) return (a.medianCost ?? Infinity) - (b.medianCost ?? Infinity);
    return (a.medianLatency ?? Infinity) - (b.medianLatency ?? Infinity);
  });
  const lines = [];
  lines.push('Order: fully observed results with zero human-labelled protected-text violations first, then recall, cost and latency. Unobserved checks and legacy rows with unknown protection metadata cannot establish a clean result.');
  lines.push('');
  lines.push('| Rank | Provider | Recall | Protected-text violations | Unobserved protected checks | Unknown protection runs | Outside-span edits to review | Median USD/answer | Median answer ms | Runs |');
  lines.push('|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  scoreboard.forEach((row, index) => {
    lines.push(`| ${index + 1} | ${row.provider} | ${(row.recall * 100).toFixed(1)}% | ${row.changed} | ${row.unobservedProtectedChecks}/${row.protectedChecks} | ${row.unknownProtectedRuns} | ${row.falseCorrections} | ${row.medianCost == null ? '—' : row.medianCost.toFixed(6)} | ${row.medianLatency == null ? '—' : Math.round(row.medianLatency)} | ${row.complete} |`);
  });
  const best = scoreboard[0];
  lines.push('');
  if (!best) lines.push('No complete runs, so no recommendation.');
  else if (best.changed > 0) lines.push(`**Recommendation:** ${best.provider} has the best recall, but it violated human-labelled protected text; do not switch until the verifier and guards hold protected-text violations to zero.`);
  else if (best.unobservedProtectedChecks > 0) lines.push(`**Recommendation:** ${best.provider} has no observed protected-text violations, but ${best.unobservedProtectedChecks} of ${best.protectedChecks} configured checks were unobserved because Better was unavailable${best.unknownProtectedRuns ? ` and ${best.unknownProtectedRuns} run(s) have unknown protection metadata` : ''}; this is not evidence of zero false corrections, so do not switch.`);
  else if (best.unknownProtectedRuns > 0) lines.push(`**Recommendation:** ${best.provider} has no observed protected-text violations, but protection metadata is missing on ${best.unknownProtectedRuns} complete run(s); this is not evidence of zero false corrections, so do not switch.`);
  else lines.push(`**Recommendation:** ${best.provider} — best recall with zero human-labelled protected-text violations and all configured checks observed, then cost, then latency. Outside-span edits are listed above and need a human decision; this task does not switch production.`);
  return lines.join('\n');
}

function quantile(sorted, q) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function fmt(value) {
  return value == null ? '—' : String(Math.round(value));
}
