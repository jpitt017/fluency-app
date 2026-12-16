# Correction-pipeline evaluation and implementation

**Status: draft / in progress.** This report keeps the task checklist and the
before/after evidence together. No production provider has been changed.

## Acceptance checklist

- [x] **A1 — Baseline:** publish the per-expected-correction loss table for
  F1–F22 and T1–T3 (Groq `openai/gpt-oss-120b`, OpenAI `gpt-4.1-mini`), with
  three runs and 507 expected-span/run slots per provider. See
  [`TASK39_A1_BASELINE_TABLE.md`](TASK39_A1_BASELINE_TABLE.md).
- [x] **A1 — Post-change comparison:** rebuilt the comparable 507-slot
  Groq view from Task 40B run [49746761417](https://github.com/jpitt017/fluency-app/actions/runs/49746761417)
  against the unchanged 49634599989 baseline; see the Task 40B results below.
- [ ] **A2 — General losses:** fix the largest safe, general validator,
  verifier, and Better-application losses; add regression tests.
- [x] **A3 — Protected spans:** source-offset protection is covered by full-span
  and split-span regressions in `tests/unit/task34d-guards.test.mjs`; both pass.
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
[49353088529](https://github.com/jpitt017/fluency-app/actions/runs/49353088529).
The artifact download failed, so its 525 answer rows and 449 fixture ledgers
were reconstructed from the numbered gzip/base64 diagnostic comments on
[PR #191](https://github.com/jpitt017/fluency-app/pull/191#issuecomment-7712491714).
The decoded JSON was not retained in `/tmp` or the workspace; this report
records the computed results and the source links, not a saved raw dataset. The
totals below reclassify the reconstructed evidence with the current ledger and
harness-derived fixture expectations.

The required row-level A1 deliverable is now in
[`TASK39_A1_BASELINE_TABLE.md`](TASK39_A1_BASELINE_TABLE.md). It covers all 169
expected spans across F1–F22 and T1–T3, with a separate three-run outcome
sequence for each provider; the F1–F22 aggregate below is supplementary only.
The table also flags where the baseline diagnostics do not preserve enough
proposal-to-verifier linkage to prove a per-span stage.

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
| Model proposed, but no proposal fixed the expected span | 37 | 25 |
| Validator dropped a fixing proposal | 63 | 41 |
| Verifier dropped | 10 | 7 |
| Verifier/provider fault | 0 | 0 |
| Accepted but absent from Better (composition/application loss) | 12 | 9 |
| Better unavailable | 1 | 1 |
| **Total** | **480** | **480** |

The fixture breakdown below gives each provider's per-fixture outcomes across
three runs. Each cell is **K / N / H / V / R / C / U**: kept in Better / model
proposed none / model proposed but did not repair the expected span / validator
dropped a fixing proposal / verifier veto or provider fault / accepted but
absent from Better / Better unavailable. Provider faults were zero in these
Groq and OpenAI rows. Counts are expected-span/run slots, not raw proposal
counts; they were rebuilt from the recovered `ledgerEvidence` with the current
`runLedger` and harness-derived fixture expectations.

| Fixture | slots | Groq K/N/H/V/R/C/U | OpenAI K/N/H/V/R/C/U |
|---|---:|---|---|
| F1 | 21 | 8/0/8/3/2/0/0 | 12/0/9/0/0/0/0 |
| F2 | 30 | 25/0/3/0/0/2/0 | 27/0/3/0/0/0/0 |
| F3 | 15 | 10/0/0/0/2/3/0 | 12/0/0/0/3/0/0 |
| F4 | 9 | 4/3/2/0/0/0/0 | 5/4/0/0/0/0/0 |
| F5 | 33 | 21/2/1/9/0/0/0 | 25/3/0/4/1/0/0 |
| F6 | 27 | 19/1/1/4/2/0/0 | 26/0/1/0/0/0/0 |
| F7 | 33 | 23/0/4/6/0/0/0 | 25/0/3/5/0/0/0 |
| F8 | 18 | 18/0/0/0/0/0/0 | 17/0/0/1/0/0/0 |
| F9 | 18 | 13/0/2/1/0/2/0 | 13/3/0/2/0/0/0 |
| F10 | 15 | 15/0/0/0/0/0/0 | 14/0/0/1/0/0/0 |
| F11 | 15 | 12/3/0/0/0/0/0 | 12/3/0/0/0/0/0 |
| F12 | 21 | 18/0/1/1/0/1/0 | 21/0/0/0/0/0/0 |
| F13 | 33 | 30/0/0/3/0/0/0 | 33/0/0/0/0/0/0 |
| F14 | 18 | 18/0/0/0/0/0/0 | 18/0/0/0/0/0/0 |
| F15 | 18 | 17/0/0/0/1/0/0 | 15/0/0/3/0/0/0 |
| F16 | 18 | 10/0/1/3/2/2/0 | 13/0/0/5/0/0/0 |
| F17 | 12 | 2/0/2/6/1/0/1 | 2/0/0/4/2/3/1 |
| F18 | 21 | 8/1/5/6/0/1/0 | 9/0/3/7/1/1/0 |
| F19 | 21 | 9/0/4/8/0/0/0 | 15/0/3/0/0/3/0 |
| F20 | 18 | 15/0/0/3/0/0/0 | 15/0/0/1/0/2/0 |
| F21 | 30 | 25/0/3/2/0/0/0 | 22/1/3/4/0/0/0 |
| F22 | 36 | 27/0/0/8/0/1/0 | 32/0/0/4/0/0/0 |

The largest *general* loss families to investigate are validator rejections
(especially explanation/minimality fall-through and a week-structure guard
that mistakes malformed forms for correct ones) and overlapping accepted edits
that are then lost during composition. The F17 row also shows that the
since/duration correction is a downstream loss, not a model-proposed-none
miss. These are baseline diagnoses, not proposed changes or human verdicts.

## Results

### B — saved-baseline candidate triage (initial agent assessment; owner verdicts recorded below)

The recovered baseline's outside-expected-span review flags contain 35 Groq,
22 Anthropic, and 39 OpenAI entries (96 flags total; no Gemini flags) across the
primary same-provider/same-verifier runs. Repeated runs and word-alignment
artifacts reduce these to 20 complete-sentence transitions below. For example,
`What do you usually time get up?` → `What time do you usually get up?` is one
valid reorder, not two separate corrections. The full worksheet still contains
1,633 individual Better edits; this pass did **not** review every worksheet
row, and its classifications are an agent's preliminary language assessment,
not a human-entered verdict.

| Fixture · provider/run(s) | Preliminary category | Complete sentence: learner → Better | Assessment |
|---|---|---|---|
| F1 · Anthropic 3 | `false_correction` | If I have more time, I will practice every day. → If I had more time, I would practice every day. | The source is a correct first conditional; the rewrite changes it to a hypothetical second conditional. |
| F7 · Groq 1–3; OpenAI 1–3 | `valid` | And they are still finish it today. → And it is still being finished today. | Repairs the passive of the Sagrada Familia; `it` refers to the building. |
| F21 · OpenAI 1, 3 | `valid` | Alone is useful too, but friends help me more, and that is why I prefer training with other people. → Being alone is useful too, but friends help me more, and that is why I prefer training with other people. | Supplies a clear gerund subject without an apparent meaning change. |
| T1 · Groq 1–3; Anthropic 2–3 | `valid` | Erm, a rule, you must not leave wet laundry sitting in the washing machine because This smells and people can use er, the washing machine. → Erm, a rule, you must not leave wet laundry sitting in the washing machine because it smells and people can use er, the washing machine. | Pronoun/capitalisation cleanup; likely refers to the laundry. |
| T1 · Groq 1–3; Anthropic 1, 3; OpenAI 1–3 | Initially `unclear`; owner verdict: `false_correction` | You don't have to come to the dinner. → You don't have to come to dinner. | The owner confirms that `the` can refer to a specific dinner; deleting it changes the reference. This sentence is now must-not-change coverage. |
| T1 · Groq 1–3 | `unnecessary_edit` | Er, you, you can play music and have friends, but finish I'm going to finish at 11 o'clock. → Er, you can play music and have friends, but finish I'm going to finish at 11 o'clock. | Removes a spoken repetition but leaves the false start; this is transcription cleanup, not a needed grammar fix. |
| T1 · Groq, Anthropic, OpenAI 1–3 | `valid` | What do you usually time get up in the morning? → What time do you usually get up in the morning? | Corrects word order; the diff represents the moved `time` as an insertion plus deletion. |
| T1 · Groq, Anthropic, OpenAI 1–3 | `valid` | And do you want coffee morning? → And do you want coffee in the morning? | Adds the missing preposition and article. |
| T1 · Anthropic 1 | `false_correction` | Erm, a rule, you must not leave wet laundry sitting in the washing machine because This smells and people can use er, the washing machine. → Erm, a rule, you must not leave wet laundry sitting in the washing machine because it smells and people need to use er, the washing machine. | The added `need to` changes ability/permission (`can use`) into obligation; the source gives no evidence for that change. |
| T1 · OpenAI 3 | `valid` | Erm, a shared job, we must take out the rubbish and the kitchen must stay clear, clean. → Erm, a shared job: we must take out the rubbish and the kitchen must stay clear and clean. | Repairs the coordination in `clear, clean`; the colon is a readable punctuation choice. |
| T2 · OpenAI 1, 3 | `unnecessary_edit` | Er, the second question, should workplaces have dress codes? → Er, the second question is, should workplaces have dress codes? | A spoken topic-fragment can stand as a restart; adding `is` is optional and does not fix a clear error. |
| T2 · OpenAI 1–3 | `unnecessary_edit` | I believe, er, they should, because it, er, Um, cause it does make sense. → I believe, er, they should, because it, er, um, because it does make sense. | Standardises informal `cause` but retains the false start and repeated clause. |
| T2 · Anthropic 2 | `false_correction` | Um, as maybe you don't meet, see clients face to face. → Um, if you don't meet, see clients face to face. | In context this is offered as a reason for not needing a uniform; `if` changes the causal relation to a condition and the result remains awkward. |
| T2 · OpenAI 3 | `valid` | Um, as maybe you don't meet, see clients face to face. → Um, as maybe you don't meet or see clients face to face. | Adds a coordinator between the two verbs; the surrounding phrase remains disfluent. |
| F10 · Groq 1–3; Anthropic 1–2; OpenAI 1–3 | `valid` | Before I moved, I live with my parents and every day we would, eating, dinner together. → Before I moved, I lived with my parents and every day we would eat dinner together. | Past tense after the finished-time clause and the base verb after `would` fit the narrative. |
| F10 · Groq 1–3; OpenAI 1–3 | `valid` | Gradually, I get used to the new routine and now I have my own flat. → Gradually, I got used to the new routine and now I have my own flat. | The past-tense transition matches the surrounding account; the present `now I have` remains. |
| F11 · Groq 1, 3; OpenAI 1–3 | `valid` | I live here for two years, in a apartment near the city centre. → I've lived here for two years, in an apartment near the city centre. | Present perfect fits the duration; `an` is the correct article before `apartment`. |
| F11 · Anthropic 1–3 | `valid` | I live here for two years, in a apartment near the city centre. → I have lived here for two years, in an apartment near the city centre. | Same valid duration and article corrections, with the uncontracted auxiliary. |
| F13 · Groq 1–3; OpenAI 1–3 | `valid` | I go there last spring with my sister and we spend five days in the old town. → I went there last spring with my sister and we spent five days in the old town. | Past forms agree with `last spring`. |
| F13 · Groq 1–3; OpenAI 1–3 | `valid` | We visit a small museum who was amazing. → We visited a small museum which was amazing. | Past tense fits the trip narrative; `which` is appropriate for a museum. |

**Preliminary tally across the 20 grouped sentence transitions:** 13 `valid`, 3
`unnecessary_edit`, 3 `false_correction`, and 1 `unclear`. These were the
agent's initial labels, not the final human review counts. The owner has now
adjudicated these B verdicts, which are encoded in the fixtures: accepted
corrections are F10 `I live` → `lived` and `I get used to` → `got used to`;
F13 `I go` → `went`, `we spend` → `spent`, `We visit` → `visited`, and `museum
who` → `museum which`; F21 `Alone is useful` → `Being alone is useful`; and T1
`This smells` → `it smells`. Rejected edits are F1 first conditional → second
conditional, T1 `can use` → `need to use`, T2 `as maybe` → `if`, and T2 `If you
wear` → `If you must wear`. The 1,633-row worksheet remains otherwise
unreviewed; do not generalise these selected verdicts to unlabelled changes.

The owner separately reviewed ten examples: examples 1–9 were correct, while
example 10—the deletion of `the` from `You don't have to come to the dinner`—is
a false correction because the article may identify a particular dinner and
its deletion changes the reference. The exact sentence is now in
`T1_MUST_NOT_CHANGE`, and the article-context guard has a regression for this
edit. The zero observed protected-text violations reported by run 49746761417
predate this owner verdict and do not certify the newly protected sentence.

The F1 candidate is covered by the first-conditional source-offset guard and
its full/split-span tests. A malformed negative such as `If I not get a job`
was being mistaken for a correct first conditional; the recognizer now rejects
bare `not` before a lexical verb and allows the authored `don't` repair, with a
regression. This continuation also adds a source-sentence-aware modal-force
guard (for example, `can use` → `need to use`) and a causal-to-conditional
guard (for example, `as ...` → `if ...`), with regressions for both findings.
The owner-labelled T2 clothing example now completes its fragment while
preserving `if you wear`; both the prompt example and its accepted fixture
reject an unsupported obligation (`need to` or `must`). The causal protection
is `as maybe you don't`, not the full `as maybe you don't meet` span, so it
allows the separately approved `don't meet, see` → `don't see` cleanup while
still rejecting `if you don't meet`.

The post-change run [49506300245](https://github.com/jpitt017/fluency-app/actions/runs/49506300245)
completed successfully on PR #193 head `300335e5a57b6b7516472adcf8343d830a84c0b2`.
It ran Groq and OpenAI for F1–F22 only (three runs each, 132 result rows and
132 ledgers); it did not include T1–T3. Keep it distinct from the PR #191
baseline above. Its per-expected-correction table and verifier-swap comparison
remain outstanding, and this run is not human adjudication of suspicious edits.
The workflow used GitHub Actions secrets; no local provider keys are required.
Latency comparison, provider choice, CI/merge decision, and production switch
remain outstanding; no production provider has been changed.

### A2 — `week_structure_correct` false-positive diagnosis

The baseline validator-rejection audit counted `week_structure_correct` on 22
Groq and 19 OpenAI rejection records/span matches (not unique expected spans).
Three concrete examples explained part of that loss:

| Fixture | Baseline rejected repair | False-positive mechanism | Change and regression |
|---|---|---|---|
| F5 | `who was builded in the 15th century` → `which was built in the 15th century` | The guard's generic `-ed` fallback treated `builded` as an already-correct participle after `was`. | Derive common over-regularised forms from the shared irregular-participle table, but retain accepted variants such as `learned` and `showed`. The speaking and writing correction gates now accept the F5 repair. |
| F22 | `one of the most nicest places in Spain` → `one of the nicest places in Spain` | The nested `nicest` was mistaken for a correct `most + adjective` superlative, so the guard protected the learner's double form. | Recognise generated short-adjective `-er`/`-est` forms, do not protect `most/least + an already inflected form`, and keep correctly formed `nicest`/`widest` protected. The speaking and writing correction gates now accept this F22 repair. |
| F18 | `I never had lived alone before` → `I had never lived alone before` | The guard had correctly stopped protecting the misplaced `never`, but speaking and writing still had no authored rationale for the exact adverb movement and dropped it as `unexplained_change`. | Permit an auxiliary/adverb swap only when that adverb already occurs in the unique source sentence, and author a minimal `perfect-adverb-order` rule for the exact move. Speaking and writing now accept the correction; the regression also verifies that adding a previously absent `never` is still rejected. |

Regression coverage checks F5, F22, and F18 through
`correctWeekStructureReason`, `speakingCorrectionDropReason`, and
`checkMainPoint`; it also verifies valid passive and superlative structures
stay protected and that F18 cannot add a previously absent `never`. The
expanded correction-pipeline/guard set passed 200/200 tests; adjacent
shared-participle, vocabulary-target, grammar-target, and rewrite checks passed
82/82; the Task 39 pipeline-wiring suite passed separately at 13/13 under its
React Server condition. These are
targeted fixes, not evidence that all 41 baseline `week_structure_correct`
rejection records are resolved. The successful post-change run covered F1–F22
only and remains separate from the 507-slot baseline; its span-level outcomes
and human review are still outstanding. The later Task 40B evidence below now
provides a separate comparable Groq run and review of the outside-span
candidates.

### Task 40B — PR #195 live evaluation

The post-change Groq-only run [49746761417](https://github.com/jpitt017/fluency-app/actions/runs/49746761417) evaluated F1–F22 and T1–T3, three runs each, on PR head `8166d2efca5efab9124f262217d05196ab0a2cef`. The evaluator reported **382/525** expected-span hits on the current fixture set. That denominator is 18 slots larger than the earlier run's 507 because fixture expectations had expanded; for the acceptance comparison below, the saved Better text was re-matched against the same 169 expected spans per run from baseline run `49634599989`.

| Comparable Groq metric | Before · run 49634599989 | After · run 49746761417 | Task 40 target |
|---|---:|---:|---:|
| Expected corrections, common 507 slots | 378/507 | 367/507 | ≥420/507 in at least two runs |
| Run 1, common 169 slots | 121/169 | 121/169 | — |
| Run 2, common 169 slots | 131/169 | 119/169 | — |
| Run 3, common 169 slots | 126/169 | 127/169 | — |
| F17–F22, run 1 (46 common slots) | 30/46 | 32/46 | ≥38/46 |
| F17–F22, run 2 (46 common slots) | 36/46 | 32/46 | ≥38/46 |
| F17–F22, run 3 (46 common slots) | 33/46 | 32/46 | ≥38/46 |

**Recall acceptance failed.** No run reached 38/46 for F17–F22, and the comparable total was below 420/507 in all three runs. The three-run current-fixture scores were 126/175, 124/175, and 132/175; neither they nor the common-span comparison support merging this patch under A4.

#### Comparable loss-stage table

The saved ledgers were reclassified using the same baseline expected spans. Stage attribution is a diagnostic, not a verifier-ID-to-proposal proof for legacy rows.

| Outcome across 507 common slots | Before | After |
|---|---:|---:|
| Kept in Better | 378 | 367 |
| Model proposed none | 10 | 13 |
| Proposed, but no accepted fix | 47 | 47 |
| Validator dropped a fixing proposal | 57 | 63 |
| Verifier dropped | 9 | 12 |
| Verifier/provider fault | 0 | 0 |
| Accepted but absent from Better | 6 | 5 |
| Better unavailable | 0 | 0 |

#### Latency and safety

| Groq latency across 75 complete answers | Before · run 49634599989 | After · run 49746761417 |
|---|---:|---:|
| Whole-answer median | 8,713 ms | 9,632 ms |
| Whole-answer p95 | 13,819 ms | 15,195 ms |
| Provider-call median | 2,361 ms | 2,591 ms |
| Provider-call p95 | 4,473 ms | 4,824 ms |
| Provider calls | 265 | 267 |

The whole-answer measurements include the end-to-end correction/verifier work for one fixture; p95 uses linear interpolation. Observed latency was higher after the patch; no latency optimisation was made, and run-to-run provider timing is noisy.

The updated run recorded **zero observed protected-text violations**, but **12 of 111** configured checks were unobserved because Better was unavailable for all three T2 runs. An earlier run before the clause-relation guard had changed the protected T2 phrase `as maybe you don't` to `but maybe`; the guard now rejects that rewrite, with full-sentence and split-span regressions. The F1 first-conditional full/split source-offset tests also pass. Zero observed changes does not make the 12 unobserved checks a live proof of safety.

The outside-span list was recomputed from the saved 75 Better outputs after fixing expected-only word-form diffs in the matcher. It contains 13 occurrences across six distinct sentence transitions: T1 `You don't have to come to the dinner` → `You don't have to come to dinner` (also present before); T1's `time get up` word-order repair; T1's missing `in the morning`; F11's present-perfect/article repair; F13's `museum who` → `museum that` repair; and F18's `went to stay` → `stayed` alternative. The latter five are valid corrections in context. The owner has since confirmed that the dinner-article deletion is a false correction: the source may refer to a specific dinner, and removing `the` changes that reference. It occurred in both the baseline and run 497; that run's protected-text accounting did not include it. The local follow-up adds the exact must-not-change sentence and an article-context guard. The later current-head run recorded below observed no protected-text violation, but T2's unavailable Better text left 12 checks unverified. The owner-reviewed ten-example subset was 1–9 correct and 10 false as described above; other worksheet rows remain unreviewed.

#### Follow-up on the current PR head

A Task 39 Groq-only evaluation [49765004444](https://github.com/jpitt017/fluency-app/actions/runs/49765004444) ran against `f78286ce65f40aa4076e1ca5f52be8c00b5ec3c2`, including F1–F22 and T1–T3 (25 fixtures, three runs each). The runner's fixture set now has 175 expected spans per run (525 total), six spans more than the 169-per-run common baseline. The common-set comparison therefore has a strict upper bound: even if every hit were on a common span, **401/507** is below the **420/507** target. The F17–F22 rows report 34/47, 35/47, and 34/47 per run; with one additional current expected span versus the 46-span baseline, their common-set ceilings are at most 34/46, 35/46, and 34/46, all below 38/46. The report's stricter all-errors-per-fixture table marks only 3/25 fixtures at target (F8, F10, F20).

| Current-head Groq result | Result | Acceptance reading |
|---|---:|---|
| Expected hits, current 525 slots | 401/525 (76.4%) | Even the common-set upper bound is 401/507; fail |
| F17–F22 current expected spans per run | 34/47 · 35/47 · 34/47 | Common-set upper bounds remain below 38/46 in every run |
| Fixtures with every expected error fixed in at least two of three runs | 3/25 | Low fixture-level recall |
| Protected-text violations observed | 0 | 12/114 checks unobserved because T2 Better was unavailable; not a clean safety certification |
| Outside-span edits | 16 candidates | Manual review required; candidates are not confirmed false corrections |
| Whole-answer median latency | 9,781 ms | Above the eight-second decision target |

Only Groq ran; no alternative provider or verifier swap was evaluated. The complete report and its per-run review list are in the linked run's PR #195 comments. The separate fixture-only dispatch `49758724985` did not include F22 and is not used for the A4 comparison.

The current-head CI run [49761827891](https://github.com/jpitt017/fluency-app/actions/runs/49761827891) is green after retrying the isolated migration job. Its first attempt hit an occupied local Supabase port (54324); the retry passed, as did build/offline evaluation, Playwright E2E, and the RLS job. The duplicate-article regression and the expanded correction suite also pass locally.

**Decision at run 49765004444:** keep Groq; do not merge before the owner reviews the outside-span candidates. The recall goal failed, the eight-second latency target was missed, and T2 had 12 unobserved protected checks. No production provider changed.

#### Exact common-set counts, T2-only follow-up, and latency diagnosis

The exact F17–F22 scores were rebuilt from the saved per-run `found` arrays, excluding the one F21 item that is outside the 46-slot common baseline (`Alone is useful` → `Being alone is useful`; it was not found in any run). These exact counts were posted to [PR #195](https://github.com/jpitt017/fluency-app/pull/195#issuecomment-7766812520):

| Run | F17 | F18 | F19 | F20 | F21 common 10 | F22 | Total / 46 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1/4 | 5/7 | 3/7 | 6/6 | 8/10 | 11/12 | **34/46** |
| 2 | 3/4 | 5/7 | 3/7 | 6/6 | 7/10 | 11/12 | **35/46** |
| 3 | 1/4 | 3/7 | 4/7 | 6/6 | 9/10 | 11/12 | **34/46** |

All three runs remain below 38/46; no further recall work was started.

To make T2 Better available when Groq misses the exact owner-approved fragment correction, commit `09d1ff6` adds a single exact source → target rule, preserving the protected conditional `If you wear protective clothing`. The separate verifier still checks the output and can reject it if the correction is wrong or changes meaning; its exceptional original-correct override is restricted to this exact pair and is labelled in diagnostics. Tests cover the exact rule and the full fixture pipeline.

The T2-only, three-run Groq dispatch [49772786929](https://github.com/jpitt017/fluency-app/actions/runs/49772786929) ran on `09d1ff62ded59ca7c01457169d5ce25e7adb48dc` (only fixture T2; three runs). Better was available in **3/3** runs, the expected correction was found in **3/3**, and all **12/12** protected-text checks were observed with **zero violations**. The new output also added one outside-span sentence transition, repeated in runs 1 and 3; it is posted for owner review in [comment 7767081548](https://github.com/jpitt017/fluency-app/pull/195#issuecomment-7767081548). The earlier 16 candidates remain under review.

Latency attribution uses the Groq rows only from baseline run `49634599989` (75 answers) and post-change runs `49746761417` / `49765004444` (75 each):

| Groq metric | Baseline 49634599989 | 49746761417 | Current-head 49765004444 |
|---|---:|---:|---:|
| Whole-answer median / p95 | 8,713 / 13,819 ms | 9,632 / 15,195 ms | 9,781 / 15,116 ms |
| Provider-call median / p95 | 2,361 / 4,473 ms | 2,591 / 4,824 ms | 2,567 / 4,994 ms |
| Successful provider calls | 265 | 267 | 266 |
| Provider-call attempts (including one schema retry) | 266 | 268 | 267 |
| Verifier calls | 75 | 75 | 75 |

Against the baseline, current-head median answer time is **+1,068 ms**, while per-call median is **+206 ms** and p95 is **+521 ms**. There was no new per-answer verifier call or unconditional pipeline step: successful calls rose by only one across 75 answers, with one schema-retry attempt in each run. Existing week-grammar, long-turn, and leftover-repair passes are conditional; call counts vary across individual model outputs, but the stored timings do not label each request by pass, so they cannot prove which optional pass accounted for each added call. The code changes between these runs added no provider request. The evidence points chiefly to slower provider responses plus a small, variable number of optional calls—not a new fixed latency step. No safe optimization was evident: skipping an output-triggered repair could hide an obvious error, and no safe parallelization was identified. No latency quick win was applied.

**Current decision:** keep Groq and leave PR #195 open. Recall remains below target, and the owner has not yet reviewed the outside-span list, including the T2 follow-up candidate. Once the owner confirms there are no false corrections, merge despite the missed recall target; no broader recall work is authorized.
