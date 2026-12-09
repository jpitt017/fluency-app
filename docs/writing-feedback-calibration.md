# Writing feedback calibration (Task 26)

The four learner-facing area names are **Did you answer the task?**, **Right style for the reader?**, **Easy to follow?**, and **Grammar and words**. Every band remains labelled as an estimate, not an official Cambridge score.

## Before / after

Bands are listed in the area order above, out of 5.

| Text | Before | After | Fits the B1 Preliminary scale? |
| --- | --- | --- | --- |
| Week 1 run-on phone example (`week1-run-on-sentences`) | 1 / 1 / 1 / 1 (reported failure) | **3 / 3 / 3 / 2** | Yes: relevant personal narrative, basic event linkers and an understandable main idea; frequent verb/preposition/punctuation errors keep Language at 2. Content is also capped at 3 because the text is under 80 words. |
| Week 3 flatmate email (`calibration-week3-email`) | 1 / 1 / 1 / 1 (synthetic flat-profile regression input) | **3 / 3 / 3 / 2** | Yes: the greeting, shared-flat details and advice are relevant and mostly understandable; modal and agreement errors affect Language. Content is capped at 3 for length. |
| Week 4 place article (`calibration-week4-article`) | 1 / 1 / 1 / 1 (synthetic flat-profile regression input) | **3 / 3 / 3 / 2** | Yes for a basic B1 article: a clear recommendation with sequence and reasons. Limited range and cohesion keep it at the middle bands rather than 4–5. Content is capped at 3 for length. |

The two additional cases are deterministic regression inputs, not recordings of historical provider output. The Week 1 before score is the observed learner report.

## Safeguards

- The system prompt explicitly separates task relevance, style, organisation and language, and anchors an understandable but error-filled B1 answer near 3/3/3/2 rather than 1/5 everywhere.
- `calibrateFlatB1Bands` is a narrow deterministic safety net: it only changes a flat profile where **every** area is 1–2, the text has at least 45 words and 25 distinct words, there is a connecting word, and the text is a clearly personal narrative or shares at least two content words with the prompt. It raises only the middle bands (Language to 2, the others to 3). Tiny fragments and non-flat profiles are unchanged.
- The under-length Content cap note is emitted only when the cap actually lowered the model's Content score.
- Each area card has one band and one **Good** note. Good notes quote exact learner language once per card, preferring real linkers or verb phrases (for example “Since then” and “I've been living”), rather than generic praise.

## Verification scope

The fixtures run through the real validator in `tests/unit/writing-feedback-quality.test.mjs`. They prove the deterministic calibration and display contracts, including the Week 1 example in every week 1–32. They do **not** prove how a future live provider will score unseen texts; live prompt evaluation remains a separate check. No live database or provider call was used for this report.
