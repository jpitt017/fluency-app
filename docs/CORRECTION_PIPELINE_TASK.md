# Correction-pipeline evaluation and implementation

**Status: draft / in progress.** This report keeps the task checklist and the
before/after evidence together. No production provider has been changed.

## Acceptance checklist

- [ ] **A1 — Baseline:** compare model proposals with each pipeline outcome for
  F1–F22, for Groq `openai/gpt-oss-120b` and OpenAI `gpt-4.1-mini`; publish the
  before/after loss tables.
- [ ] **A2 — General losses:** fix the largest safe, general validator,
  verifier, and Better-application losses; add regression tests.
- [ ] **A3 — Protected spans:** reject split edits that change protected correct
  text, using source offsets; pin both a full-span and split-span regression.
- [ ] **A4 — Recall and safety:** use the Task 39 real-model harness; assess
  Groq’s F17–F22 goal (at least 38/46, total at least 420/507 in at least two
  of three runs), with zero must-not-change edits and no new false corrections.
- [ ] **B — Review:** print each requested suspicious change as a complete
  sentence before → after; classify it as correct, unnecessary, or false; fix
  false changes generally. Treat the F1 first-conditional sentence as
  must-not-change.
- [ ] **C — Latency:** profile every model call, apply only safe parallelism,
  skipping, caching, or progress messaging, and report whole-answer median and
  p95 before/after for Groq and OpenAI.
- [ ] **D — Provider decision:** rerun the evaluation and verifier swap. Switch
  only if the stated recall, zero-false, and under-eight-second criteria pass;
  otherwise retain Groq. If switching, add env-configured OpenAI correction and
  verifier support with Groq fallback, include the requested privacy wording,
  and tell the owner to add `OPENAI_API_KEY` in Vercel. Never add a secret.
- [ ] Update from `main`, wait for green CI, confirm Better has no false or
  must-not-change edits, and merge with a merge commit only if all conditions
  pass.

## Baseline source and reconciliation

Baseline evidence is Task 39 workflow run
[49353088529](https://github.com/jpitt017/fluency-app/actions/runs/49353088529),
recovered as `/tmp/task39-base-results.json` (525 answer rows, 449 fixture
ledgers). The artifact download itself failed; its compressed diagnostics were
recovered from the run's PR comments and decoded. The totals below reclassify
the saved per-run evidence with the current ledger and fixture expectations.

The F1–F22 scope has 160 expected correction spans across 22 fixtures and three
runs: 480 expected-span/run slots per provider. Task 39's published 507 total
also includes T1–T3 (nine additional expected spans × three runs); the
published full-benchmark totals (Groq 363/507, OpenAI 397/507) therefore agree
with this F-only slice (Groq 347/480, OpenAI 383/480) plus those speaking-turn
fixtures. These baseline counts are not human false-correction verdicts.

### A1 — pipeline outcome totals before changes

| Expected-span outcome across F1–F22 (480 slots) | Groq | OpenAI |
|---|---:|---:|
| Kept in Better | 347 | 383 |
| Model proposed none | 10 | 14 |
| Validator dropped | 82 | 49 |
| Verifier dropped | 13 | 11 |
| Verifier/provider fault | 0 | 0 |
| Accepted but not present in Better (composition/apply loss) | 27 | 22 |
| Better unavailable | 1 | 1 |
| **Total** | **480** | **480** |

The strongest general loss candidates are validator drops (`unexplained_change`
and incorrect `week_structure_correct` classification among them), followed by
overlapping-edit composition losses. Counts above are expected-span outcomes,
not raw correction proposals; proposal counts and row-level attribution will be
reported separately below once the post-change evaluation is complete.

## Results

Post-change test, real-model, suspicious-edit review, latency, and provider
results will be appended here. Until then, no human false-correction count or
provider-switch decision is claimed.
