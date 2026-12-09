# Learner audio: recorded file, or nothing

The browser voice (`window.speechSynthesis`) sounds different on every device —
robotic on one machine, a different accent on the next — so the same model answer
was a different speaker for every learner. Recorded audio is now the only source
for the clips that teach pronunciation.

## Rule

1. **Recorded file only** for anything that models the target English: speaking
   model answers, shadowing chunks, listening tracks, the improved answer, and
   conversation replies. If the file is missing or fails to load, the learner sees
   **“Audio coming soon.”** — never a substitute voice.
2. **British voice or text only** for the few short TTS controls that remain
   (“Say it”, a vocabulary card, a single word in speaking feedback). They set
   `lang = 'en-GB'`, use a device voice that is actually `en-GB`, and if the device
   has no British voice the control is not shown: the learner keeps the written
   form and the IPA.

There is no `en-US` fallback, no “any English voice” fallback and no default
voice anywhere in `lib/b1b2/speech.ts`.

## Every TTS site, before and after

| Site | Before | Now |
| ---- | ------ | --- |
| `components/b1b2/SpeakingModelPlayer.tsx` | Whole player switched to `speechSynthesis` when `audioUrl` was null or the clip errored | Recorded file only; missing → “Audio coming soon.” |
| `components/b1b2/ShadowingLab.tsx` | `speakPhrase` for the model, “temporary computer voice” label, TTS on audio error | Recorded file only; missing → “Audio coming soon.”, no dead Listen button |
| `components/b1b2/ListeningTrialPlayer.tsx` / `src/app/week/[n]/page.tsx` | Already file-only; page said “Audio coming soon.” when there was no track | Unchanged (no TTS ever) |
| `components/b1b2/ImprovedAnswerCard.tsx` + `playImprovedAnswerTts` | Server TTS, falling back to browser speech with a “Computer voice” badge | Server TTS file or “Audio coming soon.”; the browser voice is never used |
| `components/labs/ConversationalSpeakingLab.tsx` | Always `playAudioOrSpeak(null, reply)` | British device voice only; the Listen button is hidden without one |
| `components/b1b2/FeedbackBits.tsx` (`SayItBox`, `FormBox`) | `speakPhrase(…, 'en-GB')` with a fallback voice | British voice only; Listen hidden without `en-GB` |
| `components/b1b2/SpeakingFeedbackDetails.tsx` (`SoundPractice`) | Same fallback | British voice only; Listen hidden without `en-GB` |
| `components/b1b2/VocabularyPractice.tsx` (`play`) | Raw `SpeechSynthesisUtterance` when the card had no clip, labelled “Temporary computer voice” | Recorded clip, else British voice, else no Listen button |
| `lib/b1b2/speech.ts` (`pickVoiceForLang`) | Fell back to any English voice, then to any voice | Removed; `pickBritishVoice` returns `null` when there is no `en-GB` voice |

## What the learner sees when a clip is missing

> Audio coming soon.

That line appears in the speaking model player, the shadowing lab, the improved
answer card and the listening section. The text (transcript, model script,
sentence) stays on screen, so the step is still usable.

## Tests

- `tests/unit/learner-audio.test.mjs` — a fake browser records every
  `speechSynthesis.speak` call. With a missing clip there are zero calls and
  “Audio coming soon.” renders; with only an American voice `speakPhrase`
  returns `no-british-voice`; with `en-GB` it speaks with `lang = 'en-GB'`.
- `tests/unit/learner-week-ui.test.mjs`, `say-it`, `vocabulary-word-groups`,
  `cambridge-writing-speaking` — assert the labels and the British-voice gate.
- `tests/e2e/core-loop.spec.mjs` — the free-practice lab shows the coming-soon
  line, with no Listen button and zero speech calls.
