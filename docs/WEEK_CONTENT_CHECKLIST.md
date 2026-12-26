# Week content checklist and readiness

This is the authoring and learner-visibility checklist for **all 32 weeks**.
The machine-readable status for each week is
[`week-content-status.json`](../supabase-b1-b2/content/curriculum/week-content-status.json):
Weeks 1–4 are marked `ready` and visible to learners after the content audit
passed; Weeks 5–32 remain `draft`. A status is not proof of completeness: `ready`
is reserved for weeks with no missing checklist items. The check fails a ready
week with any missing item and lists pilot and draft gaps as warnings. It does
not repair or waive missing content.

Run it locally with:

```bash
node scripts/check-week-content.mjs
```

It writes `.arena-work/week-content-report.md`; CI attaches the same report as
the `week-content-report` artifact and copies the complete report into the job
summary. Each finding includes a week, checklist section, authored item ID (or
stable `W<n>-…` ID when a whole section has not yet been authored), and a short
reason. A ready-week finding is a CI failure; pilot/draft findings are warnings.

## Weeks 1–4: authored content inventory

The four detailed weeks are in
[`weeks-01-04-details.json`](../supabase-b1-b2/content/curriculum/weeks-01-04-details.json).
Their grammar/vocabulary exercises are in
[`vocabulary-exercises-weeks-01-04-v2.json`](../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json).
Input support is in the listening/reading support JSONs in the same directory;
writing/speaking rubric and checkpoint material is in
[`assessments.json`](../supabase-b1-b2/content/curriculum/assessments.json).

| Checklist area | What is authored for Weeks 1–4 | CI audit |
| --- | --- | --- |
| Grammar `sayIt` | Written form, pronunciation rendering, and a short tip in each week's grammar bank. British notation throughout: lexical nuclei carry ˈ (including lexical monosyllables such as /ˈbɪlt/); weak function-word forms show unstressed schwa /ə/ and are pointed out in the tip; no rhotic or American-only symbols. | Every entry needs all three fields. The said line must use `/…/` IPA with a stress mark on every strong nucleus; a whole said line of weak forms must be called out in the tip; dash-only said/tip is rejected; tips may not use rhotic symbols. formBox.sayIt.ipa follows the same rules. |
| `whyNot` | Rejection explanations for incorrect options in fixed-choice grammar items. | Every incorrect option needs a matching explanation; an accepted answer must not also be rejected. |
| `ruleExamples` | Example sentence arrays keyed by grammar rule in every week. | Every rule key must have at least one non-empty example. |
| Collocations and Spanish contrast | Week detail collocation banks (6, 6, 5, and 5 entries); Spanish notes use contrast/equivalence wording where authored. | Each collocation is checked separately for its Spanish contrast. |
| Match examples | Three example sentences per week in the vocabulary matching task. | Each match item must retain its own example and stable ID. |
| Glosses and gloss checks | Reading and listening vocabulary support includes highlighted terms, English meanings, Spanish equivalents, and four check questions per week. | Every gloss needs term, meaning, and Spanish equivalent; each check needs a valid answer index and feedback of at least eight words. |
| Vocabulary gap-fills | Five text gaps per week and three Type-the-word prompts per week, each with example sentences; multiword answers also need a useful pattern. | Every gap-fill is checked by item ID. Type-the-word additionally requires its authored learner-facing `sentence`. |
| Reasons and answer alternatives | Grammar practice has 30 items per week with separate `key`, `accepted`, and reason fields. Scored vocabulary and vocabulary-review prompts carry keys/reasons and answer alternatives where their format supports them. | Reasons must be at least eight words. Existing detail validation and marking/evaluation checks verify accepted answers actually mark correctly; answer exclusions may not contradict accepted answers. |
| Perfect-tense forms | Grammar items use `formBox` to show form/pattern information for perfect-tense targets. | Perfect-tense prompts/keys need a non-empty form pattern. |
| Personal vocabulary sentences | Two `yourSentence` targets per week have observable `onTargetWhen` criteria. | The existing #129 target checks run as part of the same gate. |
| Writing phrases | Each weekly writing task includes useful-language entries shaped as `phrase`, paragraph number, and an authored example. | Every entry is checked for all three parts and a valid paragraph number. |
| Featured-word examples | Every featured writing word or phrase has at least one short collocation in `featuredExamples`. | Each `featuredWords` entry must have a non-empty array of examples under the same key. |
| P1–P4 writing paragraph plan | Every weekly `planFrame` contains exactly four objects in order: `P1`–`P4`. Each object says `whatToSay` and supplies a non-empty `language` list for that paragraph. This is required for later weeks as they are authored, not only Weeks 1–4. | The audit rejects legacy string frames, missing labels, out-of-order labels, empty `whatToSay`, and empty language lists. |
| Speaking | Each week has a four-turn conversation map with partner prompt, learner task, and follow-up, in addition to the speaking prompt, cue card, phrase bank, model, and practice guidance. | Four complete turns are required. |
| Cambridge writing frame | Weekly P1–P4 planning frames and the checkpoint writing prompts/conditions are authored in the details and assessment documents. | The weekly frame must pass the paragraph-plan shape above; the detail validator covers the Cambridge checkpoint blueprint and conditions. |
| Rewrite evaluation | Grammar practice includes Rewrite items; the existing Rewrite evaluation regression suite is run by the gate. | A missing Rewrite item or failing evaluation is reported and blocks ready status. |
| Natural-speed audio | Audio-generation and speaking/listening notes describe the intended natural pace. A note or speed-control feature is not itself a delivered recording. Unapproved listening trials remain unreleased; this check never changes or probes live audio state. | Pending dependency B4; report as pending work, not a readiness failure. No live release action is part of the check. |
| Pronunciation focus (all 32 weeks) | Each week has one Spanish/Catalan-speaker focus with a learner tip, a model sentence marked for stress, and at least two key phrases with British IPA, a stress line, weak-form guidance and a B1 tip. The shared word dictionary (`british-ipa-words.json`) gives British IPA for the words pronunciation flags may show. | The audit validates every week's focus independently of the detail bundle (ready weeks block, drafts warn) with the same IPA notation rules as `sayIt`, and fails closed on any non-British or unmarked dictionary entry. |

