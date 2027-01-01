# Empty rows for the speaking audio of Weeks 5–32: migration 0113

File: `supabase-b1-b2/migrations/0113_weeks_5_32_audio_addresses.sql`.
Plan: [`week-5-plan.md`](../plans/week-5-plan.md), section 8 B, PR 4.

## What it adds

28 rows in `syllabus_week_details`, one for each of Weeks 5–32, all the same:

```json
{"speaking": {"shadowingChunks": [{}, {}, {}]}}
```

They hold no course text and no address. Nothing of a later week becomes
readable: the public view shows three empty pieces (`[null, null, null]`).

It opens no week, releases no audio, and changes no other row, permission,
policy, function or deletion rule.

- **No row for a week:** it adds this one.
- **This row, with or without released sentences and addresses:** it is skipped,
  so the file is safe to run twice.
- **Any other row:** the whole file stops with a message that names the week, and
  nothing is changed.

## What the audio tool does with a row

| Mode | Weeks 1–4 | From Week 5 |
|---|---|---|
| `speaking-release` | adds the addresses, as before | adds the addresses **and the three sentences** from the week's course file, in one update |
| `speaking-revoke` | takes the addresses out, as before | takes the addresses **and the sentences** out: the row is empty again |

The app plays a clip only beside the exact sentence that is saved with its
address. So the sentences become readable when their audio does, not before.

From Week 5, `speaking-release` stops before it asks or copies anything if the
course file does not have exactly three sentences for the week.

**If a sentence changes after its clip is recorded, record the week again before
the release.** The release takes the sentence from the course file and cannot hear
that the clip says the old one. If it changes after the release, the app plays no
clip for it until the week is recorded and released again.

## Old and new together

- **Old app, new database:** an empty row gives no clips and no error, as no row
  does now. A week opens by its status in `week-content-status.json`, not by a row.
- **New app, old database:** no row gives no clips. `speaking-release` stops and
  copies nothing.
- **Old audio tool, new database:** it would save the addresses without the
  sentences. The talk plays and the three pieces stay silent; running the new
  `speaking-release` puts it right. So start **Course audio** from `main` only.

## Review

- **Permissions:** the same. Learners and visitors read the view only; staff read
  the table; only the server role changes it.
- **Storage:** no file, bucket or rule changes.
- **Deletion:** the rows are course content, with no learner data. "Delete my
  data" does not touch them.

`tests/database/weeks-5-32-audio-addresses-0113.mjs` proves the permissions, and
that no other row of any table changes.

## Before and after

1. Run `weeks-5-32-audio-addresses-0113.select.sql` (read-only) and save the
   result: 28 rows, all "no row: 0113 will add it".
2. Apply 0113 only with the **Apply reviewed migration** workflow.
3. Run the `select` again: 28 rows, all "already new, empty", and the same
   fingerprint of Weeks 1–4 as before.

## How to undo it

A failed apply undoes itself: the workflow uses one transaction.

Normally keep the rows: they do nothing until a release. To remove them, copy
`weeks-5-32-audio-addresses-0113-undo.sql` into a new reviewed migration, with the
owner's approval. It works only while all the rows are empty. If a week is
released, it stops and names the week: run `speaking-revoke` for it first. CI
rehearses it.
