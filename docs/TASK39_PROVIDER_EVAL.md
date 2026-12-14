# Task 39 — is the model the limit on correction recall?

Measure whether a different model provider finds more of the learner's real
errors than Groq `gpt-oss-120b` does today, with **no production switch**. The
deliverable is the eval workflow, the provider adapters and this report; the
owner decides on a switch in a separate task.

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
| Google | `gemini-2.5-flash` (`GEMINI_MODEL` overrides) | 0.30 · 2.50 |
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

The report's recommendation ranks zero must-not-change edits first, then
recall, then cost, then latency. It refuses to recommend a switch while any
candidate changes already-correct English. The GDPR row per provider (region,
DPA, retention/training) is in `scripts/real-model-eval/data-processing.mjs`,
checked 14 Dec 2026, with links to the providers' own pages.

## What the runs found (14 Dec 2026)

Four dispatch runs were needed. The first three exposed adapter faults, not
model differences; the fourth is the definitive one (all four providers plus
the verifier swap). The table below is the third run, the first where Gemini
and OpenAI were measured cleanly; it is superseded by the fourth when that
lands, and is kept because it is the state of the question.

| Provider | Complete rows | Expected errors found | Fixtures at target | Must-not-change changed | Median call | USD / answer |
|---|---:|---:|---:|---:|---:|---:|
| Groq `gpt-oss-120b` (baseline) | 75/75 | 366/507 | 5/25 | 0 | 2.15 s | $0.0044 |
| OpenAI `gpt-4.1-mini` | 75/75 | 385/507 | 3/25 | **1** | 3.84 s | $0.0041 |
| Gemini `gemini-3.5-flash-lite` | 75/75 | 354/507 | 3/25 | 0 | 1.53 s | $0.0049 |
| Anthropic `claude-haiku-4-5` | 27/75 | 4/162 | — | 0 | 4.77 s | $0.0210 |

- **OpenAI has the highest raw recall and the only protected-text edit**: on F9
  it rewrote correct "at 20 years old" → "at 20 years of age" through the
  two-word span `old` → `of age`. The shared guard already rejects the full-span
  rewrite (`task_tip_only`); the split span slips past it. One must-not-change
  change in 75 runs is still a failure for a learner-facing correction.
- **Gemini** is the fastest and costs the same as the baseline with 0
  protected-text edits, at slightly lower recall.
- **The dominant loss is still the shared guards**, not the model proposing
  nothing — the 13 Dec diagnosis is unchanged across providers.
- **Anthropic** was not measured in this run (43 rows 400'd on the correction
  call; its verifier failed 27/27 because Claude has no `response_format` mode
  and fenced its JSON verdict, which a bare `JSON.parse` rejects). The adapter
  unwraps a fenced answer; a targeted rerun then gave F22 11/12 · 11/12 · 12/12
  and F9 5/6 · 4/6 · 5/6 with no verifier faults, so the full Anthropic column
  waits on the definitive run.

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
