# Speaking transcription (verbatim)

The speaking pipeline transcribes what the learner **actually said**. The
transcript is evidence for feedback — it keeps grammar and vocabulary errors
("he go", "I have went", "more better"), false starts and fillers, and it is
never corrected by the speech-to-text step. Sentence breaks come from the
provider's own segmentation; nothing is re-punctuated or repaired on the way
in. Speech-to-text slips that the model does spot are handled separately in
`transcriptionFixes` and stripped by `cleanTranscriptionArtifacts`.

All week and lab call sites share one helper so the settings cannot drift:

- `lib/b1b2/verbatim-transcription.mjs` — `TRANSCRIPTION_SETTINGS` and
  `transcribeVerbatim(groq, file)`, called directly by
  `/api/speaking/evaluate`, `/api/week/speaking/check` and
  `/api/speaking/part3/turn`.
- `lib/b1b2/transcription.ts` — the thin `transcribeAudio(file)` wrapper
  (used by `/api/speaking/transcribe` and issue reporting) that returns the
  sanitized verbatim text from the same helper.

## Provider settings (Groq, whisper-large-v3-turbo)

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
