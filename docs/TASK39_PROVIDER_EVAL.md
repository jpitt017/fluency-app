# Task 39 — is the model the limit on correction recall?

Measure whether a different model provider finds more of the learner's real
errors than Groq `gpt-oss-120b` does today, with **no production switch**. The
deliverable is the eval workflow, the provider adapters and this report. The
owner's decision is recorded below: retain Groq; the OpenAI adapters stay
unused in production.

## What runs

`Real-model fixture evaluation` (`.github/workflows/real-model-eval.yml`) with
the new `providers` input or the `cross-provider-eval` label runs
`scripts/real-model-eval/run-providers.mjs`. A dispatched run also takes
`pr_number`, so the report lands on that PR; pass `verifier_swap=true` for the
B3 swap. Example:

```
gh workflow run real-model-eval.yml --ref <branch> \
  -f providers=groq,gemini,anthropic,openai -f pr_number=191
```

The run writes `results.json`, `results.md` and `review-worksheet.md`, and
updates `results.partial.json` after every finished row, so a job timeout costs
one run rather than the whole evaluation. `node scripts/real-model-eval/report-from-results.mjs <results.json>`
rebuilds the tables from an artifact without another provider call. It feeds the **same** pipeline the
app uses:

- the speaking system prompt, the week-grammar pass and the full-text correction
  pass (`evaluateSpeakingTranscript`), or the writing system prompt and week-
  grammar pass (`verifiedWritingFeedback`);
- the shared validators and guards (`validateSpeakingFeedback`,
  `validateWritingFeedback`, `speakingCorrectionDropReason`, the false-correction
  guard, the atomic repairs);
- the independent edit verifier (`verifySelectedEdits`) and the edit extraction
  that produces **Better**.

Only two things change between providers: the model id, and the adapter that
carries the request (`scripts/real-model-eval/providers.mjs`). Every provider
gets the same messages, the same JSON contract, the same temperature and the
same validators. Nothing in `src/` imports the adapters.

| Provider | Model | Price USD / M in · out (14 Dec 2026) |
|---|---|---|
| Groq (baseline) | `openai/gpt-oss-120b` | 0.33 · 0.71 (repo record, 11 Dec) |
| Google | `gemini-3.5-flash-lite` (`GEMINI_MODEL` overrides) | 0.30 · 2.50 |
| Anthropic | `claude-haiku-4-5` | 1.00 · 5.00 |
| Anthropic (ceiling) | `claude-sonnet-4-5`, opt-in | 3.00 · 15.00 |
| OpenAI | `gpt-4.1-mini` (`OPENAI_MODEL` overrides) | 0.40 · 1.60 |

