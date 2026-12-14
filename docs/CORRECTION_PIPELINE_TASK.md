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

The fixture breakdown below gives each provider's per-fixture outcomes across
three runs. Each cell is **K / M / V / R / A / U**: kept in Better / model
proposed none / validator dropped / verifier dropped or fault / accepted but
not applied (composition) / Better unavailable. It makes model misses distinct
from pipeline losses. Counts are expected-span/run slots, not raw proposal
counts.

| Fixture | slots | Groq K/M/V/R/A/U | OpenAI K/M/V/R/A/U |
|---|---:|---|---|
| F1 | 21 | 8/0/9/0/4/0 | 12/0/0/2/7/0 |
| F2 | 30 | 25/0/0/0/5/0 | 27/0/0/2/1/0 |
| F3 | 15 | 10/0/0/0/5/0 | 12/0/0/3/0/0 |
| F4 | 9 | 4/3/0/0/2/0 | 5/4/0/0/0/0 |
| F5 | 33 | 21/2/9/0/1/0 | 25/3/4/1/0/0 |
| F6 | 27 | 19/1/4/2/1/0 | 26/0/0/0/1/0 |
| F7 | 33 | 23/0/8/2/0/0 | 25/0/5/0/3/0 |
| F8 | 18 | 18/0/0/0/0/0 | 17/0/1/0/0/0 |
| F9 | 18 | 13/0/3/2/0/0 | 13/3/2/0/0/0 |
| F10 | 15 | 15/0/0/0/0/0 | 14/0/1/0/0/0 |
| F11 | 15 | 12/3/0/0/0/0 | 12/3/0/0/0/0 |
| F12 | 21 | 18/0/2/0/1/0 | 21/0/0/0/0/0 |
| F13 | 33 | 30/0/3/0/0/0 | 33/0/0/0/0/0 |
| F14 | 18 | 18/0/0/0/0/0 | 18/0/0/0/0/0 |
| F15 | 18 | 17/0/0/1/0/0 | 15/0/3/0/0/0 |
| F16 | 18 | 10/0/3/3/2/0 | 13/0/5/0/0/0 |
| F17 | 12 | 2/0/6/3/0/1 | 2/0/4/2/3/1 |
| F18 | 21 | 8/1/8/0/4/0 | 9/0/7/1/4/0 |
| F19 | 21 | 9/0/12/0/0/0 | 15/0/3/0/3/0 |
| F20 | 18 | 15/0/3/0/0/0 | 15/0/3/0/0/0 |
| F21 | 30 | 25/0/4/0/1/0 | 22/1/7/0/0/0 |
| F22 | 36 | 27/0/8/0/1/0 | 32/0/4/0/0/0 |

The largest *general* loss families to investigate are validator rejections
(especially explanation/minimality fall-through and a week-structure guard
that mistakes malformed forms for correct ones) and overlapping accepted edits
that are then lost during composition. The F17 row also shows that the
since/duration correction is a downstream loss, not a model-proposed-none
miss. These are baseline diagnoses, not proposed changes or human verdicts.

## Results

Post-change test, real-model, suspicious-edit review, latency, and provider
results will be appended here. Until then, no human false-correction count or
provider-switch decision is claimed.
