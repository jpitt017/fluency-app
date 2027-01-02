# Writing feedback calibration (Task 26)

The four learner-facing area names are **Did you answer the task?**, **Right style for the reader?**, **Easy to follow?**, and **Grammar and words**. Every band remains labelled as an estimate, not an official Cambridge score.

## Before / after

Bands are listed in the area order above, out of 5.

| Text | Before | After | Fits the B1 Preliminary scale? |
| --- | --- | --- | --- |
| Week 1 run-on phone example (`week1-run-on-sentences`) | 1 / 1 / 1 / 1 (reported failure) | **3 / 3 / 3 / 2** | Yes: relevant personal narrative, basic event linkers and an understandable main idea; frequent verb/preposition/punctuation errors keep Language at 2. Content is also capped at 3 because the text is under 100 words. |
| Week 2 Marta/Sam advice letter (`marta-week2-advice-letter`, `calibration-week2-advice-letter`) | 4 / 4 / 4 / 4 (reported by the owner from their own test) | **3 / 3 / 3 / 2** (flat 1/5 synthetic safety-net check) | Yes: the letter gives a relevant goal, arrangement, next step, back-up plan and advice question for Sam. Limited future/conditional control and frequent verb-form, article and preposition errors keep Language at 2; cohesion remains basic. The live 4/5 report is not reproduced offline, so the fixture proves the deterministic response to a flat low profile, not a live provider score. |
| Week 3 flatmate email (`calibration-week3-email`) | 1 / 1 / 1 / 1 (synthetic flat-profile regression input) | **3 / 3 / 3 / 2** | Yes: the greeting, shared-flat details and advice are relevant and mostly understandable; modal and agreement errors affect Language. Content is capped at 3 for length. |
| Week 4 place article (`calibration-week4-article`) | 1 / 1 / 1 / 1 (synthetic flat-profile regression input) | **3 / 3 / 3 / 2** | Yes for a basic B1 article: a clear recommendation with sequence and reasons. Limited range and cohesion keep it at the middle bands rather than 4–5. Content is capped at 3 for length. |

The additional cases are deterministic regression inputs, not recordings of historical provider output. The Week 1 before score and the Week 2 reported 4/5 bands come from the owner's own test text, not a learner's; the Week 2 before score was not reproduced by the offline validator. The Marta fixture is the exact 87-word text supplied from the phone; it is the owner's own test text, not a learner's. Its candidate repairs are intentionally mixed: the exact future repair keeps `I'll apply for jobs in hospitals`, the incorrect conditional explanation is replaced with the authored rule, and the incorrect article explanation is repaired. The top three teaching points are the goal infinitive, first-conditional negative and future main clause. Corrected applies all six verified minimal repairs—`Dear Sam, I'm Marta`, `to become`, `a first-aid course`, `I'll apply`, `If I don't get` and `worried about`—and changes nothing else. The run-together guard never splits after a subordinate clause such as when/if/after/before/as soon as/because/although, or before a comma followed by but/and/so. The separate comma-splice regression example, “I am starting first-aid course, I am going to get some experience”, is not part of the Marta text. The reported 4/5 profile remains 4/5 through the validator because calibration only applies to flat 1–2 profiles. A separate flat-1 calibration fixture uses the same letter to exercise the safety net.

## Safeguards

- Since January 2027 the prompt describes all five bands. For grammar, 3 means complete sentences with many wrong forms; 2 means that many sentences are not complete, even if the reader can guess the meaning. Many mistakes alone never give a 2. The table above is from before this change.
- After all checks, a grammar mark of 4 can become 5 and a 3 can become 4, in writing and in speaking, by the same rule (`lib/b1b2/writing-language-score.mjs`).
- A mark that the model does not give is asked for once more and then left out. It is never filled in with a 3.
- Clear paragraphs raise **Easy to follow?** to 3 at most.
- New feedback has `marksVersion`. Marks from different versions are never compared, and saved marks never change.
- The real check is the `marks` box of the **Real-model fixture evaluation** workflow: eight invented answers, 1 or 3 runs, with a stop at $0.30.
- `calibrateFlatB1Bands` is a narrow deterministic safety net: it only changes a flat profile where **every** area is 1–2, the text has at least 45 words and 25 distinct words, there is a connecting word, and the text is a clearly personal narrative or shares at least two content words with the prompt. It raises only the middle bands (Language to 2, the others to 3). Tiny fragments and non-flat profiles are unchanged.
- The under-length Content cap note is emitted only when the cap actually lowered the model's Content score.
- Each area card has one band and one **Good** note. Good notes quote exact learner language once per card, preferring real linkers or verb phrases (for example “Since then” and “I've been living”), rather than generic praise.

## Verification scope

The fixtures run through the real validator in `tests/unit/writing-feedback-quality.test.mjs`. They prove the deterministic calibration and display contracts, including the Week 1 example in every week 1–32 and the Week 2 Marta/Sam case with its authored future/conditional rules, complete Corrected text, ranked top three and quote-aware punctuation normalisation. They do **not** prove how a future live provider will score unseen texts; live prompt evaluation remains a separate check. No live database or provider call was used for this report.
