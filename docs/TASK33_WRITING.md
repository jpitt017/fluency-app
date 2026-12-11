# Task 33 — writing plans and feedback

The changes are in the shared writing lab and marking pipeline, not a Week 3
special case. The repository currently bundles four full weekly writing tasks;
the content check covers all four. Weeks 5–32 use the same writing components
and feedback rules wherever writing is available; this change does not publish
or invent missing weekly tasks. No migration or production data access.

## Week 3 replay

The full private Draft 2 and its historical provider response were not supplied.
The offline fixture reconstructs a 97-word draft from the five supplied
fragments and supplies fixed provider proposals. The table compares the same
fixture through the base commit's validator and the updated validator.

| Band | Before | After |
| --- | ---: | ---: |
| Content | 5 | 4 |
| Style | 5 | 4 |
| Organisation | 4 | 4 |
| Language | 2 | 2 |

- **Before:** Good quoted “Welcom to the flat We is”. “Good job covering all
  the points! Just tidy up the language.” The teaching points were “Everyone
  have” → “Everyone has” and “very good” → “very well”. Corrected was withheld
  because not all proposed fixes could be verified. The spelling pair included
  the comma after each phrase.
- **After:** “You use ‘have to take’ correctly. First, change ‘flat We’ to
  ‘flat. We’.” The ranked list starts with that full stop, then “We is very
  happy” → “We are very happy”, then “in Saturday” → “on Saturday”. All verified
  fixes are applied to Corrected, including “Welcome to the flat. We are very
  happy…” and “very well”. The list shows “arange togther” → “arrange together”
  without the comma; the corrected draft itself retains the comma.

## Test changes

- The existing Labs browser spec now looks for the one combined plan, readable
  paragraph headings, the original saved-note inputs, and a separate writing
  box. It still checks that Use inserts only a frame and that the model is
  withheld until a check. The phone spec adds a 375 px Week 3 test on the
  existing pooled, job-local stack: one plan, exact inserted text and caret,
  and no marking request for a copied draft.
- The curriculum test checks the human-readable headings, accepts the separate
  Week 3 requests line, and checks each target word against the actual frames
  and grey examples. The frame test now preserves an internal blank so that
  “You mustn't… because…” doesn't insert the ungrammatical “You mustn't because”.
- The writing validator tests still check evidence-based praise and band
  calibration, but no longer require praise for every area when the candidate
  quote overlaps an error. The new fixture checks both omissions and a
  positively verified form, ranking, all-or-nothing correction, bands and
  unpunctuated spelling pairs.
- The week-output route harness loads the shared example checker and the actual
  fixture fields. A direct request with copied text now asserts 422, no model
  unlock, and no saved draft or week completion; existing counting assertions
  are unchanged.
- CI check-run `149816574062` annotated the older 375 px Week/Labs phrase spec:
  it opened Draft 1 to look for the removed duplicate plan. It now opens the
  single Plan step and verifies that Use shows the writing box with the frame,
  its internal blank intact. The grey-example, uniqueness and width checks
  remain.