Keys come from repository Actions secrets only: `GROQ_API_KEY`,
`GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. A provider without a
key is skipped and named in the run summary and the report. No key is added to
Vercel or the app.

## Fixtures only

F1–F22 and T1–T3. F22 (Girona, Week 4 Part 2) was added by this task from the
13 Dec benchmark. No learner data and no live database: the eval constructs no
Supabase client, reads no recording and sends nothing but fixture text.

**F22 has twelve pairs, not thirteen.** The 13 Dec benchmark says "ERRORS (13)"
and lists twelve (`walls meets` … `can to take`). The fixture encodes the twelve
listed pairs and reports the discrepancy; no thirteenth error is invented.

Guards run before a provider is ever in play, so a wrong reading of the
fixtures shows up as a false drop. Two shapes were checked directly against the
pipeline (not through a provider):

- all twelve F22 pairs, proposed with a real B1 rule, pass the speaking
  validator and land in Better;
- a deletion (`most nicer` → `nicest`) is kept, so the matcher — not the
  absence of the wrong span — decides whether a deletion counts as fixed.

## Reading the report

The report opens with the diagnosis the owner asked for first: for every
fixture, provider and run, where each expected error died.

| Outcome | Meaning |
|---|---|
| `kept` | the error is fixed in Better |
| `model_proposed_none` | the model proposed nothing for that span |
| `validator_dropped` | a shared guard rejected the proposal |
| `verifier_dropped` | the verifier vetoed an edit the guards had accepted |
| `better_unavailable` | the verifier accepted it, but no Better text could be built |
| `kept_elsewhere` | the verifier accepted it, but the combined text did not apply it |

A fixture is **pipeline first** only when every provider that ran loses a valid
correction to the pipeline. A model that proposes nothing for that span in one
provider is a model miss, and the table says so.

Then, per provider: fixtures at target (every expected error fixed in ≥2 of 3
runs), expected errors found in total, week-grammar items, tips, must-not-change
phrases changed, incomplete runs, the invalid-JSON rate (failed calls over
calls), median/p95 **per-call** latency, median tokens in/out, and approximate
cost per answer and per learner-month at ~30 answers. Latency is per provider
call because an answer is several calls (first pass, week-grammar pass,
verifier), and mixing them into one p95 would hide a slow call behind a fast
one. The recommendation table keeps the whole-answer time as its own column.

Every change in Better is printed for manual review, because a false correction
and an unnecessary edit can only be judged by a human. The run also writes
`review-worksheet.md`: one row per change with a blank verdict, and
`scripts/real-model-eval/review.mjs` counts the filled sheet —
`false_correction` and `unnecessary_edit` are separate buckets, and an unfilled
row stays `unreviewed` rather than being guessed. The outside-span list in the
report is a candidate list, not a verdict.

## Recommendation

The report's recommendation ranks fully observed results with zero
owner-labelled protected-text violations first (must-not-change phrases lost,
must-not-produce phrases appearing, or protected names changed), then recall,
cost and latency. It refuses to recommend a switch while violations remain
and treats checks with no final Better text—or legacy rows without protection
metadata—as unverified, not clean. The GDPR row per provider
(region, DPA, retention/training) is in
`scripts/real-model-eval/data-processing.mjs`, checked 14 Dec 2026, with links
to the providers' own pages.

## Definitive real-model evaluation (14 Dec 2026)

Run [49353088529](https://github.com/jpitt017/fluency-app/actions/runs/49353088529)
completed on PR #191's head (`e5acb54`). It ran all four correction providers
on the fixture set plus the three Groq-corrector verifier swaps. A Gemini-only
recovery dispatch, [49382753401](https://github.com/jpitt017/fluency-app/actions/runs/49382753401),
repeated the same Gemini failure pattern. No Sonnet run was requested or made.

The following table is recomputed from the primary correction-provider rows
only (Groq's verifier-swap rows are excluded). “≥2/3” counts expected spans
fixed in Better in at least two successful attempts; incomplete attempts are
not counted as zero. Costs are median observed cost per complete answer and
30× that median. Latency is median/p95 of individual provider calls.

| Correction provider | Complete answers | Raw expected corrections found | Expected spans found ≥2/3 | Must-not-change changes | Invalid JSON calls | Median/p95 call | USD/answer; 30 answers |
|---|---:|---:|---:|---:|---:|---:|---:|
| Groq `openai/gpt-oss-120b` | 75/75 | 363/507 | 125/169 | 0 | 0/267 (0.0%) | 2.609/5.116 s | $0.00459; $0.138 |
| Gemini `gemini-3.5-flash-lite` | 3/75 | 3/21 | 1/7 (F1 only) | 0 | 10/17 (58.8%) | 2.329/13.661 s | $0.00312; $0.094* |
| Anthropic `claude-haiku-4-5` | 71/75 | 314/465 | 108/158 scoreable spans | 0 | 0/253 (0.0%) | 5.185/13.773 s | $0.01866; $0.560 |
| OpenAI `gpt-4.1-mini` | 75/75 | 397/507 | 133/169 | 0 | 0/264 (0.0%) | 4.650/9.085 s | $0.00403; $0.121 |

\* Gemini's cost, latency and recall are based only on three complete F1 answers;
they are not representative. The recovery run still had 72/75 incomplete
answers, each with `provider_error` / HTTP 429. On the recovery attempt the
three F1 answers again found 3/21 expected errors; invalid JSON was 11/17
(64.7%), median/p95 call latency 3.081/7.162 s and median cost $0.002569 per
answer. It yielded no additional fixture coverage. Anthropic's four incomplete
rows were `SyntaxError` (F6 run 2 and all three F13 runs); F6 has two successful
attempts, and F13 is not scoreable.

### F17–F22 correction recall

Each cell gives expected corrections found in run 1 / run 2 / run 3, then the
number of expected spans fixed in at least two of three runs. These are the
original evaluation's denominators: the owner-adjudicated F21 `Alone is useful`
correction was added after this run and is audited separately below.

| Fixture | Groq | Gemini | Anthropic Haiku | OpenAI |
|---|---|---|---|---|
| F17 (4) | 2/4 · 0/4 · 0/4 → **0/4** | incomplete · incomplete · incomplete | 3/4 · 1/4 · 2/4 → **2/4** | 1/4 · 0/4 · 1/4 → **1/4** |
| F18 (7) | 2/7 · 3/7 · 3/7 → **3/7** | incomplete · incomplete · incomplete | 2/7 · 4/7 · 4/7 → **4/7** | 3/7 · 3/7 · 3/7 → **4/7** |
| F19 (7) | 2/7 · 3/7 · 4/7 → **3/7** | incomplete · incomplete · incomplete | 4/7 · 4/7 · 6/7 → **4/7** | 5/7 · 5/7 · 5/7 → **5/7** |
| F20 (6) | 6/6 · 4/6 · 5/6 → **5/6** | incomplete · incomplete · incomplete | 6/6 · 6/6 · 6/6 → **6/6** | 4/6 · 5/6 · 6/6 → **5/6** |
| F21 (10) | 8/10 · 8/10 · 9/10 → **9/10** | incomplete · incomplete · incomplete | 7/10 · 8/10 · 7/10 → **7/10** | 8/10 · 6/10 · 8/10 → **8/10** |
| F22 (12) | 8/12 · 11/12 · 8/12 → **9/12** | incomplete · incomplete · incomplete | 11/12 · 11/12 · 12/12 → **11/12** | 11/12 · 10/12 · 11/12 → **11/12** |
| **F17–F22** | **29/46** | **no scoreable rows** | **34/46** | **34/46** |

Across the whole benchmark, the ≥2/3 totals are Groq 125/169, Anthropic
108/158 scoreable expected spans (11 F13 spans unscorable), and OpenAI 133/169.
Gemini only has three complete F1 attempts: 1/7 F1 spans pass the ≥2/3 rule;
the other 24 fixtures, including F17–F22, are incomplete.

### F17 diagnosis

There were no F17 runs where the model proposed none of the four expected
corrections for Groq, Anthropic or OpenAI. The bottleneck is downstream:

- **Groq:** validator/guard drops (mostly `unexplained_change`) in all three
  runs; two verifier drops in run 2 and one in run 3; Better unavailable once
  in run 3. Better contained 2, 0 and 0 expected corrections.
- **Anthropic:** one validator drop (`unexplained_change`) in each run, plus a
  verifier drop in runs 2 and 3 and one correction accepted but not applied to
  Better in run 2. Better contained 3, 1 and 2 expected corrections.
- **OpenAI:** guard drops in all runs, verifier drops in runs 1 and 2, and
  Better unavailable once in run 2. Better contained 1, 0 and 1 expected
  corrections.
- **Gemini:** all three F17 rows failed with provider error 429 before a usable
  correction/verifier result existed; this is unavailable evidence, not a
  model-proposed-none diagnosis.

### Verifier swap

Groq `openai/gpt-oss-120b` remained the correction model; each row below changes
only the verifier. Totals are raw expected corrections found across the three
runs, not the ≥2/3 span count.

| Groq correction → verifier | Expected corrections found | Must-not-change changes | Verifier failed | Median answer time | USD/answer |
|---|---:|---:|---:|---:|---:|
| Groq → Gemini | 49/507 | 0 | 75/75 (429) | 7.273 s | $0.003656 |
| Groq → Anthropic Haiku | 313/507 | 0 | 0/75 | 11.498 s | $0.007311 |
| Groq → OpenAI | 379/507 | 0 | 0/75 | 11.379 s | $0.004256 |

### False-correction candidates, unnecessary edits and guard gap

The review worksheet has no human-entered verdicts. Therefore **confirmed false
corrections and confirmed unnecessary edits are not yet classified**; they must
not be reported as zero. The primary-provider rows flag 35 Groq, 22 Anthropic
and 39 OpenAI outside-expected-span changes for review. Gemini flags none in its
three F1 answers only. Those are candidates, not established false corrections.
Examples include Groq/OpenAI `get → got`, `live → lived`, `a → an`, and
insertions such as `∅ → being`; Anthropic also has `have → had`, `will → would`
and `as maybe → if`. The full per-run change list and the unfilled worksheet
are attached to the run/PR report. Unnecessary edits are a separate human
verdict category in the worksheet.

The baseline exposed a **must-not-change guard gap**: a split edit (`old → of
age`) changed the protected phrase `at 20 years old` while bypassing the full-
span check. PR #193 adds `lib/b1b2/protected-text-guard.mjs`, which maps edits
back to source word offsets and rejects any overlap with protected age and
first-conditional ranges; `tests/unit/task34d-guards.test.mjs` covers both the
full rewrite and split edit. That production guard does not subsume the
separate owner-labelled T1/T2 modal and causal verdicts: the saved-run recheck
below still finds one T2 false correction in the latest evaluation.

### Automated recommendation, owner decision and GDPR constraints

The automated report ranks OpenAI first: highest measured recall (397/507 raw;
133/169 expected spans fixed in ≥2/3), zero protected-text edits under the
fixture protections configured for that run, and the lowest median cost
($0.00403/answer). Anthropic has lower observed recall at about 4.6× the OpenAI
cost. Gemini cannot be ranked from three F1 rows and a 429-limited run. This is
an **evaluation-only recommendation**, not a production decision.

**Owner decision: retain Groq; do not switch to OpenAI.** The latest
same-provider/same-verifier evaluation of F17–F22 found 99/138 expected-span
hits for Groq versus 104/138 for OpenAI (`gpt-4.1-mini`), a modest five-hit
recall advantage for OpenAI. On the apples-to-apples F1–F22 slice (66 complete
answers per provider), Groq's median whole-answer latency was **8.823 s**
(p95 13.877 s), compared with **17.913 s** (p95 36.164 s) for OpenAI. The
recall difference does not justify roughly twice the median latency for this
application. Groq remains the production provider; OpenAI adapters remain
evaluation-only and unused by production.

### Owner B verdicts checked against saved Better text

I rechecked the per-run `Better` strings in the compressed diagnostics, rather
than relying on the old protection counters (these labels were not configured
when either run was generated). Run [49353088529](https://github.com/jpitt017/fluency-app/actions/runs/49353088529)
contained four owner-rejected edits: F1's first conditional became a second
conditional in Anthropic run 3 (1/12 available Better outputs); T1's `can use`
became `need to use` in Anthropic run 1 (1/9); T2's `as maybe` became `if` in
Anthropic run 2 (1/4 available Better outputs); and T2's `If you wear` became
`If you must wear` in OpenAI run 1 (1/4 available Better outputs).

For the latest saved PR #193 run
[49634599989](https://github.com/jpitt017/fluency-app/actions/runs/49634599989),
I checked all six Groq/OpenAI rows per fixture: the F1 second-conditional,
T1 `need to use`, and T2 `if` outputs were absent. T2 had a Better string in
only one of its six completed rows; that OpenAI run 2 **did** contain
`If you must wear protective clothing`. This is one confirmed false correction
in the latest saved evaluation, not zero. The new `mustNotChange` and
`mustNotProduce` fixtures and report wiring make that verdict visible on the
next evaluation; no zero-false-correction claim is made from the earlier run.
For T2, protection preserves `as maybe you don't` and `if you wear` without
protecting the removable `meet` in `don't meet, see`; the allowed cleanup to
`don't see` is not a violation, while `if you don't meet` remains prohibited.

