# Speaking transcription (verbatim)

The speaking pipeline transcribes what the learner **actually said**. The
transcript is evidence for feedback — it keeps grammar and vocabulary errors
("he go", "I have went", "more better"), false starts and fillers, and it is
never corrected by the speech-to-text step. Sentence breaks come from the
provider's own segmentation; nothing is re-punctuated or repaired on the way
in. Speech-to-text slips that the model does spot are handled separately in
`transcriptionFixes` and stripped by `cleanTranscriptionArtifacts`.

All week and lab call sites share ONE function so the provider and settings
cannot drift (task 47):

- `lib/b1b2/learner-transcription.mjs` — `transcribeLearnerAudio({ groq, file })`,
  called by `/api/speaking/evaluate`, `/api/week/speaking/check`,
  `/api/speaking/part3/turn` and `lib/b1b2/transcription.ts` (the thin
  `transcribeAudio(file)` wrapper used by `/api/speaking/transcribe` and issue
  reporting). All 32 weeks and every speaking part, Part 3 included, go
  through it.
- `lib/b1b2/verbatim-transcription.mjs` — the provider settings:
  `TRANSCRIPTION_SETTINGS` / `transcribeVerbatim(groq, file)` (Whisper) and
  `GEMINI_VERBATIM_INSTRUCTION` / `transcribeGemini(...)` (Gemini).

## Provider switch (task 47)

`TRANSCRIPTION_PROVIDER` (server environment variable):

| Value | What happens |
| --- | --- |
| unset / `whisper` (**default**) | Groq `whisper-large-v3-turbo` with the verbatim prompt, exactly as before task 47. Google is not called. |
| `gemini` | Gemini `gemini-3.5-flash-lite` (stable/GA) **and** Whisper turbo are called **in parallel**. Gemini's text is the transcript used for feedback. Whisper's `verbose_json` is used only for `duration`, `segments` (fluency: `fluencyFromWhisper`) and word timings/confidence (`wordConfidences`). |

Needs `GEMINI_API_KEY` (server only, never logged). Without it the gemini
setting falls back to Whisper on every call (`no_key`).

### Gemini settings

Audio inline (`inline_data`, codec parameters dropped from the MIME type),
`temperature: 0`, `thinkingConfig: { thinkingLevel: 'minimal' }`, and the
strict system instruction `GEMINI_VERBATIM_INSTRUCTION`: transcribe word for
word; keep every grammar, vocabulary and word-form mistake, repetitions and
self-corrections; never correct or complete; British spelling; numbers and
times as words, as spoken ("ten o'clock", "eight"), never "10:00"; no fillers
(um/er); output only the transcript. The text is pinned line by line in
`tests/unit/task47-gemini-transcription.test.mjs`: task 46 showed that Gemini
**without** this instruction returned only `<noise>` for a whole 52-second
recording in 2 of 3 runs.

`normaliseGeminiTranscript` strips tags (`<noise>`, `[inaudible]`), wrapping
quotation marks and line breaks; it never changes a word. Because
"10:00" vs "ten o'clock" cannot be told apart from the text, the feedback step
ignores format differences instead: `speakingCorrectionDropReason` drops an
edit that only changes how a time, number or US/British spelling is written
(`format_only`, `lib/b1b2/format-only-change.mjs`).

### Time limits

Whisper has 20 seconds for one recording, with at most one retry inside that time
(`lib/b1b2/groq-client.ts`). Gemini never gets more than 20 seconds; its usual limits are
in the fallback table below.

### Confidence mapping

`mapWordConfidences(geminiText, whisperWords)` aligns the two transcripts
(longest common subsequence on normalised words). Only words that **match**
keep Whisper's timing and confidence; a word Whisper heard differently gets
none, so a pronunciation flag can never land on it.

### Fallback to the Whisper transcript