The report is the source of truth for exact outstanding IDs. In particular, do
not remove or relax a check to make Weeks 1–4 pass: add the missing authored
content, then rerun the same gate.

## Status policy and learner access

- `pilot` and `ready` weeks are visible to learners and count in learner-facing
  Dashboard, Review, Labs, and week-page selection. Pilot gaps are warnings;
  ready-week gaps fail CI.
- `draft` weeks are invisible to learner accounts and guests: draft week URLs
  return not-found, and learner navigation is clamped to the latest pilot/ready
  week. Teacher- and admin-role accounts can inspect drafts. API routes refuse a closed
  week too, with "This week is not open yet." (`checkWeekOpen()` in
  `lib/curriculum/week-access.ts`).
- Weeks 1–4 are `ready` after the 73 identified content gaps were filled and the
  readiness audit passed. Weeks 5–32 remain `draft` pending post-pilot authoring.
  Any new gap in a ready week is a CI failure. Adding a syllabus theme alone does
  not make a week available.
- The readiness status is bundled application content; it does not require a
  database migration. Do not change a live audio release flag as part of a
  content-readiness check.

## Checks reused by the readiness gate

`scripts/check-week-content.mjs` calls, rather than reimplements, the existing
checks for vocabulary-gap examples, `validate:details`, the #129 target/reason
regressions, and Rewrite evaluations. It also runs #140, the learner-feedback
content rules (`tests/unit/learner-feedback-content.test.mjs`), which audit every
`weeks-*-details.json` bundle in the repository — so weeks 5–32 are held to the
same rules the moment they are authored: grammar notes (`reason`, `whyNot`,
`acceptedWhy`) in at most three sentences, no note repeating the full sentence
shown above it, and no "you can also say …" aside unless the item accepts
another answer. Its additional audit supplies a single
week/section/item report across all 32 week statuses. CI uploads the report even
when a ready-week failure stops the job.

## Repeat and level rules (Task 49 Phase 2)

`scripts/check-week-content.mjs` applies these to every syllabus week, using
`lib/curriculum/content-rules.mjs` (tests: `tests/unit/content-rules.test.mjs`).
On a ready week rules 2.1, 2.2, 2.3, 2.5 and 5.9 are failures. On a draft week they
do not fail CI; the report lists them under **To fix before release**.

- **2.1** A listening gloss or a gloss-check `target` must not repeat a Word to
  know (reading or listening) or a card word for that week (case-insensitive,
  simple lemma match). Each skill's gloss check has exactly one question marked
  `cardWord: true`, and its target must be a card word.
