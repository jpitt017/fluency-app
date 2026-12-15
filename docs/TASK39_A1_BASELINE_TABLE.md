# Task 39 A1 — baseline per-expected-correction loss table

**Baseline:** PR #191 workflow run [49353088529](https://github.com/jpitt017/fluency-app/actions/runs/49353088529), generated 2026-12-14T20:14:16.818Z, code head e5acb54e8d7773724feb9c46d3368f39c6b7afc6. This is pre-change baseline evidence; it is separate from PR #193 post-change run 49506300245.

**Scope:** primary same-provider/same-verifier runs only, three runs per fixture. Groq openai/gpt-oss-120b and OpenAI gpt-4.1-mini. F1–F22 plus T1–T3: 169 expected spans × 3 = 507 expected-span/run slots per provider. This table is generated from the 12 compressed diagnostic comments on PR #191, using each run’s ledgerEvidence, expected spans, and final Better match.

## How to read a run cell

- K: expected accepted form is in Better, and a raw proposal matching an accepted form is present.
- K*: expected form is in Better, but the raw diagnostic has no proposal that matches an accepted form; the successful repair’s origin is not directly represented in the stored proposal list.
- N: no proposal overlaps the expected span.
- PØ: one or more overlapping proposals exist, but none produces an accepted form for this expected correction.
- G(reason): a fixing proposal was rejected by the shared validator/guard. The parenthesized value is the recorded rejection reason; week_structure_correct is the week-structure guard. G(unlinked) means the old ledger classified it as validator-dropped, but no rejection record can be tied to that expected span by token-boundary phrase matching.
- V†: the saved ledger classifies a fixing proposal as lost at verification, and that run has at least one non-accepted verifier decision or nonzero rejection count. The dagger matters: the baseline diagnostic records verifier decision IDs/verdicts but not the proposal text for each ID, so the exact per-span decision is inferred, not directly linked.
- ?V: the saved ledger puts the loss in its verifier bucket, but the run has no non-accepted verifier decision/count. Treat this as stage-unattributed; the exact edit may have been lost during candidate selection/overlap or elsewhere before Better.
- A: verifier-accepted fixing proposal, but it did not land in Better (composition/application loss).
- U: fixing proposal was accepted, but Better was unavailable.
- VF: verifier/provider failure caused fail-closed rejection. There are no VF slots for these two providers.

The current ledger’s run-slot totals are preserved below. The per-row evidence exposes two attribution caveats: one Groq G(unlinked) (F12, run 2) was only linked by the old ledger’s substring-based matcher—`recommend visit` was associated with an `ambiguous_source` rejection for `is`, which is not a token-boundary match. Seven ledger-labelled verifier-loss slots are marked ?V because those runs have no non-accepted verifier decision/count. The other 12 ledger-labelled verifier-loss slots are V†: their runs have a non-accepted verifier signal, but the missing decision-ID-to-edit mapping still prevents exact per-span verdict attribution. Do not treat either marker as a human adjudication.