| Reason | When |
| --- | --- |
| `no_key` | `GEMINI_API_KEY` is not set. |
| `gemini_error` | Gemini answered with an HTTP error or could not be reached. |
| `timeout` | Gemini took longer than 6 s for a clip up to 60 s (scaled: 9 s for 90 s, 12 s for 120 s; 12 s until Whisper reports the length). The Gemini request is aborted. |
| `empty` | Gemini returned no text (or no candidate). |
| `bare_tag` | Gemini returned only tags such as `<noise>` or `[inaudible]`. |
| `finish_reason` | `finishReason` was not `STOP` (e.g. `MAX_TOKENS`, `SAFETY`, `RECITATION`). |
| `too_short` | Gemini's transcript has under 60% of Whisper's words (when Whisper heard at least 5). |

If Whisper fails and Gemini answers, Gemini's text is used with no timings or
confidence (no flags, fluency from word count only). If both fail, the route
answers as it did before task 47.

Each call logs one line, `[transcription] {...}`: configured and used
provider, fallback reason, Whisper/Gemini/total milliseconds, word counts and
Gemini token counts. Never transcript text, audio or a key.

### Data

Learner audio goes only to Groq and Google (Gemini API, paid tier). Every Gemini
request carries `store: false`, which overrides the AI Studio project's
"API request storage" / logging setting (paid projects created from 26 October
2026 store requests by default), so learner audio and transcripts are never kept
in our project's request logs even if that setting is switched back on. A unit
test fails if any Gemini request, or any new file that calls the Gemini API,
lacks it (`tests/unit/task47-gemini-transcription.test.mjs`). Google
processes it globally (outside the UK/EU) under the Google Cloud Data
Processing Addendum and keeps prompts and responses for up to 55 days for
abuse monitoring, not for training. Our deletion covers our own copies only.
The Gemini API terms require users to be 18 or over, so the app is for adults
(18+). See `src/app/privacy/page.tsx` and `docs/TASK47_GEMINI_TRANSCRIPTION.md`.

## Whisper settings (Groq, whisper-large-v3-turbo)

| Setting | Value | Why |
| --- | --- | --- |
| `model` | `whisper-large-v3-turbo` | The provider's English-tuned large model; unchanged from the earlier pipeline. |
| `language` | `en` | English-only course, so the provider does not guess the language. |
| `prompt` | `VERBATIM_PROMPT` | Example-style text written *with* typical learner errors ("He go", "She don't", "We going", "can to park", "three friend", "the the", "I want that he help me", "We have wash") plus fillers. Whisper treats the prompt as the preceding transcript and copies its style, so it writes the learner's errors down instead of fixing them. No instruction sentences (a silent clip can echo them, task 34 B3); never the course scripts' exact phrases; ~75 tokens, under Groq's 224-token limit. Fillers are removed from Better by `cleanSpokenVersion`. Task 42 measures it with `scripts/transcription-eval/run.mjs`. |
| `response_format` | `verbose_json` | Returns `duration`, `words` and `segments`, not only `text`. |
| `timestamp_granularities` | `['word', 'segment']` | Word timing feeds word-level confidence for the pronunciation flags ("words that were hard to understand"); segment timing keeps the existing fluency words-per-minute and pause figures. |
| `temperature` | `0` | Deterministic transcription for a fixed recording. |

`transcribeVerbatim` returns the raw verbose result; `verbatimText(result)`
extracts the text and `wordConfidences(result)` normalises per-word
confidence (`probability` per word, falling back to `exp(avg_logprob)` at the
word's segment midpoint, else `null`). When a mock or an older response only
carries `text`, everything downstream still works — confidence-based flags are
simply skipped and only key-phrase mismatches can flag a word.

## What the transcript feeds

1. **Feedback** — `evaluateSpeakingTranscript` scores and corrects the
   cleaned transcript; the fully corrected "Your words → Better" version is
   rebuilt from it with `applyAllCorrections`.
2. **Pronunciation flags** — `flagHardWords` reads word confidences plus the
   task/week key phrases, caps the list at three words, and never flags a word
   the learner used clearly (stopwords, fillers, ASR-repaired words and words
   without British IPA are skipped).
3. **Fluency** — `fluencyFromWhisper` keeps using `duration` and `segments`
   only; it is never presented as a pronunciation score.

There is no pronunciation score, no percentage and no accent judgement
anywhere in the speaking output; the AI prompt forbids it and the validator
strips it if a model still returns it.
