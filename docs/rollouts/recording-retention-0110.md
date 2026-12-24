# Delete recordings after 12 months: migration 0110

File: `supabase-b1-b2/migrations/0110_recording_retention.sql` (task 51).
Plan: `docs/plans/task-51-recording-retention.md`.

It changes and deletes no existing row, and it never deletes a file. It only
changes which files are listed, and how Part 3 turns are counted.

## What each part does

| Part | What it does |
|---|---|
| 1. Turn-number rule | `speaking_part3_turns.turn_index` may be 1 or more, not only 1 to 12. |
| 2. `list_expired_practice_files()` (new) | Lists Practice and Part 3 files over 12 months old that still exist. |
| 3. `list_expired_week_speaking_files()` (new) | The same for weekly lessons. Nothing in the database calls it. |
| 4. `reserve_speaking_part3_turn()` | Counts every turn of the last 12 months, failed ones too, towards the 12. The next number is the highest ever used that week, plus 1. Also returns `turnsUsed`. |
| 5. `cleanup_expired_retention_data()` | Returns the oldest 500 files from part 2. It no longer deletes Part 3 rows or clears a file reference. |

Both lists give the oldest file first, each file once, and at most 500 a page.
To go on past files that could not be deleted, pass the date and name of the
last line. A file is listed only if its row **and** its own Storage dates are
over 12 months old. A missing date means keep.

All four functions have the `search_path` pinned by 0103, and only the server
role can run them, as before.

## Two decisions beyond the plan

- **Practice keeps its file reference too** (owner, 24 December 2026). The page
  can then say truthfully that a recording was deleted, and a failed Practice
  deletion is tried again. This closes the plan's "known gap".
- **Practice and Part 3 have their own list function.** The daily function
  takes no page, so on its own it would return the same 500 files again if they
  all kept failing. The app goes on from the last line instead.

## Before applying

Save the live `pg_get_functiondef()` of `reserve_speaking_part3_turn` and
`cleanup_expired_retention_data`, and compare them with
`docs/rollouts/recording-retention-0110-undo.sql`, which holds both as the
replay has them. Apply 0110 only with the **Apply reviewed migration** workflow.

The app may be older or newer than the database. Until the new app is live, the
old daily route takes one page of 500 a day and cannot go on past failed files.
No recording is 12 months old before late 2027.

## How to undo it

1. **Normal way: redeploy the previous app and leave the database alone.**
2. **Put the two functions back:** a new reviewed migration with the text of
   `docs/rollouts/recording-retention-0110-undo.sql`, with the owner's approval.
   CI rehearses it: both functions are then byte for byte what they were,
   including the 0103 setting.

After the second way, the old clean-up again deletes Part 3 rows over 12 months
old, with their transcripts and teacher comments. Deleted audio never comes
back. The wider turn-number rule stays.

A failed apply undoes itself: the workflow runs the file in one transaction.