| Fixture | Expected correction (source → accepted form) | Groq runs 1 / 2 / 3 | OpenAI gpt-4.1-mini runs 1 / 2 / 3 |
|---|---|---|---|
| F1 | `is run` → `is to run` | K / K / G(unexplained_change) | K / K / K |
| F1 | `run half marathon` → `a half marathon` | ?V / PØ / G(unexplained_change) | K / K / K |
| F1 | `do more stamina` → `build up my stamina OR build more stamina` | ?V / PØ / G(unexplained_change) | PØ / PØ / PØ |
| F1 | `more hard` → `harder` | K / K / PØ | K / K / K |
| F1 | `If I don't work out` → `If it doesn't work out` | PØ / PØ / PØ | PØ / PØ / PØ |
| F1 | `do cycling` → `go cycling` | K / PØ / PØ | PØ / PØ / PØ |
| F1 | `I'm really look forward to finish` → `I'm really looking forward to finishing` | K / K / K | K / K / K |
| F2 | `more better` → `better` | K / A / K | K / K / K |
| F2 | `better travel` → `better to travel` | K / A / K | K / K / K |
| F2 | `When you will plan` → `When you plan` | K / K / K | K / K / K |
| F2 | `can to book` → `can book` | K / K / K | K / K / K |
| F2 | `I go to Madrid` → `I went to Madrid` | K / K / K | K / K / K |
| F2 | `and book train tickets early` → `and booked train tickets early` | K / K / K | K / K / K |
| F2 | `it were very easy` → `it was very easy` | K / K / K | K / K / K |
| F2 | `don't like plan` → `don't like planning` | PØ / PØ / PØ | PØ / PØ / PØ |
| F2 | `want explore` → `want to explore` | K / K / K | K / K / K |
| F2 | `a small plan with free time are the best way` → `a small plan with free time is the best way` | K / K / K | K / K / K |
| F3 | `places becomes` → `places become` | K / K / K | K / K / K |
| F3 | `because social media` → `because of social media` | V† / V† / K | ?V / ?V / ?V |
| F3 | `easy for travel` → `easy to travel` | K / K / K | K / K / K |
| F3 | `cities in Europe is` → `cities in Europe are` | A / A / A | K / K / K |
| F3 | `This make` → `This makes` | K / K / K | K / K / K |
| F4 | `before relax` → `before relaxing` | K / PØ / PØ | K / K / K |
| F4 | `I probably put on` → `I'll probably put on` | N / N / N | N / N / K |
| F4 | `do pasta` → `make pasta OR cook pasta` | K / K / K | N / N / K |
| F5 | `spend` → `spent` | K / K / K | K / K / K |
| F5 | `was become` → `became` | K / K / K | K / K / K |
| F5 | `destiny` → `destination` | K / K / K | K / K / K |
| F5 | `who likes` → `who like` | K / K / K | K / K / K |
| F5 | `cathedral, who was builded` → `cathedral which was built OR cathedral that was built` | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) | N / G(week_structure_correct) / N |
| F5 | `builded` → `built` | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) |
| F5 | `A busy market holds` → `is held` | K / K / K | K / K / K |
| F5 | `nice memories` → `souvenirs` | N / N / PØ | N / V† / K |
| F5 | `listen music` → `listen to music` | K / K / K | K / K / K |
| F5 | `more quiet` → `quieter` | G(overlap) / G(overlap) / G(overlap) | K / K / K |
| F5 | `most pretty` → `prettiest` | K / K / K | K / K / K |
| F6 | `want change` → `want to change` | K / K / K | K / K / K |
| F6 | `intend to studying` → `intend to study` | K / K / K | K / K / K |
| F6 | `in next week, Monday` → `next Monday OR on Monday next week OR next week on Monday` | G(content_word_deletion) / G(unexplained_change) / G(unexplained_change) | K / K / K |
| F6 | `buyed` → `bought` | K / K / K | K / K / K |
| F6 | `my best design` → `my best designs` | G(unexplained_change) / V† / N | PØ / K / K |
| F6 | `I will applying` → `I'll apply OR I will apply` | K / K / K | K / K / K |
| F6 | `practice more better` → `practice more OR practice better` | K / K / K | K / K / K |
| F6 | `If I have more time, I'd` → `If I had more time, I'd OR If I had more time, I would` | V† / K / K | K / K / K |
| F6 | `looking forward to start this new adventure and learn` → `looking forward to starting this new adventure and learning` | K / K / PØ | K / K / K |
| F7 | `in the coast` → `on the coast` | K / K / K | K / K / K |
| F7 | `is held on September` → `is held in September` | K / K / K | K / K / K |
| F7 | `tradition is make` → `tradition is making OR tradition is to make` | K* / K* / PØ | K / K / K |
| F7 | `on the square` → `in the square` | PØ / PØ / PØ | PØ / PØ / PØ |
| F7 | `It started in 1882 by` → `It was started in 1882 by OR Work on it began in 1882` | K / K / G(unexplained_change) | K / K / K |
| F7 | `they are still finish it` → `it is still being finished OR is still being finished` | K / K / K | K / K / K |
| F7 | `the most nice` → `the nicest` | K / K / K | K / K / K |
| F7 | `for walk and drink coffee` → `for walking and having a coffee OR for walking and drinking coffee` | G(unexplained_change) / K / G(unexplained_change) | G(unexplained_change) / K / G(unexplained_change) |
| F7 | `I recommend to visit` → `I recommend visiting` | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| F7 | `people who likes` → `people who like` | K / K / K | K / K / K |
| F7 | `there is always much people` → `there are always lots of people OR there are always many people` | K / K / K | K / K / K |
| F8 | `am stay` → `am staying` | K / K / K | K / K / G(unexplained_change) |
| F8 | `Probably I will cook cooking` → `I'll probably cook OR I will probably cook OR Probably I will cook` | K / K / K | K / K / K |
| F8 | `in Netflix` → `on Netflix` | K / K / K | K / K / K |
| F8 | `go to restaurant` → `go to a restaurant` | K / K / K | K / K / K |
| F8 | `don't have nowhere` → `don't have anywhere OR have nowhere` | K / K / K | K / K / K |
| F8 | `more easy` → `easier` | K / K / K | K / K / K |
| F9 | `young people usually has` → `young people usually have` | K / K / K | K / K / K |
| F9 | `the child's education` → `children's education OR the education of children` | PØ / PØ / G(unexplained_change) | N / N / N |
| F9 | `for they` → `for them` | K / K / K | K / K / K |
| F9 | `if they does not speak` → `if they do not speak OR if they don't speak` | K / K / K | K / K / K |
| F9 | `my best friend always change` → `my best friend always changes` | K / A / K | K / K / K |
| F9 | `likes to knowing` → `likes knowing OR likes to know` | K / A / K | G(unexplained_change) / G(unexplained_change) / K |
| F10 | `we would, eating, dinner` → `we would eat dinner` | K / K / K | K / K / K |
| F10 | `I never lived alone before` → `I had never lived alone before OR I'd never lived alone before` | K / K / K | K / K / K |
| F10 | `was cook` → `was cooking` | K / K / K | K / G(unexplained_change) / K |
| F10 | `get used to live` → `get used to living` | K / K / K | K / K / K |
| F10 | `I meet my best friend` → `I met my best friend` | K / K / K | K / K / K |
| F11 | `I live here for two years` → `I've lived here for two years OR I have lived here for two years` | K / K / K | K / K / K |
| F11 | `small so it has` → `small but it has` | N / N / N | N / N / N |
| F11 | `There is many` → `There are many` | K / K / K | K / K / K |
| F11 | `I like play` → `I like playing OR I like to play` | K / K / K | K / K / K |
| F11 | `we eating` → `we eat` | K / K / K | K / K / K |
| F12 | `more quiet` → `quieter` | K / K / A | K / K / K |
| F12 | `the beaches is` → `the beaches are` | K / K / K | K / K / K |
| F12 | `There is many` → `There are many` | K / K / K | K / K / K |
| F12 | `The buildings is` → `The buildings are` | K / K / K | K / K / K |
| F12 | `the most cheap` → `the cheapest` | K / K / K | K / K / K |
| F12 | `recommend visit` → `recommend visiting` | PØ / G(unlinked) / K | K / K / K |
| F12 | `people who likes` → `people who like` | K / K / K | K / K / K |
| F13 | `we spend five days` → `we spent five days` | K / K / K | K / K / K |
| F13 | `is hold` → `is held` | K / K / K | K / K / K |
| F13 | `was build` → `was built` | K / K / K | K / K / K |
| F13 | `can bought` → `can buy` | K / K / K | K / K / K |
| F13 | `who was amazing` → `which was amazing` | K / K / K | K / K / K |
| F13 | `can hearing` → `can hear` | K / K / K | K / K / K |
| F13 | `more quiet` → `quieter` | G(overlap) / G(overlap) / G(overlap) | K / K / K |
| F13 | `The most pretty` → `The prettiest` | K / K / K | K / K / K |
| F13 | `the better city` → `the best city` | K / K / K | K / K / K |
| F13 | `a old tradition` → `an old tradition` | K / K / K | K / K / K |
| F13 | `people who likes` → `people who like` | K / K / K | K / K / K |
| F14 | `If I would have known` → `If I had known` | K / K / K | K / K / K |
| F14 | `I wish I can speak Japanese` → `I wish I could speak Japanese` | K / K / K | K / K / K |
| F14 | `if I would have more time` → `if I had more time` | K / K / K | K / K / K |
| F14 | `I wish I would have more time` → `I wish I had more time` | K / K / K | K / K / K |
| F14 | `I am agree` → `I agree` | K / K / K | K / K / K |
| F14 | `She don't like` → `She doesn't like` | K / K / K | K / K / K |
| F15 | `I live in this neighbourhood since then` → `I've lived in this neighbourhood since then OR I have lived in this neighbourhood since then` | ?V / K / K | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| F15 | `was build in 1890` → `was built in 1890` | K / K / K | K / K / K |
| F15 | `was more easy than` → `was easier than` | K / K / K | K / K / K |
| F15 | `We would eating` → `We would eat` | K / K / K | K / K / K |
| F15 | `There is many tourists` → `There are many tourists` | K / K / K | K / K / K |
| F15 | `I don't know nothing` → `I don't know anything` | K / K / K | K / K / K |
| F16 | `If I would have known` → `If I had known` | K / A / A | K / K / K |
| F16 | `was damage in the storm` → `was damaged in the storm` | PØ / K / K | K / K / K |
| F16 | `more big than` → `bigger than` | V† / K / K | K / K / K |
| F16 | `I never tried sailing before` → `I had never tried sailing before OR I'd never tried sailing before` | V† / K / K | K / K / K |
| F16 | `There was much people` → `There were many people` | K / K / K | G(unexplained_change) / K / G(unexplained_change) |
| F16 | `explained me the results` → `explained the results to me` | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| F17 | `I live in Barcelona since two years` → `I've lived in Barcelona for two years OR I have lived in Barcelona for two years` | G(unexplained_change+half_fix_leftover) / G(unexplained_change) / G(unexplained_change+new_repetition+half_fix_leftover) | G(unexplained_change+half_fix_leftover) / G(unexplained_change+half_fix_leftover) / G(unexplained_change+half_fix_leftover) |
| F17 | `we eating` → `we eat` | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) | K / G(unexplained_change) / K |
| F17 | `can to relax` → `can relax` | K / V† / U | A / U / A |
| F17 | `I know have work` → `I don't have to work OR I don't have work OR I have no work` | K / PØ / PØ | V† / V† / A |
| F18 | `used to living` → `used to live` | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| F18 | `know have` → `now have OR I now have OR now I have` | K / K / K | G(unexplained_change) / K / K |
| F18 | `went to stay` → `used to stay` | N / PØ / PØ | K / ?V / K |
| F18 | `never had lived` → `had never lived OR I'd never lived OR I had never lived` | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) |
| F18 | `It take me a long time to getting used to` → `It took me a long time to get used to` | K / K / K | K / K / K |
| F18 | `I make some new friends` → `I made some new friends` | A / K / K | K / K / A |
| F18 | `I am living here for one year` → `I've been living here for a year OR I have been living here for a year` | PØ / PØ / PØ | PØ / PØ / PØ |
| F19 | `never had live` → `had never lived OR I'd never lived` | G(unexplained_change) / PØ / G(not_b1_words) | K / K / K |
| F19 | `used to walking` → `used to walk` | G(not_b1_words) / G(not_b1_words) / G(not_b1_words) | K / K / K |
| F19 | `I've make` → `I've made OR I have made` | G(multi_point) / G(multi_point) / K | K / K / K |
| F19 | `I move to Bristol` → `I moved to Bristol` | K / K / K | A / A / A |
| F19 | `would to meet` → `would meet` | K / K / K | K / K / K |
| F19 | `make a challenge` → `face a challenge OR faced a challenge` | G(missing_rule) / K / K | K / K / K |
| F19 | `am going to that club since one year` → `I've been going to that club for a year OR have been going to that club for a year OR I have been going to that club for a year` | PØ / PØ / PØ | PØ / PØ / PØ |
| F20 | `more quieter` → `quieter` | K / K / K | K / K / K |
| F20 | `is hold` → `is held` | K / K / K | A / A / K |
| F20 | `recommend to visit` → `recommend visiting` | K / G(unexplained_change) / G(unexplained_change) | G(unexplained_change+new_repetition) / K / K |
| F20 | `who loves` → `who love` | K / K / K | K / K / K |
| F20 | `who enjoys` → `who enjoy` | K / G(unexplained_change) / K | K / K / K |
| F20 | `should setting off` → `should set off` | K / K / K | K / K / K |
| F21 | `people wonders` → `people wonder` | K / K / K | K / K / K |
| F21 | `make exercise` → `do exercise OR exercise` | G(unexplained_change) / K / K | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| F21 | `very flexibility` → `very flexible OR flexible` | K / K / K | K / K / K |
| F21 | `wait for nobody` → `wait for anybody OR didn't wait for anybody OR did not wait for anybody` | PØ / PØ / PØ | PØ / PØ / PØ |
| F21 | `I move to a new town` → `I moved to a new town` | K / K / K | K / K / K |
| F21 | `more motivate` → `more motivation OR more motivated` | K / K / K | K / K / K |
| F21 | `used to going` → `used to go` | K / G(not_b1_words) / K | K / K / K |
| F21 | `I've join` → `I've joined OR I have joined` | K / K / K | K / K / K |
| F21 | `friends helps` → `friends help OR friends helped` | K / K / K | K / G(unexplained_change) / K |
| F21 | `more funny` → `more fun` | K / K / K | K / N / K |
| F22 | `walls meets` → `walls meet` | K / K / K | K / K / K |
| F22 | `is hold` → `is held` | K / K / K | K / K / K |
| F22 | `to decorating` → `to decorate` | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) | K / G(unexplained_change) / K |
| F22 | `was build` → `was built` | K / K / A | K / K / K |
| F22 | `It have` → `It has` | K / K / K | K / K / K |
| F22 | `more quieter` → `quieter` | K / K / K | K / K / K |
| F22 | `most nicest` → `nicest` | G(week_structure_correct+new_repetition) / K / G(week_structure_correct+new_repetition) | G(week_structure_correct) / G(week_structure_correct) / G(week_structure_correct) |
| F22 | `recommend to walk` → `recommend walking` | G(unexplained_change) / K / G(unexplained_change) | K / K / K |
| F22 | `views is` → `views are` | K / K / K | K / K / K |
| F22 | `people who loves` → `people who love` | K / K / K | K / K / K |
| F22 | `to avoiding` → `to avoid` | G(unexplained_change) / K / K | K / K / K |
| F22 | `can to take` → `can take` | K / K / K | K / K / K |
| T1 | `but finish I'm going to finish at 11 o'clock` → `but the music has to stop at 11 o'clock` | PØ / PØ / PØ | G(meaning_changed) / G(meaning_changed) / K |
| T1 | `people can use er, the washing machine` → `people can't use the washing machine` | PØ / PØ / PØ | PØ / PØ / PØ |
| T2 | `And for instance, safety and hygiene. If you wear protective clothing.` → `For instance, for safety and hygiene, you need to wear protective clothing.` | PØ / PØ / PØ | PØ / PØ / PØ |
| T3 | `I am go` → `I am going` | K / K / K | G(unexplained_change) / G(unexplained_change) / G(unexplained_change) |
| T3 | `have went` → `have been` | K* / K* / PØ | K / V† / V† |
| T3 | `will travelled` → `travelled` | K / K / K | K / K / K |
| T3 | `more better` → `better` | K / K / K | K / K / K |
| T3 | `friend say` → `friend says OR friend said` | K / K / G(unexplained_change) | K / K / K |
| T3 | `should to visit` → `should visit` | K / K / K | K / K / K |

