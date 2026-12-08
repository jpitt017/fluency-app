# Reading/listening detail-question audit — Weeks 1–4

Reviewed all 48 detail items against the full passage/script and every option. 31 items were flagged below. This draft audit recorded the owner's rewrite list; all 31 flagged items have now been rewritten (task 22b), so the table is kept only as the audit record.

**Criteria:** the answer should require this particular text; wrong options should draw on actual details in it, not invented people, events, numbers or claims. Recombining real details is acceptable. True/False labels are exempt from the distractor-source test; the claim must still require the source. A plausible real-world guess is not proof, so common-knowledge risks are distinguished from definite unsupported options.

The requested L4-D6 market-location replacement is already applied and passes this audit. The previous seasonal question was answerable from Christmas alone. No other question, gloss check or marking key was changed.

## Flagged items (all rewritten)

Every wrong option below now re-uses a real detail from the same text, put in the wrong place (another date, person, reason or time), or says the opposite of what the text says; nothing is invented. Each rewritten item has a current text-dependence and distractor review tied to its exact question/options/key in `lib/curriculum/input-detail-review.json`, and a reason plus short exact quote in `lib/curriculum/input-reasons.json`. Two items carry the owner's explicit fixes: L4-D1's wrong option “when the Romans built the city walls” (replacing “more than 250 years ago”), and L2-D5's wrong option “Aisha” (replacing “his web design teacher”).

| ID | Question (at audit time) | Original concern |
| --- | --- | --- |
| R1-D3 | What was her first challenge in Manchester? | “the food” and “finding a flat” are not mentioned. |
| R1-D4 | Why was work difficult at first? | Night work and unfriendly colleagues are not in the passage. |
| R1-D6 | How long has she been going to the group? | “two years” is not a duration given in the passage (unlike nine months and last October). |
| R2-D1 | How old is Daniel? | 38 and 48 are invented ages; the text gives 28 and thirties/forties, not these exact ages. |
| R2-D2 | What job does Daniel want? | “college lecturer” and “call-centre manager” are not jobs named in the text. |
| R2-D5 | Why does Sam suggest volunteering? | Volunteering implies unpaid work, making “earn extra money” easy to reject; neither that option nor meeting college staff is in the text. |
| R2-D6 | What can Daniel do if he doesn't get a place this year? | Applying again next year is an obvious general option; asking for money back and choosing another job are not in the text. |
| R3-D2 | How often does everyone clean the kitchen and bathroom? | “once a week” and “once a month” are not cleaning frequencies in the email (which mentions fortnightly cleaning and twice-weekly night work). |
| R3-D4 | When should Jess ask the others before having a guest? | “every time” and “never” are invented blanket conditions, not other guest conditions from the email. |
| R3-D5 | Why should Jess label her food? | A small fridge and a landlord’s rule are not mentioned. |
| R4-D2 | Who built the Roman Baths? | “Roman Baths” gives away “the Romans”; neither Victorians nor Normans is mentioned. |
| R4-D4 | How many houses are there in the Royal Crescent? | Thirteen and three hundred are not quantities from the text. |
| R4-D5 | What is special about Pulteney Bridge? | “the oldest bridge in England” is not stated anywhere; Romans are mentioned for a different attraction. |
| L1-D1 | Where did Ellie use to work? | A school is not mentioned (the bank and supermarket are). |
| L1-D2 | Why did Ellie realise she could leave London? | Losing her job and an ill grandmother are invented events. |
| L1-D4 | What was Ellie's biggest challenge? | The weather is not mentioned as a detail in the recording. |
| L1-D6 | How did Ellie meet her neighbour? | Selling Ellie a car is invented; the car is only mentioned for the supermarket journey. |
| L2-D1 | When does Tom's course start? | 15 March and 5 May are invented dates. |
| L2-D2 | Why does Tom want to change career? | Wanting more money is not mentioned; disliking his job only negates what he actually says. |
| L2-D4 | What will Tom do when he finishes the course? | Moving abroad and starting another course are not mentioned. |
| L2-D5 | Who is Tom meeting on Thursday? | “a web designer” is not a person in the conversation; the cousin is mentioned. |
| L2-D6 | Why isn't Aisha applying for a master's this year? | “The deadline has passed” is invented: she says it is probably soon. Being busy is mentioned for Tom, not Aisha. |
| L3-D1 | Why do they label their food? | A small fridge and a landlord’s request are invented. |
| L3-D2 | When do the bins go out? | Thursday morning is not in the recording (Wednesday night and Friday pub visits are). |
| L3-D4 | Until what time can Marta use the washing machine? | 8 p.m. and midnight are not times given in the recording. |
| L3-D5 | Why don't they usually eat together? | A small kitchen is invented; not getting on only negates a detail they do mention. |
| L3-D6 | Who will show Marta how the heating works? | The landlord is not mentioned (Jack and Dan are). |
| L4-D1 | When was York Minster finished? | 1272 and 1742 are not dates from the recording. |
| L4-D2 | How long did it take to build? | 50 and 100 years are not durations from the recording. |
| L4-D3 | Who first built the city walls? | Vikings and Normans are not mentioned. A knowledgeable visitor might also know the historical answer, but it is not obvious general knowledge. |
| L4-D5 | What did people do in the Shambles in the past? | Fishermen selling fish and soldiers guarding the city are not in the recording; “butchers” also strongly cues meat. |

## Items without a flagged issue

R1-D1, R1-D2, R1-D5, R2-D3, R2-D4, R3-D1, R3-D3, R3-D6, R4-D1, R4-D3, R4-D6, L1-D3, L1-D5, L2-D3, L3-D3, L4-D4, L4-D6

## Open points

None. All 31 flagged items have been rewritten and reviewed; no detail question is awaiting an owner decision.

## Readiness handling

The executable content check requires a current review tied to the exact question/options/key. The 31 findings are no longer pending: `check:week-content` reports 0 “Task 22 owner question rewrites” pending items (only the four natural-speed audio dependencies remain). The immutable question/options/key fingerprints in `lib/curriculum/input-detail-rewrite-baseline.json` stay as history and must not be extended: a new or changed failing detail item blocks ready status. Weeks 5–32 must meet the full rule when authored. Human review is still needed to judge whether a paraphrase is text-dependent.
