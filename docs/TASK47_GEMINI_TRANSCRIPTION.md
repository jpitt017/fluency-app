# Task 47 — Gemini 3.5 Flash-Lite transcription (strict verbatim) with Whisper turbo in parallel

Status: in progress on branch `claude/funny-mendel-oh6kd9`. **Not merged. The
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