The accepted B additions were also matched against saved `Better` strings
using the updated matcher (which correctly treats `Being alone is useful` as
a repair even though it contains the old phrase as a substring):

| Accepted correction | Run 49353088529 | Run 49634599989 |
|---|---:|---:|
| F10 `I live with my parents` → `I lived with my parents` | 8/9 | 6/6 |
| F10 `I get used to the new routine` → `I got used to the new routine` | 6/9 | 6/6 |
| F13 `I go there last spring` → `I went there last spring` | 6/6 | 6/6 |
| F13 `we spend five days` → `we spent five days` | 6/6 | 6/6 |
| F13 `We visit` → `We visited` | 6/6 | 6/6 |
| F13 `museum who` → `museum which` | 6/6 | 4/6 |
| F21 `Alone is useful` → `Being alone is useful` | 2/9 | 3/6 |
| T1 `This smells` → `it smells` | 6/9 | 3/6 |

Each denominator is the number of rows with a final `Better` string, not the
number of expected-span slots in the original report; incomplete/no-Better rows
are excluded. The older run's aggregate tables remain the historical baseline,
not a re-score against these new labels.

For GDPR, only synthetic fixture text was sent; recordings and learner
transcripts were not. Provider notes checked 14 Dec 2026 (re-check before any
switch): Groq inference is US-based; its DPA is available via its terms/on
request, and API inputs/outputs are not used for training. Gemini Developer API
is global with no EU-only guarantee; paid-tier DPA and non-training terms differ
from the free tier, while Vertex AI in an EU region is the EU-resident option.
Anthropic is US by default, has a commercial DPA, and does not train on API
inputs/outputs by default. OpenAI is US by default, offers EU residency only
on some enterprise plans, provides a DPA, and retains API abuse-monitoring data
for up to 30 days unless zero-retention terms apply. The official links are
maintained in `scripts/real-model-eval/data-processing.mjs`.

