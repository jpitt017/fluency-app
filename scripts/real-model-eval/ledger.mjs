/**
 * Task 39 · Diagnosis: why did a run end with few or no corrections?
 *
 * The 13 Dec eval could say "0 of 4 found" but not where the error went. This
 * module answers the owner's question for every provider and every fixture:
 *
 *   model_proposed_none   no proposal overlapped this expected span
 *   model_proposed_no_fix an overlapping proposal did not make an accepted fix
 *   validator_dropped     the shared quality gate rejected a proposal that fixes it
 *   verifier_dropped      the independent verifier vetoed a fix
 *   verifier_fault        the verifier could not judge the edit (unanchored, or errored
 *                         twice with the edit not kept), so it was not applied
 *   better_unavailable    Better could not be built after verification
 *   kept_elsewhere        the accepted fix was lost during Better composition
 *   kept                  the span is corrected in Better
 *
 * It works on fixtures only: `expected`, `rejected` reasons and verifier
 * decisions are compared by normalised span, never by learner identity, and no
 * learner text is stored in the ledger.
 */

import { containsPhrase, normalize as normalizeExpectedPhrase } from './matcher.mjs';

const normalize = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Loose span match: one span contains the other, or they share the changed words. */
export function spansMatch(a, b) {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.includes(right) || right.includes(left)) return true;
  const words = (text) => new Set(text.match(/[a-z]+(?:'[a-z]+)?/g) ?? []);
  const lw = words(left);
  const rw = words(right);
  if (!lw.size || !rw.size) return false;
  const shared = [...lw].filter((word) => rw.has(word)).length;
  return shared / Math.max(lw.size, rw.size) >= 0.6;
}

/**
 * `keepKnown` answers "is this expected error fixed in Better?" for the
 * caller — the eval already has that answer from the matcher, and absence of
 * the wrong span alone cannot prove a deletion was repaired.
 */
/**
 * Classify one expected error for one run.
 *
 * `evidence` comes from the pipeline, never from the expectation:
 *   proposed       raw model proposals (before sanitising)
 *   rejected       [{ reason, original }] from the shared quality gate
 *   verification   { accepted, decisions, counts }
 *   better         the final Better text ('' / null when unavailable)
 *   betterAvailable boolean
 *
 * "kept" is decided by the eval matcher, which already compares Better text;
 * this function explains the model, validator, verifier and composition outcomes.
 */
function replaceWords(container, needle, replacement) {
  const source = normalizeExpectedPhrase(container).split(' ').filter(Boolean);
  const target = normalizeExpectedPhrase(needle).split(' ').filter(Boolean);
  const result = normalizeExpectedPhrase(replacement).split(' ').filter(Boolean);
  if (!source.length || !target.length || !result.length || target.length > source.length) return '';
  for (let start = 0; start <= source.length - target.length; start++) {
    if (!target.every((word, index) => source[start + index] === word)) continue;
    return [...source.slice(0, start), ...result, ...source.slice(start + target.length)].join(' ');
  }
  return '';
}

function correctedExpectedSpan(error, proposal) {
  const wrong = error?.wrong ?? error;
  const original = proposal?.original;
  const corrected = proposal?.corrected_sentence;
  if (!normalize(wrong) || !normalize(original) || !normalize(corrected)) return '';
  // A larger proposal already includes the full expected span; judge its target
  // directly. If it edits only a subspan, splice the proposal into the expected
  // source span so an omitted subject/context is not mistaken for a half-fix.
  if (containsPhrase(original, wrong)) return String(corrected);
  return replaceWords(wrong, original, corrected);
}

function fixesExpectedSpan(error, proposal) {
  const wrong = error?.wrong ?? error;
  const original = proposal?.original;
  const accepted = (Array.isArray(error?.accepted) ? error.accepted : []).filter(Boolean);
  if (!normalize(wrong) || !normalize(original)) return false;
  // Older callers without accepted forms retain the legacy overlap diagnostic.
  if (!accepted.length) return spansMatch(original, wrong);
  const repaired = correctedExpectedSpan(error, proposal);
  if (!repaired) return false;
  // A proposal is a fix only when the expected wrong form is gone and one of
  // the fixture's accepted target forms is actually present. Mere word overlap
  // made edits such as "is run" → "is to run" look like a fix for "run half
  // marathon".
  return !containsPhrase(repaired, wrong) && accepted.some(form => containsPhrase(repaired, form));
}

export function classifyOutcome({ error, evidence, keepKnown = false }) {
  const wrong = error?.wrong ?? String(error ?? '');
  const betterAvailable = Boolean(evidence?.betterAvailable);
  // The caller's matcher result is authoritative for "kept": a deleted span
  // ("more nicer" → "nicer") is absent from any text, so absence alone is not
  // proof that the error was repaired.
  if (betterAvailable && keepKnown) return 'kept';

  const proposals = (Array.isArray(evidence?.proposed) ? evidence.proposed : [])
    .filter((item) => spansMatch(item?.original, wrong));
  if (!proposals.length) return 'model_proposed_none';
  const fixingProposals = proposals.filter(proposal => fixesExpectedSpan(error, proposal));
  if (!fixingProposals.length) return 'model_proposed_no_fix';

  const verification = evidence?.verification;
  const acceptedForSpan = (Array.isArray(verification?.accepted) ? verification.accepted : [])
    .filter(item => fixesExpectedSpan(error, item));
  if (acceptedForSpan.length) {
    // The verifier approved an edit that matches an accepted target; a miss is
    // a Better composition/application loss, not a validator or model miss.
    return betterAvailable ? 'kept_elsewhere' : 'better_unavailable';
  }

  // A raw proposal for this expected fix was rejected by the shared quality
  // gate. Match the rejection back to a correcting proposal, rather than
  // counting a nearby rejection for a different change in the same sentence.
  const rejected = Array.isArray(evidence?.rejected) ? evidence.rejected : [];
  const rejectedFix = rejected.some(item => spansMatch(item?.original, wrong)
    && fixingProposals.some(proposal => spansMatch(proposal?.original, item?.original)));
  if (rejectedFix) return 'validator_dropped';

  /*
   * A verifier that errored (400/404/5xx) never gave a verdict. Since Task 43
   * it is retried once and then keeps every guarded edit, so an edit lost
   * here was one it could not anchor. Either way it is a fault, not the
   * verifier's judgement.
   */
  if (verification?.failed) return 'verifier_fault';
  return 'verifier_dropped';
}

/** Per-run ledger: one row per expected error, plus a grouped summary. */
export function runLedger({ id, run, provider, expected, evidence, keptWs = [] }) {
  const keptSpans = (Array.isArray(keptWs) ? keptWs : []).map(normalize);
  const rows = (Array.isArray(expected) ? expected : []).map((error) => ({
    id,
    run,
    provider,
    wrong: error?.wrong ?? String(error ?? ''),
    outcome: classifyOutcome({
      error,
      evidence,
      keepKnown: keptSpans.includes(normalize(error?.wrong ?? String(error ?? ''))),
    }),
  }));
  return {
    id,
    run,
    provider,
    rows,
    summary: rows.reduce((acc, row) => ((acc[row.outcome] = (acc[row.outcome] ?? 0) + 1), acc), {}),
    // Kept with the ledger so a saved results file can be re-classified by a
    // later report: without it, a summary written by older code is frozen and
    // a rebuild would repeat its mistake.
    evidence,
    keptWs,
  };
}

/**
 * The question the owner asked first: does the PIPELINE drop valid F17 (or
 * any fixture's) corrections for every provider? A fixture/provider pair
 * counts when at least one of its three runs lost a valid correction to a
 * guard or the verifier rather than to the model.
 */

/**
 * Re-classifies a SAVED ledger whose evidence was stored with it, so a report
 * rebuilt by later code does not repeat an older classification. Saved rows
 * also carry their expected spans, which is what reclassification needs.
 */
export function reclassifySavedLedger(ledger, expected = []) {
  if (Array.isArray(ledger?.rows)) return ledger.rows;
  if (!ledger?.evidence || !expected.length) return null;
  return runLedger({
    id: ledger.id, run: ledger.run, provider: ledger.provider,
    expected, evidence: ledger.evidence, keptWs: ledger.keptWs ?? [],
  }).rows;
}

export function pipelineDropReport(ledgers, { fixtureIds = [], expectedFor = null } = {}) {
  const byFixture = {};
  for (const ledger of ledgers) {
    const bucket = (byFixture[ledger.id] ??= { providers: {} });
    const provider = (bucket.providers[ledger.provider] ??= { runs: 0, drops: {}, kept: 0, modelMisses: 0, modelNoFixes: 0, verifierFaults: 0 });
    provider.runs++;
    // A saved results file may lack rows. Re-classify when its evidence and
    // expected spans were stored; otherwise fold its summary in rather than
    // throwing, so rebuilding a report from an artifact still works.
    const rows = reclassifySavedLedger(ledger, expectedFor?.(ledger) ?? []) ?? ledger.rows;
    if (!Array.isArray(rows)) {
      for (const [outcome, count] of Object.entries(ledger.summary ?? {})) {
        if (outcome === 'kept') provider.kept += count;
        else if (outcome === 'model_proposed_none') provider.modelMisses += count;
        else if (outcome === 'model_proposed_no_fix') provider.modelNoFixes += count;
        else if (outcome === 'verifier_fault') provider.verifierFaults += count;
        else {
          const field = outcome === 'kept_elsewhere' ? 'composition_failed' : outcome;
          provider.drops[field] = (provider.drops[field] ?? 0) + count;
        }
      }
      continue;
    }
    for (const row of rows) {
      if (row.outcome === 'kept') provider.kept++;
      else if (row.outcome === 'model_proposed_none') provider.modelMisses++;
      else if (row.outcome === 'model_proposed_no_fix') provider.modelNoFixes++;
      else if (row.outcome === 'verifier_fault') provider.verifierFaults++;
      else {
        const field = row.outcome === 'kept_elsewhere' ? 'composition_failed' : row.outcome;
        provider.drops[field] = (provider.drops[field] ?? 0) + 1;
      }
    }
  }
  const fixtures = fixtureIds.length ? fixtureIds : Object.keys(byFixture);
  const everyProvider = fixtures.map((id) => {
    const bucket = byFixture[id];
    if (!bucket) return { id, everyProviderDrops: false, providersWithDrops: [], providers: {} };
    const ids = Object.keys(bucket.providers);
    const withDrops = ids.filter((provider) => Object.values(bucket.providers[provider].drops).some((count) => count > 0));
    return {
      id,
      everyProviderDrops: ids.length > 0 && withDrops.length === ids.length,
      providersWithDrops: withDrops.sort(),
      providers: bucket.providers,
    };
  });
  return { fixtureIds: fixtures, everyProvider, pipelineFirst: everyProvider.filter((item) => item.everyProviderDrops).map((item) => item.id) };
}