- **2.2** A Word to know must not be a card word for that week.
- **2.3** Every writing range a week shows must equal the syllabus range: the
  plan card's `words`, ranges written in its prompt and steps, the syllabus
  writing ladder and the Writing Lab bank tasks for the week (1–4: 120–150;
  5–8: 150–180; 9–12: 180–200; 13–16: 200–220; 17–24: 220–240; 25–32: 240–260).
- **2.4** Warnings only: a card tagged A1–A2; weeks 1–8 with under 70% B1 cards
  or more than 3 B2 cards; weeks 9–16 far from half and half; weeks 17–32 not
  mostly B2.
- **2.5** No content tagged `stretch: true`, C1, C2 or B2+. B2 words in fields
  such as `stretchWords` are inside the range.
- **5.9** At most 17 new cards a week. Weeks 17–32 may add 2 or 3 cards from
  the word bank (`"source": "bank"` on the card), up to 19 new cards. Earlier
  weeks have no bank cards.

## Gist-item rule

Gist rule: the key states the main idea or purpose; each wrong option uses a real detail, person or place from the text; no option can be ruled out without reading or listening; each item has a reason that explains why each wrong option is only a detail. Shuffle option order on screen. Choice items are final on the first check and show the reason straight away.

## Reading/listening before, after and evidence — all weeks (Task 22)

For **every week, including Weeks 5–32 when authored**:

- Each reading has **Before you read**, a one-line reason to read above the
  passage; **Words to know** (4–6, short B1 meaning plus Spanish, underlined in
  the passage); **After you read**, one optional personal question after the
  comprehension questions, answered aloud or typed without marking; and a
  **Notice for your task** reuse line.
- Each listening has the corresponding **Before you listen**, **Words to know**
  and optional **After you listen**. Neither skill’s pre-taught words may
  duplicate its gloss-check targets, including semantic equivalents. The
  executable check compares source terms with gloss-check stems; a teacher must
  also check paraphrases and inflections. Display labels may include articles;
  `term` identifies the exact source form (e.g. “a tour guide” → “guide”).
- After the listening-answer gate opens, use the shared transcript header and
  amber/green legend once, above the transcript; below it include the optional,
  unmarked **Find and underline** prompt and the speaking-reuse instruction.
- Every detail question must require this particular passage/recording, not
  general knowledge or a giveaway in the question. Every wrong content option
  must use real details from that same source; do not invent people, dates or
  events. True/False labels are not content distractors: review their claim.
- Every reading/listening item (gist, detail and language) needs a reason and a
  short exact source quote in `input-reasons.json`. Feedback shows the verdict,
  answer and evidence once; capitalise the displayed quote’s first letter while
  keeping the authored source quote exact. Do not render it again as a corrected
  sentence. Choices remain final on the first check; typed gaps keep two tries.
- Record detail-question review in `lib/curriculum/input-detail-review.json`,
  tied to the exact question, options and key, with `needsText`,
  `distractorsFromText` and a short note. A missing/stale review or failing new
  item blocks `ready`. Automated checks cannot replace semantic teacher review.

### Rewritten questions (owner rewrites applied)

The [48-item audit](teacher-review/detail-question-audit-weeks-01-04.md) identified
31 existing detail questions for the owner to rewrite. The owner's rewrites are now
applied, including the L4-D1 and L2-D5 owner fixes, so the content report shows no
**pending owner rewrites** (only the natural-speed audio dependencies remain). The
immutable question/options/key fingerprints in `input-detail-rewrite-baseline.json`
are kept as history and no longer match any authored item: do not extend that
baseline, because changed and future items must satisfy both rules. This adds no
waiver to any pre-existing check and changes no week visibility or audio release
state.

## Post-pilot log: week-practice-finish-advice e2e waits (2026-12-08)

`tests/e2e/week-practice-finish-advice.spec.mjs` still relies on a fixed
`RESTORE_TIMEOUT = 15_000` (11 call sites) to wait for the restore flow after a
Finish — saved answers re-rendered, steps re-focused, and the "latest answers
may not match this score" note. It passes in CI as of 2026-12-08, but a fixed
sleep is the wrong long-term shape: it can mask a slow restore and it costs
15 s whenever the invariant regresses quietly. Do not raise the timeout and do
not rework the spec during the pilot. After the pilot, replace the fixed
timeouts with event waits — the `waitForResponse` on `/api/week/grammar/mark`
and `expect.poll` pattern used in `week-practice-finish.spec.mjs` — so the
spec returns as soon as the restore has actually happened. Any change to the
waits should land with a CI run whose playwright-e2e step is green, and it
belongs to the post-pilot maintenance pass, not to a content-readiness PR.
