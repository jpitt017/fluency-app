# Task 32 — speaking feedback quality

Applies to the shared evaluation pipeline for all weeks and Parts 2, 3 and 4.
No migration or production database access. No audio release flags changed.

## Regression examples

The verbatim T1/T2/T3 transcripts and provider proposals are in
`tests/fixtures/speaking/task32.mjs`. Tests exercise the production schema with
fixture provider output, not a live AI call.

- T1: `but finish I'm going to finish at 11 o'clock` → `but the music has to stop at 11 o'clock`; `people can use er, the washing machine` → `people can't use the washing machine`, explicitly labelled **Did you mean…?**; correct wet-laundry wording retained. Question order, dinner article and morning preposition corrected. Five cue points have transcript evidence. Must remains correct; have to and missing should are tips, not invented errors.
- T2: `And for instance, safety and hygiene. If you wear protective clothing.` → `For instance, safety and hygiene matter if you wear protective clothing.`; the conditional `if you wear` is preserved (the owner rejected changing it to `if you must wear`); valid prevent/uniform sentences untouched; er/um removed only in Better; `don't meet, see clients` → `don't see clients`. The evaluation protects `as maybe you don't` rather than the whole `as maybe you don't meet` span, so this approved cleanup is not a protected-text violation; `if you don't meet` remains prohibited. Already-used should is not suggested as a next step.
- T3: `I have went twice before` → `I've been there twice before`, not gone. Full expected version: “Next year I am going to Spain. I've been there twice before. I travelled to France last summer. It was better than my friend says. We should visit my family too.” Completed-visit been is shared with writing.

## Safety gates

- Model corrections are proposals: sentence token overlap, correct-construction
  guards, deletion-only checks, shared explanation/edit validation and authored
  grammar rules validate them. Invalid proposals withhold Better, rather than
  leaving a half-corrected answer.
- Clean-up of fillers and known self-correction patterns is separate from the
  three ranked real errors. The transcript is never cleaned for display.
- Cue coverage is now in the system prompt’s JSON contract (previously only an extra user instruction, conflicting with the exact system schema). The provider judges cue coverage by meaning; code checks that evidence is
  actually in the transcript, tolerating fillers and punctuation. Unverifiable
  paraphrases cannot earn ticks.
- Practice uses the corrected sentence, with the original displayed below.
  Interactive communication is only shown with Part 3 interaction feedback.
- Evaluation cache version bumped so old feedback is not reused for new checks.

## Tests updated, and why

- Learner-audio and Say it: British device voices were previously expected to
  speak. They now must never speak; a source-tree guard forbids device synthesis.
- Pronunciation: a missing target phrase was previously expected to be flagged.
  It now cannot be flagged without an actually spoken low-confidence word;
  returned flags also carry their source sentence.
- T3 correction fixtures: old expected “gone twice before” was wrong for
  completed visits; tests now require been, with a deliberately wrong provider
  proposal to prove the guard fixes it.
- Server TTS: requests now include real Headers and the harness allows the new
  crypto dependency. Cached replays must succeed without spending more quota;
  new syntheses remain subject to daily/monthly caps.
- Browser speaking fixtures now carry explicit corrected-version data rather
  than relying on a model rewrite adding ideas. Disabled audio is hidden, not
  a dead button that must be clicked first. Recording, persistence, phone-step
  and scroll assertions remain.
- Recorder/schema unit harnesses register new pure/helper imports; assertions
  about microphone lifetimes and recording privacy are unchanged.

## E2E annotation fixes

Read from check run `149533806991`, not dismissed as pre-existing:

- WebKit's repeated HEAD capability requests reported access-control page errors
  during reload. An initial shared GET reduced but did not eliminate the navigation error (check run `149545028582`). The final fix projects a public boolean from the dynamic server layout; capability detection now makes zero background requests. Keys stay server-only.
- The vocabulary fixture installed a device voice to make Listen visible. It now
  explicitly enables the public server-audio capability in HTML and React Flight.
  Its service worker is blocked because worker navigation fetches bypass the
  interception (check runs `149555809216` and `149564308482`). The test asserts
  the projected flag is true, then still requires Listen to be visible.
- The pilot fixture expected an unsupported stylistic rewrite with added ideas.
  With no verified corrections, it now expects no Better card and checks the
  actual report remains in the transcript.
- The desktop word-box test read gap and panel rectangles in separate browser
  round trips while focus could scroll the page. Both rectangles are now read
  atomically; below-gap and horizontal-anchor requirements are unchanged.

## Task 31 boundary

`WeekSpeakingSupport.tsx`, speaking-page layout and the Part 3 partner component
are intentionally not edited while Task 31 owns them. The requested retry-copy,
empty Take with you UI and “Your first recording counts…” wording in that file
remain for integration with Task 31. Required copy is:

- `Record try 2. Try the three fixes above.` and `Checks left: N`.
- `Your first recording counts for Week N.`
- Hide Take with you when empty; do not show Structure 1/2 optional placeholders.

This is an explicit outstanding scope item, not claimed as implemented.
