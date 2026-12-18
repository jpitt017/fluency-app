# Task 47 — Gemini 3.5 Flash-Lite transcription (strict verbatim) with Whisper turbo in parallel

Status: complete on branch `claude/funny-mendel-oh6kd9`, draft PR #202, CI green. **Not merged. The
provider stays `whisper` until the owner sets `TRANSCRIPTION_PROVIDER=gemini`
in Vercel.**

## 1. Model check (18 December 2026)

| | |
|---|---|
| Model id | `gemini-3.5-flash-lite` (no date or `-preview` suffix) |
| Status | **Stable / generally available** on the Gemini API (GA 21 July 2026). Google Cloud lists a retirement date of 21 July 2027 or later. |
| Model page | <https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite> (also <https://docs.cloud.google.com/gemini/platform/models/guides/gemini-3-5-flash-lite>) |
| Pricing | <https://ai.google.dev/gemini-api/docs/pricing> — paid tier $0.30 / 1M input tokens (audio included, 25 tokens a second), $2.50 / 1M output |
| Terms | <https://ai.google.dev/gemini-api/terms> — users must be 18+, and the API may not be used in a service directed to or likely to be accessed by under-18s; "Preview" services may not be used in production (this model is not Preview); Paid Services keep prompts and responses out of product improvement. |

Not Preview, so it is usable in production under the current terms **provided
the app is for adults (18+) only** — item 8 adds that to sign-up and the
privacy policy.

Caveat: `ai.google.dev` cannot be fetched from this session's network, so the
GA status is from Google's model listing as quoted by search (stable id
`gemini-3.5-flash-lite`, Google Cloud "generally available"); task 46's CI run
called the id without a `-preview` suffix and the API answered. The owner
should glance at the model page once before switching.

## 2–6. What changed

