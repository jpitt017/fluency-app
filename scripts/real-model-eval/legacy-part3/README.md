# Legacy Part 3 partner pipeline (eval baseline only)

Byte-for-byte copies of `lib/b1b2/{part3-feedback,part3-partner-guard,part3-partner-behaviour,chat-language}.mjs`
from `main` at 537fd3d (before task 41). `legacy-turn.mjs` replays the recorded
turn route's reply logic from that commit. The real-model eval runs it next to
the current pipeline so the model-vs-fallback rate is measured before and after
on the same day, with the same model and scripts. Nothing in the app imports
these files. Delete this folder once the comparison is no longer needed.