## Reconstructed totals (507 slots/provider)

| Ledger outcome | Groq | OpenAI |
|---|---:|---:|
| Kept in Better | 363 | 397 |
| Model proposed none | 10 | 14 |
| Proposed, but no fixing form | 47 | 31 |
| Validator/guard dropped a fixing proposal | 64 | 46 |
| Verifier-dropped (ledger attribution; see dagger note) | 10 | 9 |
| Accepted but absent from Better (apply/composition) | 12 | 9 |
| Better unavailable | 1 | 1 |
| **Total** | **507** | **507** |

Validator reason matches in the row table (one match per outcome cell; overlapping reason records are deduplicated within that cell). The direct token-boundary-linked validator reasons account for 63 Groq slots and all 46 OpenAI slots; the remaining Groq validator-bucket slot is G(unlinked).

- Groq: unexplained_change 37; content_word_deletion 1; week_structure_correct 11; overlap 6; not_b1_words 5; multi_point 2; missing_rule 1; new_repetition 3; unlinked 1; half_fix_leftover 2.
- OpenAI: unexplained_change 34; week_structure_correct 10; new_repetition 1; meaning_changed 2; half_fix_leftover 3.

The 507-slot outcome totals are expected-span/run slots, not counts of raw correction proposals. They agree with the published baseline recall totals: Groq 363/507 and OpenAI 397/507. Human false-correction verdicts are separate and remain unadjudicated.