| File | Change |
|---|---|
| `lib/b1b2/verbatim-transcription.mjs` | `transcribeGemini()`, `GEMINI_VERBATIM_INSTRUCTION` (task 46's strict instruction + British spelling, numbers/times as spoken, repetitions and self-corrections kept, no fillers), `GEMINI_TRANSCRIPTION_SETTINGS` (`gemini-3.5-flash-lite`, temperature 0, `thinkingLevel: minimal`), `store: false` on every request, `isBareTag()`, `normaliseGeminiTranscript()`. |
| `lib/b1b2/learner-transcription.mjs` (new) | `transcribeLearnerAudio()` — the one shared path; `TRANSCRIPTION_PROVIDER` switch (default `whisper`); Gemini + Whisper turbo in parallel; `mapWordConfidences()`; fallback reasons; one log line with provider, reason, timings and counts only. |
| `src/app/api/speaking/evaluate/route.ts`, `src/app/api/week/speaking/check/route.ts`, `src/app/api/speaking/part3/turn/route.ts`, `lib/b1b2/transcription.ts` | Call `transcribeLearnerAudio({ groq, file })` instead of `transcribeVerbatim`. |
| `lib/b1b2/format-only-change.mjs` (new), `lib/b1b2/speaking-quality.mjs` | A correction that only changes how a time, number or US/British spelling is written is dropped as `format_only`. |
| `lib/auth/adult-confirmation.mjs`, `components/b1b2/AdultConfirmationBanner.tsx` (new); `src/app/login/page.tsx`, `src/app/layout.tsx`, `lib/b1b2/data.ts`, `lib/b1b2/types.ts` | 18+ box at sign-up; one-time, non-blocking confirmation for older accounts; both stored in Supabase Auth `user_metadata` (no column, no migration). |
| `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `src/app/page.tsx` | Adults only (18+); Google (Gemini API) as sub-processor; global processing, DPA/SCCs, 55-day abuse retention, not used for training, `store: false`; our deletion covers our copies only. |
| `docs/SPEAKING_TRANSCRIPTION.md` | Provider switch, settings, confidence mapping, fallback table, logging, data. |
| `scripts/transcription-eval/e2e.mjs` (new), `.github/workflows/real-model-eval.yml` | Item 11 end-to-end check (`transcription_e2e` dispatch input). |
| `scripts/transcription-eval/settings.mjs`, `scripts/real-model-eval/providers.mjs` | `store: false` on the eval Gemini calls too. |
| `scripts/seed-e2e-supabase.mjs`, `scripts/lib/e2e-user-pool.mjs`, `scripts/lib/test-user.mjs`, `tests/e2e/teacher-feedback.spec.mjs` | Test accounts are created as adults so the banner does not appear in E2E pages. |

## 10. Tests

`tests/unit/task47-gemini-transcription.test.mjs` (in CI):

- pinned instruction (line by line), model id (no preview), temperature 0, minimal thinking, request body, MIME types, key in a header (never the URL), errors by reason only;
- switch: only `gemini` turns Gemini on; every call site uses the shared function and none calls a provider directly; provider `whisper` never calls Google;
- parallel: both calls overlap; total time = the slower call, not the sum; Gemini text + Whisper duration/segments; fluency uses Whisper timing with Gemini's word count;
- confidence mapping: only matching words carry confidence; a word Whisper heard differently can never be flagged (checked through `flagHardWords`);
- fallback: `no_key`, `gemini_error` (HTTP and network), `empty` (incl. no candidate), `bare_tag`, `finish_reason`, `too_short` (60% / ≥5 words), `timeout` at 6 s for a 40 s clip (fake clock, request aborted), 9 s budget for 90 s; Whisper fails → Gemini text without timings; both fail → Whisper error;
- logging: no transcript text or key in the log line;
- `format_only`: time, number and spelling differences dropped; real fixes next to numbers kept;
- `store: false` on the app request, both eval request bodies and the task-39 adapter; a guard that fails if any new file calls the Gemini API without being checked.

`tests/unit/part3-turn-route.test.mjs`: with provider gemini the Part 3 partner receives Gemini's words and Whisper runs alongside; a `<noise>` answer falls back to Whisper.

`tests/unit/task47-adults-only.test.mjs` (in CI): metadata shape, sign-up checkbox and guard before `signUp`, banner shown only to signed-in unconfirmed accounts and never wrapping the page, no database access, "for adults (18+)" in the public text, privacy wording.

## 7 and 11. End-to-end real-voice check (the owner's S1–S4 readings, full speaking feedback)

Two dispatches, 3 runs each per provider ([50302451631](https://github.com/jpitt017/fluency-app/actions/runs/50302451631), [50303521709](https://github.com/jpitt017/fluency-app/actions/runs/50303521709)); full tables are in the PR comments. "whisper" = today's production path; "gemini" = `TRANSCRIPTION_PROVIDER=gemini` (Gemini + Whisper turbo in parallel, fallback on). Both then run the app's full speaking feedback.

Totals over the 34 scripted errors (mean per run; run A / run B):

| | Whisper | Gemini |
|---|---:|---:|
| Errors in the transcript | 26 / 26 | **32.7 / 32.3** |
| Errors named in "Fix these" (max 3 a take) | 12 / 11.7 | 13 / 13 |
| Errors fixed in Better | 24 / 22.7 | **29.7 / 28.7** |
| Edits outside the scripted errors (candidates, reviewed below) | 2.3 / 2.3 | 3 / 3 |
| Time to feedback, median | 8.27 s / 8.60 s | 10.05 s / 10.39 s (**+1.78 s / +1.79 s**) |
| Time to feedback, slowest | 12.70 s / 12.11 s | 14.47 s / 13.29 s |
| Transcription alone, median / slowest | 0.46 / 0.61 s; 0.54 / 0.68 s | 1.32 / 1.45 s; 1.22 / 2.78 s |
| Fallbacks | — | **0 of 24** (Gemini used every time) |

Per script (run A): S1 errors fixed in Better 4 → 6.7 of 9; S2 6 → 8 of 8; S3 5 → 6 of 6; S4 9 → 9 of 11. The errors Gemini adds are the ones Whisper fixed or misheard before the feedback step saw them: "Every days", "my mother cook", "the our exams", "have clean", "don't have come", "can swimming", "you works". Neither provider gets "mustn't to use" fixed in Better (the feedback step misses it) or "are stopping" (scored as an error, but "they're stopping" is acceptable).

**Edits outside the scripted errors, reviewed by hand:**

- "we have very strict rules" → "we had…" (both providers, every run): this IS the scripted past-tense error "we have many"; the matcher missed it because both providers hear "many" as "very". Not a false correction.
- "what time you usually wake up on weekends" → "…do you usually wake up at the weekend" (both, every run): the "do" is the scripted fix; "on weekends" → "at the weekend" is an optional British rewording of correct English. **A false correction by the feedback step**, same with either provider.
- Gemini only, every run: "You don't have come … every evening, or you can cook…" → "…, but you can cook…": "or" → "but" is not a scripted error. It reads better, but it changes the learner's word, so **count it as a false correction**. Whisper split the sentence ("…every evening. Or you can cook…"), and the feedback step left it alone.
- Whisper only: "the hour exams" → "our exams" (run 2 of B) repairs Whisper's mishearing; "my mother cooked" → "cooks" (run 1 of A) corrects a word Whisper changed.

So the 0-false-corrections target is **not met** by either provider: whisper has 1 (on weekends), gemini 2 (on weekends; or → but). Both come from the feedback step, not from transcription.

**Latency target (≤ +1.5 s) is missed by about 0.3 s** in both dispatches. Transcription itself adds about 0.7–0.9 s at the median (Gemini 1.2–1.3 s vs Whisper 0.5 s; both run in parallel, so the turn waits for the slower one). The rest is the feedback step doing more work on transcripts that now contain more errors: S4, where both transcripts have the same errors, takes the same time (11.5 s vs 11.6 s in B); S2 (+2 errors) and S3 (+1) take 2–3.5 s longer.

**Part 3 partner (S3 as one turn: transcription + partner reply):**

| | Transcription (median / slowest) | Partner reply | Whole turn (median / slowest) |
|---|---:|---:|---:|
| Whisper (before) | 0.35 / 0.62 s; 0.40 / 0.70 s | 0.49 s; 0.41 s | **0.81 / 1.17 s; 0.84 / 1.11 s** |
| Gemini (after) | 1.05 / 1.21 s; 1.01 / 1.06 s | 0.45 s; 0.38 s | **1.50 / 1.62 s; 1.39 / 1.51 s** |

The partner gets the learner's words about 0.6–0.7 s later, and the slowest turn stays near 1.6 s.

**Gemini on WebM/Opus** (Chrome's recording format; the owner's files converted with ffmpeg, run B): accepted for all four files, finish STOP, 1.1–1.6 s; errors kept 8/9, 8/8, 4/6, 11/11. S3 kept fewer than the m4a originals (6/6). That was one call at 32 kbit/s, so it may be run-to-run variation or the lower bitrate; worth one more look before switching.

## 12. Normal fixture eval (text fixtures, Groq)

[Run 50302464209](https://github.com/jpitt017/fluency-app/actions/runs/50302464209): expected errors found **585/690 = 84.8%** (target ≥ 83%; task 43 was 84.8% too); protected-text violations **0**; duplicate fixes **0**; partner model rate 98% (159/162). The new `format_only` rule dropped 7 proposals in the whole run, all harmless: a capital letter (T2 "should" → "Should"), a rewrite that changed nothing (F10), and a hyphen (F31 "ten minute" → "ten‑minute"). No real fix was lost.

## Privacy-policy changes in plain words

- A new box at the top: Fluency Studio is for adults (18+). You confirm you are 18 or over when you sign up, and we save that and its date with your login. If you are under 18, stop using it and delete your data.
- Sub-processors: Groq now "provides feedback … and turns speech into text (as the main service, or as the backup and for word timings when Google is used)". New: **Google (Gemini API)** turns recordings into text. It processes them worldwide, including outside the UK and EU, under Google's Data Processing Addendum with the SCCs. It keeps them up to 55 days for abuse monitoring, not for training. Every request is marked not to be stored, so nothing stays in our own Google request logs. Our deletion covers our copies only.
- A new paragraph, "Speech recordings and international transfers": audio goes only to the two speech-to-text services, only for feedback, and may be processed outside the UK/EU.
- The terms say "Adults only (18+)"; the landing page and footer say "for adults (18+)".

## Owner TODOs (not done, not claimed)

1. **Google Cloud Data Processing Addendum**: confirm it is accepted for the Cloud project behind `GEMINI_API_KEY`. The privacy policy now says the transfer is covered by it.
2. **AI Studio logging / "API request storage"**: turn it off for that project. Every request already sends `store: false`, which overrides the setting, but turning it off as well is the belt-and-braces. Do not opt in to data sharing.
3. **Paid tier**: confirm the key's project has billing (Paid Services), so prompts and audio are not used to improve Google's products.
4. **`GEMINI_API_KEY` in Vercel** (production, server-only), then **`TRANSCRIPTION_PROVIDER=gemini`** when you are ready. I have not set either. Without the key, `gemini` falls back to Whisper on every call (`no_key`).
5. **Gemini terms on age**: read the current Gemini API Additional Terms and confirm that the 18+ self-declaration (sign-up box and one-time banner) is enough for you. The banner does not block older accounts.
6. **Groq transfer basis**: the new paragraph says transfers are "covered by the providers' data processing terms". Confirm that is true for Groq.
7. Look at the model page once (<https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite>). This session cannot fetch ai.google.dev.

## Not finished / caveats

- Time to feedback is +1.8 s (target ≤ +1.5 s), and there are 2 false corrections with gemini vs 1 with whisper (target 0). Both are reported above, not fixed: they come from the feedback step, and changing it was outside this task.
- `on weekends → at the weekend` and `or → but` are candidates for a guard on optional rewording in a later task.
- One speaker, four scripts. The WebM check is a single call per file, at a lower bitrate than real Chrome recordings.
- A correction that fixes a real error and also rewrites a time ("at 10:00 in night" → "at ten o'clock at night") is kept whole; only edits that are *only* a format change are dropped.

## Follow-up: Chrome WebM/Opus (what learners' browsers actually send)

[Run 50310379604](https://github.com/jpitt017/fluency-app/actions/runs/50310379604). Each S file was played into Chromium's fake microphone and recorded by the app's own MediaRecorder code (`scripts/transcription-eval/chrome-record.mjs`): `getUserMedia({ audio: true })`, `audio/webm;codecs=opus`, Chrome defaults. Result: Opus, 48 kHz, mono, about 130 kbit/s, with echo cancellation, noise suppression and auto gain on. The same run also tested two variants and the original m4a: the same Opus bytes remuxed to Ogg (container and MIME type), and a 16 kHz FLAC decode (codec and bitrate). 3 runs each.

**Transcription eval** (errors kept of 34; silently fixed; misheard):

| Audio | Whisper turbo | Gemini 3.5 Flash-Lite |
|---|---|---|
| m4a (original) | 26 · 4 fixed · 4 misheard | 32.3 · 0 · 1.7 |
| **Chrome WebM** (as the app sends it) | **27 · 3 · 4** | **32.7 · 0 · 1.3** |
| same Opus in Ogg | 27 · 3 · 4 | 32.7 · 0 · 1.3 |
| decoded to 16 kHz FLAC | 27 · 3 · 4 | 33 · 0 · 1 |

Gemini accepted `audio/webm` every time (finish STOP, 0 failed calls, ~1,013 audio tokens a file as for m4a), with a median of 1.2 s a file. WebM is **not worse** than m4a, so nothing was changed: the MIME type, container, bitrate and sample rate are fine as they are. The 4/6 on S3 in run B's "WebM check" came from my own ffmpeg re-encode at 32 kbit/s, not from what Chrome sends.

**End-to-end on Chrome WebM** (3 runs, full speaking feedback):

| | Whisper | Gemini |
|---|---:|---:|
| Errors in the transcript | 27/34 | **32/34** (worst run 31) |
| Errors in "Fix these" | 12.3 | 12.3 |
| Errors fixed in Better | 24.7/34 | **29/34** (worst run 28) |
| Fallbacks | — | **0 of 12** |
| Time to feedback, median / slowest | 10.66 / 13.53 s | 9.65 / 12.86 s |
| Transcription alone, median / slowest | 1.23 / 1.54 s | 1.35 / 1.52 s |
| Part 3 whole turn, median / slowest | 1.33 / 1.61 s | 1.47 / 2.05 s |

Whisper is slower on WebM than on m4a (1.2 s vs 0.5 s median), so with real browser audio Gemini adds only about 0.1 s of transcription time. In this run Gemini's feedback was even 1 s *faster* at the median, which shows how much the feedback step's Groq time varies between runs. The m4a runs' +1.8 s was mostly that variation plus Whisper's faster m4a path.

Edits outside the scripted errors are the same patterns as on m4a: "on weekends → at the weekend" (both providers), "or → but" (gemini), and the scripted "we have → had" error that both hear as "very". Two new ones, both Whisper-only: "Or you can cook…" → "You can cook…" (drops a word) and, once, "the hour exams" → "the our exams" (the feedback step wrote an error back in).
