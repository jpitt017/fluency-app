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
2. **British server audio or text only** for the few short TTS controls that remain,
   such as a single word in speaking feedback. If the server audio is off, the control
   is not shown: the learner keeps the written form. A device voice is never used, not
   even a British one.
3. **Recorded clip or no Listen button** for “Say it” in Learn it and for word cards.

There is no `en-US` fallback, no “any English voice” fallback and no default
voice anywhere in `lib/b1b2/speech.ts`.

## Every TTS site, before and after

This table is history: “Now” means before Task 32. Task 32 below removed every device voice.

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
  returns `no-british-voice`; with an `en-GB` device voice the result is the same, because
  a device voice is never used.
- `tests/unit/learner-week-ui.test.mjs`, `say-it`, `vocabulary-word-groups`,
  `cambridge-writing-speaking` — assert the labels and the British-voice gate.
- `tests/e2e/core-loop.spec.mjs` — the free-practice lab shows the coming-soon
  line, with no Listen button and zero speech calls.

## Say it clips (task 49c-audio)

Weeks 1–4 play the approved clips from the public `course-audio` bucket. Three
quick checks reuse a line's clip, and that line's words are on the page, so a
quick check never sends the clip's own address to the browser. It sends
`/api/week/grammar/say-it-audio?week=…&id=…`, and the server finds the clip.

## Task 32 — no device synthesis, including British device voices

This supersedes the device-voice exceptions above. `useBritishVoice` is a
compatibility name for **licensed server-audio availability**, not voice
selection. The dynamic server layout projects a public true/false HTML attribute;
capability detection makes no network request and never sends a key to the browser. All production source is scanned by `learner-audio.test.mjs`: any
use of the browser synthesis API fails the test.

| Button | Before Task 32 | After Task 32 |
| --- | --- | --- |
| Your words → Better: Listen | Server TTS, button still visible when disabled | Server British file; disabled/unavailable hides Listen |
| Week focus: Listen to the model | Device synthesis when modelAudioUrl missing | Recorded model first, else enabled server British TTS, else text only |
| Flagged word: Listen and repeat | Recorded URL only; missing target phrases could be flagged | Recorded URL first, else enabled server British TTS; only actually spoken low-confidence words |
| Practise these sounds: Listen to word | British device synthesis | Enabled server British TTS, else word/tip only |
| Record this sentence again: Listen | No model audio control; erroneous original was shown | Corrected sentence with server British audio if enabled; original below in small text |
| Part 3 partner: Listen again | British device synthesis via speakPhrase | Same shared helper now fetches server British audio; hidden when disabled; partner/layout files untouched |
| Say it / vocabulary | British device synthesis | Now recorded clips only; no clip means no Listen button |
| Free conversation | British device synthesis | Same shared server-file helper; no device fallback |

Server files use the approved British ElevenLabs voice and the existing
commercial-licence feature flag, authentication, deletion-generation fence,
2-new-files/day limit and monthly character limit. The owner supplies keys and
enables the flag. No flag was changed by this task. The server cache is bounded
to 100 private entries with a 60-second expiry, partitioned by user, data
generation, text and voice. Browser Blob caching is cleared with the existing
learning-data cache reset. No learner audio or text is put in public Storage.
