# Two Part 3 conversations from Week 5: migration 0114

File: `supabase-b1-b2/migrations/0114_part3_conversation_source.sql`.
Plan: [`week-5-plan.md`](../plans/week-5-plan.md), section 8 C, PR 10.

**Apply 0114 before Week 5 opens.** Before that, Week 5 still has one shared
conversation for the Labs and the week page.

## The problem

A saved turn of "Discuss and decide" had a learner, a week and a turn number, but
not the place where the learner talked. In Week 5 the two places have different
topics, and the week page showed the Labs conversation.

## What it changes

| | Weeks 1–4 | From Week 5 |
|---|---|---|
| Conversations | one, shared by both places, as now | one for the Labs, one for the week page |
| Limit | 12 turns together, as now | 12 turns each |
| `source` of a new turn | empty | `labs` or `week` |
| Function | the one without a source, not touched | a second one, with a source |

- One new column, `speaking_part3_turns.source`. Every row that exists stays as it
  is, with an empty source.
- The rule for unique turn numbers now has the source in it. The new rule is there
  before the old one goes.
- The new function is the one from 0110, with the `search_path` from 0103. The
  12-month rule, the deletion lock, the 30-minute expiry and the permissions are
  the same.

It changes and deletes no row. It is safe to run twice. If the table is busy for
more than five seconds, it stops and changes nothing: run it again.

## Old and new together

- **Old app, new database:** it calls the old function and gets the same answers.
- **New app, old database:** Weeks 1–4 are the same. From Week 5 the app sees that
  the column and the function are missing, and uses one shared conversation, as the
  old app does.
- **A Week 5+ turn with no source** (saved by the old app, or before 0114) is in
  neither conversation. It stays in "My work" and on the teacher page. Only staff
  can have one, because Week 5 is closed.

So the app and 0114 can go live in either order.

## Review

- **Permissions:** the same. Learners read only their own turns; only the server
  role reserves and changes them. Visitors see nothing.
- **Storage:** the path of a recording is the same for both places
  (`learner/part3/week/turn.webm`). No Storage rule changes.
- **Deletion:** "Delete my data" and the 12-month clean-up find turns by learner,
  path and date, so they work for both places.

`tests/database/part3-conversation-source-0114.mjs` proves all three in CI, on a
fresh database.

## Before and after

1. Run `part3-conversation-source-0114.select.sql` (read-only; no learner text, name
   or id) and save the result. Rows 1–4 say "old: 0114 will change it". Rows 5–7
   say "as expected".
2. Apply 0114 only with the **Apply reviewed migration** workflow.
3. Run the `select` again. Rows 1–4 say "already new". Rows 5–7 say "as expected".
   Row 8 has the same count and fingerprint as before, if nobody recorded or
   deleted a turn in between.

If a row says "DIFFERENT" or "MISSING", stop and ask.

## How to undo it

A failed apply undoes itself: the workflow uses one transaction.

If only the app has a problem, go back to the previous app. It works with 0114.
Once Week 5 is open, that app shows both conversations of a week mixed, but
nothing is lost.

To undo the database change, copy `part3-conversation-source-0114-undo.sql` into a
new reviewed migration, with the owner's approval. It works only while no turn has
a source. After the first one, it stops, names the weeks and changes nothing,
because without the source the two conversations would be mixed. CI rehearses it.
