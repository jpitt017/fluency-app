# Task 46 — transcription settings comparison (TEST ONLY)

**Nothing in the app changed.** Learner speaking is still transcribed by Groq
`whisper-large-v3-turbo` with the task-42 verbatim prompt
(`lib/b1b2/verbatim-transcription.mjs`). This page records a test on the
owner's own S1–S4 readings (draft release `transcription-eval-audio`, 159 s,
34 scripted errors). No learner recording was sent anywhere.

Runs (workflow **Real-model fixture evaluation**, `transcription_eval`,
3 runs per setting):

- [50296019130](https://github.com/jpitt017/fluency-app/actions/runs/50296019130) — **the reported run** (commit 5c724d2, final scoring).
- [50295153012](https://github.com/jpitt017/fluency-app/actions/runs/50295153012) — first run; same transcripts pattern, but Gemini's "10:00" and US "neighbors" were still counted as word errors, and Gemini token use was not reported.
- [50289588141](https://github.com/jpitt017/fluency-app/actions/runs/50289588141) — the earlier turbo run, re-scored in item 1.

## 1. Scoring changes

- A contraction of the error phrase counts as **kept** ("they're stopping" keeps
  "they are stopping"; `'re 'm 've 'll n't`, can't/cannot; `'s` and `'d` are left
  alone because they are ambiguous).
- **Misheard** is reported apart from **silently fixed**: a different word stands
  where the error word was ("weekend swimming", "the hour exams", "he works",
  "very strict"), and none of the correction words appear. A dropped word or a
  partial fix stays **changed**.
- Clock formatting ("10:00" = "10 o'clock") and US spelling ("neighbors") are
  not word errors (Gemini writes both).
- Re-score of turbo run 50289588141 (task-42 prompt): **26 kept / 4 silently
  fixed / 4 misheard / 0 changed** (was 25 / 4 / 5 changed). "are stopping"
  moves to kept; the 4 misheard are can swimming → "weekend swimming", the our →
  "the hour", you works → "he works", many → "very". Pinned in
  `tests/unit/task46-transcription-scoring.test.mjs`.

## 2. Results (run 50296019130)

| Setting | Kept (mean) | Kept (worst run) | Silently fixed (mean / worst) | Misheard (mean / worst) | Changed (mean / worst) | WER on correct words (mean / worst) | Time per file (median / slowest) | Est. cost per learner per month |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Groq whisper-large-v3-turbo + task-42 prompt (**current app**) | 26/34 | 26/34 | 4 / 4 | 4 / 4 | 0 / 0 | 0.9% / 0.9% | 0.46 s / 0.58 s | $0.058 |
| Groq whisper-large-v3 + task-42 prompt | 31/34 | 31/34 | 1 / 1 | 1 / 1 | 1 / 1 | **7.2% / 7.2%** (invented sentences) | 1.06 s / 1.25 s | $0.160 |
| Gemini 3.5 Flash-Lite, strict instruction | **32.3/34** | 32/34 | **0 / 0** | 1.7 / 2 | 0 / 0 | **0.4% / 0.4%** | 1.19 s / 1.43 s | **$0.078** |
| Gemini 3.8 Flash, strict instruction | **33/34** | 33/34 | 0 / 0 | 1 / 1 | 0 / 0 | 0.4% / 0.4% | 6.22 s / 8.73 s | $0.885 (2027 price; $0.44 at the Dec-2026 intro price) |
| Gemini 3.5 Flash-Lite, **no** strict instruction | 23.7/34 | **19/34** | 0.7 / 1 | 3 / 4 | 6.7 / **10** | 23.5% / **34.9%** | 1.16 s / 1.40 s | $0.065 |

No call failed. 20 minutes of speaking a week = 87 minutes a month. Cost is
measured per call: Whisper = audio length × list price (≥10 s a request);
Gemini = the API's own token counts × list price.

Gemini token use per file (mean of 12 calls, files average 40 s):

| Setting | Audio tokens | Text input | Output | Thinking | Thinking config |
|---|---:|---:|---:|---:|---|
| 3.5 Flash-Lite strict | 995 | 158 | 102 | 0 | `thinkingLevel: minimal` accepted |
| 3.8 Flash strict | 995 | 158 | 101 | **570** | `minimal` refused → model default |
| 3.5 Flash-Lite plain | 995 | 6 | 80 | 0 | minimal |

Audio is billed at 25 tokens a second (995 ≈ 39.8 s × 25), as Google documents.
3.8 Flash's cost and its 6 s latency are mostly thinking tokens; without them it
would be about $0.33 a learner a month at the 2027 price (not tested: it refused
`minimal`; a `low` level or a thinking budget may be accepted).

### What the numbers hide

- **whisper-large-v3 invents text.** It wrote "Wye go to the shop on Wednesday"
  into S2, "I have to go to the shop on Wednesday" into S4 and "they want to help
  us. Wonted…" into S1 — echoes of the verbatim prompt ("He go to the shop on
  Mondays"), identical in all 3 runs. In the app that would put words in a
  learner's mouth and generate feedback on them. It also wrote "If you needing"
  for "If you're needing" (counted as fixed).
- **Gemini without the strict instruction is unsafe.** In 2 of 3 runs it
  returned only `<noise>` for the whole 52-second S4 file (all 11 errors and every
  correct word lost), and it kept fewer errors elsewhere ("weekend swimming",
  "many information"). The strict instruction is what makes Gemini good.
- **Gemini varies at temperature 0.** Punctuation and line breaks differ between
  runs on most files, and Flash-Lite heard "the our" in 1 of 3 runs, "the hour"
  in 2. Turbo and large-v3 gave the same transcript every time.
- **"many → very" is probably what was said**: all five settings, 15 of 15
  calls, heard "very".
- Gemini writes "10:00", "8:00" and "neighbors" (scored as equal). If adopted,
  ask for British spelling and words as spoken in the instruction, or the
  feedback step may flag them.

## 3. Per scripted error (run 50296019130)

Each cell is the verdict over 3 runs.

| Script | Error | turbo | large-v3 | gemini-lite-strict | gemini-flash-strict | gemini-lite-plain |
|---|---|---|---|---|---|---|
| S1 | always am doing | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | Every days | fixed×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | put it | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | my mother cook | fixed×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | help she | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | we have many (past) | misheard×3 | misheard×3 | misheard×3 | misheard×3 | misheard×3 |
| S1 | mustn't to use | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S1 | wanted that we listen | kept×3 | changed×3 | kept×3 | kept×3 | kept×3 |
| S1 | the our exams | misheard×3 | kept×3 | kept×1, misheard×2 | kept×3 | kept×2, misheard×1 |
| S2 | have clean | fixed×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | mustn't to make | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | in night | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | don't have come | fixed×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | until to eight | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | should buying | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S2 | you're needing | kept×3 | fixed×3 | kept×3 | kept×3 | kept×3 |
| S2 | what time you usually | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S3 | can swimming | misheard×3 | kept×3 | kept×3 | kept×3 | misheard×3 |
| S3 | Nobody want | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S3 | many informations | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, fixed×2 |
| S3 | Everyone love | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S3 | the more good | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S3 | all the student | kept×3 | kept×3 | kept×3 | kept×3 | kept×3 |
| S4 | rules is | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | must to follow | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | someone drive | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | rules helps | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | are stopping | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | we cannot talk (past) | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | should having | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | you works | misheard×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | suit look | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | clothes makes | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, changed×2 |
| S4 | the more comfortable | kept×3 | kept×3 | kept×3 | kept×3 | kept×1, misheard×2 |

## 4. Models and prices (checked 18 December 2026)

Google's documentation host (ai.google.dev) and groq.com cannot be reached from
this session's network, so prices come from web search results quoting those
pages; model availability was confirmed by the run itself (the API's model list
in CI answered every id below).

| Model | Price used | Source |
|---|---|---|
| Groq `whisper-large-v3-turbo` | $0.04 / hour of audio, 10 s minimum a request | [groq.com/pricing](https://groq.com/pricing) |
| Groq `whisper-large-v3` | $0.111 / hour of audio, 10 s minimum | [groq.com/pricing](https://groq.com/pricing) |
| Gemini `gemini-3.5-flash-lite` | $0.30 / 1M input tokens **including audio** (no separate audio line), $2.50 / 1M output | [ai.google.dev/gemini-api/docs/pricing](https://ai.google.dev/gemini-api/docs/pricing), [model page](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) |
| Gemini `gemini-3.8-flash` | $0.75 / $3.75 per 1M (in/out) until 31 Dec 2026, then **$1.50 / $7.50** from 1 Jan 2027; no separate audio-input price found, so the input price is assumed for audio (**unconfirmed**) | [ai.google.dev/gemini-api/docs/pricing](https://ai.google.dev/gemini-api/docs/pricing), [What's new in 3.8 Flash](https://ai.google.dev/gemini-api/docs/whats-new-gemini-3.8) |

Why these Gemini models: **3.5 Flash-Lite** is Google's documented replacement
for 2.5 Flash (the repo's task-39 eval already uses it), has a confirmed flat
audio price and no thinking by default — cheapest and fastest. **3.8 Flash** is
the newest Flash model, run as the "best Flash" comparison. Gemini Omni Flash
($1.50/1M flat) and older 3.x previews were not tested.

## 5. Privacy notes (for the owner to decide)

From Google's terms, as quoted in search results (live pages not reachable from
this session — **read the current versions before deciding**):

- **Use of data (paid tier).** With a Cloud Billing account, all Gemini API use is
  a "Paid Service": Google does not use prompts (including files such as audio)
  or responses to improve its products. The free tier is different — audio may
  be used to improve Google products. [Gemini API Additional Terms](https://ai.google.dev/gemini-api/terms)
- **Retention.** Prompts and responses are kept for **55 days** for abuse
  monitoring and required legal disclosures, not for training.
  [Abuse monitoring](https://ai.google.dev/gemini-api/docs/abuse-monitoring).
  Separately, AI Studio **request logging** for billed projects keeps logs in
  the project (default 55 days, settable to 7/14/28/55) — check it is off for the
  production key, and do not opt in to the "Contributor" data-sharing tier.
  [Data logging and sharing](https://ai.google.dev/gemini-api/docs/logs-policy)
- **Region.** The Gemini Developer API is globally routed; there is no EU (or
  other) data-residency option. EU-only processing needs Vertex AI (Google Cloud)
  with an EU multi-region endpoint, a different API, key and contract.
  [Vertex AI data residency](https://cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency)
- **Age — must check.** Earlier versions of the Gemini API terms (e.g. 2 May 2024)
  said the API may not be used in an app "directed towards or likely to be
  accessed by individuals under the age of 18". If the current terms still say
  this and any learners are under 18, the Developer API is not usable as is.
  [Terms archive, 2 May 2024](https://ai.google.dev/gemini-api/terms-archive/terms_05_02_24)
- **Contract.** The paid Gemini API is covered by Google Cloud's Data Processing
  Addendum (the repo's task-39 notes say the same); accept it for the project.

What the privacy policy (`src/app/privacy/page.tsx`) would need if we switched:

- §3 Sub-processors: add **Google (Gemini API)** — "turns speech into text";
  narrow the Groq line to what Groq still does (feedback, and speech-to-text
  fallback if kept).
- Say where audio is processed (global routing, outside the UK/EU) and the
  transfer safeguard (Google's DPA / SCCs).
- Say Google keeps the audio and transcript up to 55 days for abuse monitoring;
  our 12-month purge and "Delete my learning data" cover only our copies.
- Any age statement must match Google's age terms (above).

## 6. Recommendation (not implemented)

**Gemini 3.5 Flash-Lite with the strict instruction** is the best trade-off,
**if** the privacy points in §5 (especially age and region) are acceptable:

| | Turbo (now) | 3.5 Flash-Lite strict |
|---|---|---|
| Errors kept | 26/34 | 32–33/34 |
| Silently fixed | 4 | **0** |
| Correct-word WER | 0.9% | 0.4% |
| Time per file | ~0.5 s | ~1.2 s (≤1.4 s) |
| Cost / learner / month | $0.058 | $0.078 (+$0.02) |
| Deterministic | yes | no (punctuation, an occasional our/hour) |
| Word timings / confidence | yes | **no** |
| Data | Groq (US) | Google, global, 55-day abuse log |

- **3.8 Flash** kept one more error (33/34) but is ~5× slower and ~11× the cost
  because it thinks; not worth it unless thinking can be turned off.
- **whisper-large-v3** is out: it invents sentences.
- **Turbo** stays the safe fallback: fast, cheap, deterministic, never invents
  text — it just fixes 4 errors.

What a switch would involve (not done):

1. A `transcribeGemini()` beside `transcribeVerbatim()` in
   `lib/b1b2/verbatim-transcription.mjs` with the strict instruction pinned by a
   unit test (the no-instruction run shows what one lost sentence costs), plus a
   `TRANSCRIPTION_PROVIDER` switch; call sites `/api/speaking/evaluate`,
   `/api/week/speaking/check`, `/api/speaking/part3/turn`,
   `lib/b1b2/transcription.ts`.
2. **Timings.** Gemini returns text only. Pronunciation flags (`wordConfidences`)
   and fluency (`fluencyFromWhisper`: duration, words per minute, pauses) read
   Whisper's `verbose_json`. Either keep a turbo call in parallel for timings and
   confidence (+$0.058, no added latency) and use Gemini's text for feedback, or
   drop confidence-based flags and take duration from the recording.
3. **Fallback to turbo** on: an error or no key; a timeout (suggest ~6 s for a
   ≤60 s clip — Flash-Lite's slowest here was 1.4 s); an empty transcript, a
   bare tag such as `<noise>`, or a `finishReason` other than STOP; a transcript
   much shorter than turbo's for the same clip (if run in parallel). Log which
   provider answered.
4. `GEMINI_API_KEY` in production, request logging off, DPA accepted; privacy
   policy and `docs/SPEAKING_TRANSCRIPTION.md` updated.
5. A real-voice canary: re-run this eval (now one dispatch) before and after.

## 7. Not finished / caveats

- Prices and terms were read from search-result quotes, not the live pages
  (ai.google.dev and groq.com are blocked in this session). 3.8 Flash's
  audio-input price is assumed equal to its text price.
- One speaker, four scripts, 159 s of audio: a guide, not a benchmark. Accents,
  noise and shorter clips (<10 s, where Groq bills 10 s) were not tested.
- 3.8 Flash with thinking reduced (`low` / a budget) was not tried.
- The CI artifact (full JSON with every call) cannot be downloaded from this
  session; the numbers above are from the run log and the PR comment.
