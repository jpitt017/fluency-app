# Pilot content audit: Weeks 1–4

Generated 2026-12-05 from `npm run check:week-content`. This report intentionally excludes Weeks 5–32; those are draft by design until after the pilot.

## Summary

- **73 real content gaps** remain across Weeks 1–4. They are missing Spanish collocation contrasts or answer explanations/reasons that are missing or under eight words.
- **4 pending dependencies**, not failures: natural-speed audio is pending B4 for each week.
- **No missing example, `sayIt`, or `whyNot` warnings** were reported for Weeks 1–4.
- The form-box audit applies only to grammar items tagged as present/past perfect. A regression test now verifies that removing a form box from a non-perfect item does not create a warning.

## Week 1 — 16 content gaps

| Section | Item IDs | Gap |
|---|---|---|
| Reading/listening gloss-check feedback | `W1-reading-glossCheck-1`, `W1-reading-glossCheck-2`, `W1-reading-glossCheck-3`, `W1-reading-glossCheck-4`, `W1-listening-glossCheck-3` | Feedback is missing or under eight words. |
| Type-the-word reason | `V1-R1`, `V1-R2`, `V1-R3` | Reason is missing or under eight words. |
| chooseVerb reason | `V1-C2` | Reason is missing or under eight words. |
| wordForms reason | `V1-F2` | Reason is missing or under eight words. |
| Vocabulary review reason | `VR-W1-adapt-1`, `VR-W1-adapt-2`, `VR-W1-look-back-on-2`, `VR-W1-regret-2`, `VR-W1-make-progress-1`, `VR-W1-make-progress-2` | Reason is missing or under eight words. |

**Pending, not a failure:** `W1-natural-audio` — pending: B4.

## Week 2 — 20 content gaps

| Section | Item IDs | Gap |
|---|---|---|
| Spanish collocation contrasts | `work towards`, `improve your skills` | Spanish equivalent or contrast is missing. |
| Reading/listening gloss-check feedback | `W2-reading-glossCheck-1`, `W2-reading-glossCheck-2`, `W2-reading-glossCheck-4`, `W2-listening-glossCheck-1`, `W2-listening-glossCheck-2`, `W2-listening-glossCheck-3` | Feedback is missing or under eight words. |
| Reading rationale | `R2-D4`, `R2-D6` | Explanation is missing or under eight words. |
| Listening rationale | `L2-D1`, `L2-D5` | Explanation is missing or under eight words. |
| Type-the-word reason | `V2-R1`, `V2-R2`, `V2-R3` | Reason is missing or under eight words. |
| chooseVerb reason | `V2-C3` | Reason is missing or under eight words. |
| wordForms reason | `V2-F1` | Reason is missing or under eight words. |
| Vocabulary review reason | `VR-W2-ambition-2`, `VR-W2-put-off-1`, `VR-W2-success-2` | Reason is missing or under eight words. |

**Pending, not a failure:** `W2-natural-audio` — pending: B4.

## Week 3 — 17 content gaps

| Section | Item IDs | Gap |
|---|---|---|
| Spanish collocation contrasts | `have a lot in common` | Spanish equivalent or contrast is missing. |
| Reading/listening gloss-check feedback | `W3-reading-glossCheck-1`, `W3-reading-glossCheck-2`, `W3-reading-glossCheck-3`, `W3-listening-glossCheck-1`, `W3-listening-glossCheck-2`, `W3-listening-glossCheck-3` | Feedback is missing or under eight words. |
| Listening rationale | `L3-D2`, `L3-D4`, `L3-D5` | Explanation is missing or under eight words. |
| Type-the-word reason | `V3-R1`, `V3-R2`, `V3-R3` | Reason is missing or under eight words. |
| chooseVerb reason | `V3-C3` | Reason is missing or under eight words. |
| Vocabulary review reason | `VR-W3-rely-on-2`, `VR-W3-politely-1`, `VR-W3-get-in-touch-2` | Reason is missing or under eight words. |

**Pending, not a failure:** `W3-natural-audio` — pending: B4.

## Week 4 — 20 content gaps

| Section | Item IDs | Gap |
|---|---|---|
| Spanish collocation contrasts | `stop overnight` | Spanish equivalent or contrast is missing. |
| Reading/listening gloss-check feedback | `W4-reading-glossCheck-1`, `W4-reading-glossCheck-2`, `W4-reading-glossCheck-3`, `W4-reading-glossCheck-4`, `W4-listening-glossCheck-1`, `W4-listening-glossCheck-2`, `W4-listening-glossCheck-3`, `W4-listening-glossCheck-4` | Feedback is missing or under eight words. |
| Reading rationale | `R4-D4` | Explanation is missing or under eight words. |
| Listening rationale | `L4-D1`, `L4-D3` | Explanation is missing or under eight words. |
| Type-the-word reason | `V4-R1`, `V4-R2`, `V4-R3` | Reason is missing or under eight words. |
| chooseVerb reason | `V4-C2` | Reason is missing or under eight words. |
| Vocabulary review reason | `VR-W4-set-off-1`, `VR-W4-local-1`, `VR-W4-travel-light-1`, `VR-W4-travel-light-2` | Reason is missing or under eight words. |

**Pending, not a failure:** `W4-natural-audio` — pending: B4.

## Checker changes in this pass

- Natural-speed audio is now reported as `pending: B4`, separately from failures and missing-content warnings.
- Perfect-tense form-box checks are scoped to items whose authored grammar rule identifies present or past perfect. A regression test covers non-perfect items.
- Weeks 1–4 are now classified as `pilot` (learner-visible, gaps warn); Weeks 5–32 remain `draft`. PR #134 remains unmerged until CI is green.
