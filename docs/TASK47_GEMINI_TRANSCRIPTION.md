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
