# Week 5: short clips for the listening language questions

**Status:** plan only, 2 January 2027. No code yet.

**In short:** two questions need a clip, L5-X1 and L5-X2. Both clips are one whole sentence of
the approved Week 5 recording. The code to play them exists; only two lines of data and the
tests are missing. Nothing must be recorded.

## 1. How Weeks 1–4 do it

Each week has two questions with the step "Language". Above each one there is a button,
"Listen to the clip". It plays one sentence of the week's own track. There is no separate file.

1. `LISTENING_CLIP_LINES` in `lib/curriculum/listening-clips.mjs` has part of one sentence for
   each question. The file is used on the server only.
2. The track was made one sentence at a time, and its captions have one cue for each sentence.
   `listeningClipRanges()` finds the cue with that line and takes its start and end. It adds
   0.05 s before and 0.08 s after, which is less than the silence between two sentences.
3. `load-listening-clips.ts` reads the captions on the server, and only for a released track.
4. The page sends the browser a start and an end for each question. `ListeningClip.tsx` plays
   that part of the track.

If a line is in no cue, or in more than one, there is no button. The learner still has the
whole track, and the page does not break.

## 2. What is missing in Week 5

- `LISTENING_CLIP_LINES` has no L5 line, so the two questions have no button. L5-X2 says
  "Complete from the clip", but there is no clip.
- Nothing warns about it. `tests/unit/task49c-listening-clips.test.mjs` reads Weeks 1–4 only.

Steps 2–4 already work for every week. The Week 5 track is approved and released (Course audio
run 65, 2 January 2027; recorded in run 57). It is 144 seconds long and has 50 cues for its 50
sentences. Week 5 is `draft`, so only teachers can open it.

## 3. Which questions need a clip

| Question | Clip | Cue | Speaker | Roughly |
| --- | --- | --- | --- | --- |
| **L5-X1** What did the man say to Gareth? | "The man told me that the speaker needed an update." | 16 of 50 | Gareth | 0:33, 3 s |
| **L5-X2** "He must ___ (2 words) why he can't hear it." | "He must be wondering why he can't hear it." | 43 of 50 | Gareth | 1:45, 3 s |

Each line is in exactly one sentence of the script. I checked this with the real caption code
and invented sentence lengths, so the times are estimates. The app takes the real times from
the captions; nobody types them in.

**No clip for the other eight** (L5-G1, L5-D1 to L5-D6, L5-I1). They ask about the whole
programme or about a detail, and the learner must find it in the track. A clip would show
where the answer is. Weeks 1–4 do the same.

## 4. The code

One small PR, with no database change and no new component:

1. Add to `LISTENING_CLIP_LINES`:
   - `'L5-X1': 'The man told me that the speaker needed an update'`
   - `'L5-X2': "He must be wondering why he can't hear it"`
2. In `task49c-listening-clips.test.mjs`, read every week that has a listening script, through
   `lib/curriculum/content/week-details.mjs`. Then Week 5 is tested as Weeks 1–4 are, and a
   Week 6 without its lines fails.
3. Add a test that the Week 5 page gives the browser the two times only, and no clip when the
   track is not released.

No change to the marking, the questions or the player.

## 5. No answer reaches the browser early

- The two lines stay in the server file. L5-X2's line has the answer in it, so browser code
  must never import that file. A test already checks this for the three player components.
- The browser gets numbers only: a start and an end. The page already removes the address of
  the captions.
- The right answer and the reason still come only from the marking route, after a Check.
- L5-X2's clip says the missing words aloud. That is the exercise, as in Weeks 1–4.

**One limit that exists today, in every released week:** the captions file is public and has
the same name as the track, with `.vtt` in place of `.mp3`. The page never shows it, but a
person who guesses the address can read the script. The clips do not change this. To close it,
the captions must move to a private place, for all weeks, in a separate task.

## 6. Recording

**Nothing to record.** The clips are parts of the approved track, so the voice and the volume
are the same, and there is no new file to approve or release.

Record again only if a clip sounds cut or unclear when a teacher listens. Then the track is
recorded again through the usual steps, and the clips follow its new captions.

## 7. Before it is finished

1. All unit tests, type check, lint and build pass.
2. A teacher opens the Week 5 listening page and plays both clips. Each one must be the
   whole sentence, with nothing from the sentence before or after. This is the only check of
   the real times: this plan was written without access to the recording or its captions.
3. Week 5 stays `draft`. The owner decides when to publish it.

**To undo it:** remove the two lines. The buttons disappear and nothing else changes.
