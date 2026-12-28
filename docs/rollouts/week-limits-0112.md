# Week limits 1–4 to 1–32: migration 0112

File: `supabase-b1-b2/migrations/0112_week_limits_1_32.sql`.
Plan: [`week-5-plan.md`](../plans/week-5-plan.md), section 8 B, PR 3.

## What it changes

| Part | Before | After |
|---|---|---|
| The `week_number` rule of nine tables | 1–4 | 1–32 |
| `claim_week_sentence_check`, `reserve_week_speaking_take` | 1–4 | 1–32 |
| `guard_week_speaking_storage_object` (recording addresses) | `/[1-4]/` | `/([1-9]\|[12][0-9]\|3[0-2])/` |
| Week 5 can-do in `syllabus_weeks` and `syllabus_course` | "… is happening or has happened, and report …" | "… is happening, and report …" |

The nine tables: `week_grammar_attempts`, `week_vocabulary_attempts`,
`week_input_answers`, `week_skill_completions`, `week_sentence_practice`,
`week_speaking_attempts`, `week_speaking_flows`, `week_speaking_takes`,
`week_speaking_checks`.

It opens no week, touches no learner row, and changes no permission, policy,
trigger or deletion rule. It reads each live function, swaps the limit and
writes it back, so a live body that differs from the repo is kept.

A surprise stops the whole file with a message, and nothing is changed. It is
safe to run twice.

## Review

- **Permissions:** the same. The server role alone runs the two functions, and
  learners only read their own rows.
- **Storage:** the address rule now also covers Weeks 5–32. A recording there
  needs an active upload, and it is refused during a deletion.
- **Deletion:** "Delete my data" finds rows by learner, not by week, so it
  already covers Weeks 5–32.

`tests/database/week-limits-0112.mjs` proves all three.

## Before and after

1. Run `week-limits-0112.select.sql` (read-only, no learner data) and save the
   result. It holds the live functions.
2. Apply 0112 only with the **Apply reviewed migration** workflow. If a table is
   busy for five seconds, it stops and changes nothing: run it again.
3. Run the `select` again: every line must say "already new".
4. Only then may the app change for Week 5 (PR 7) go live.

## Rollback plan

A failed apply undoes itself: the workflow uses one transaction.

**1. Normal way: change only the app.** Set the week back to `draft`, or
redeploy the previous app. Keep 0112: every older app works with it.

- Work saved in Weeks 5–32 stays in the database, with its recordings.
- Learners can't see it while the week is closed. It is there again when the
  week opens.
- "Delete my data" still removes it, and the 12-month rule for recordings still
  applies.

**2. Put the old limits back:** a new reviewed migration with the text of
`week-limits-0112-undo.sql`, with the owner's approval.

- It works only while **no** work is saved in Weeks 5–32.
- If there is any, it stops, names the table and changes nothing. It never
  deletes a learner's work. Use the normal way then.
- It also puts the longer can-do back in the database. The app does not read
  that copy: revert `two-stage-syllabus.json` too if you want the old text.

CI rehearses the undo: every function, rule and permission is then exactly what
it was before 0112.