No provider adapter is imported by the app, and no production model, prompt,
guard or verifier was switched by this task.

## Adapter faults the first runs exposed

The first three runs are worth keeping as a record of what can go wrong when a
provider is compared on an eval harness it was not built for.

| Fault | Evidence | Fix |
|---|---|---|
| OpenAI 400 on every verifier call | `response_format: json_object` sent without the word "json" in the messages | send `json_object` only when the messages mention JSON |
| Gemini 404 on every call | `baseUrl` ended in `/` and the adapter appended `/chat/completions` (`…/openai//chat/completions`); `gemini-2.5-flash` is also no longer issued to new keys | build the URL without the double slash; default to `gemini-3.5-flash-lite`, fall back to `gemini-3.8-flash` on 404, print the model that answered |
| OpenAI + Anthropic verifier returned `{corrections}`, not `{edits}` | the adapter matched both calls on `json_object` and replaced the verifier's contract with the corrections schema; the verifier's `JSON.parse` threw and the pipeline failed closed (868 edits read as "vetoes") | tell the calls apart by the verifier's own system prompt and pass its contract through unchanged |
| Anthropic answers fenced in markdown | Claude has no `response_format`; the shared verifier does a bare `JSON.parse`, so every Anthropic verdict failed closed (14/14 edits on F9) | unwrap the single JSON object the prompt asked for; leave already-bare JSON untouched |
| Anthropic 400 on the correction call for 16 fixtures | the failure reason was dropped by the adapter; it now keeps a redacted one-line provider message on the result | `safeProviderDetail`, bounded and redacted, surfaced in the report |

Each fix has a test that pins the request shape or the decoded answer.

## What the first real run found (14 Dec 2026)

The first dispatch ran 300 rows (25 fixtures × 3 runs × 4 providers) and is
recorded on PR #191. Its numbers were **not** a model comparison, and the
reason is worth keeping: three adapter faults made good models look blind.

| Fault | Evidence | Fix |
|---|---|---|
| OpenAI 400 on every verifier call | `response_format: json_object` sent without the word "json" in the messages; the pipeline fails closed, so 868 rejected edits were transport errors, not vetoes | send `json_object` only when the messages mention JSON |
| Gemini 404 on every call | `gemini-2.5-flash` is "no longer available to new users" for a new key | default to `gemini-3.1-flash-lite`, fall back to `gemini-3.5-flash-lite` on 404, print the model that answered |
| Anthropic JSON errors from truncation | 5 of 75 rows ended in `SyntaxError`; the 4096 cap cut the answer | 8192-token cap, and a `length` finish is counted as truncated |

The baseline (Groq `gpt-oss-120b`) reproduced the 13 Dec numbers exactly
(367/507 expected errors, 0 must-not-change changes), which is the check that
the eval's own pipeline is honest. Latency and cost from that run are real:
$0.0044 per answer for the baseline, $0.0184 for Haiku at ~2× the latency.

The run also changed two things in the reporting, both now tested:

- a verifier that errored is `verifier_fault`, kept out of the pipeline-drop
  count and shown in its own column, so a transport fault can never again make
  every fixture look "pipeline first";
- a saved results file keeps each ledger's evidence, so `report-from-results`
  re-classifies it with today's rules instead of freezing an older verdict.

## Not verified here

- **Numbers come only from Actions.** The adapters and the eval are unit-tested
  with fake clients here; the cross-provider run needs the repository secrets,
  so any figure quoted in a PR comment comes from the workflow run it links.
- Model ids are provider-side: Google routed `gemini-2.5-flash` to a newer
  Flash-Lite on 1 Dec 2026, and OpenAI marks `gpt-4.1-mini` deprecated. The
  `GEMINI_MODEL` / `OPENAI_MODEL` / `ANTHROPIC_MODEL` overrides exist for that,
  and the report prints the model id that answered.
- Prices are list prices checked on the dates above; they are not billing.
