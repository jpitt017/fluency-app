# A Week 5 row for the audio addresses: migration 0113

File: `supabase-b1-b2/migrations/0113_week_5_audio_addresses.sql`.
Plan: [`week-5-plan.md`](../plans/week-5-plan.md), section 8 B, PR 4.

## What it adds

One row in `syllabus_week_details`, Week 5:

```json
{"speaking": {"shadowingChunks": [
  {"chunk": "It can't be from a friend."},
  {"chunk": "My brother told me that it was probably a scam."},
  {"chunk": "It turned out to be a very kind message."}
]}}
```

| Code | What it needs |
|---|---|
| `readSpeakingPayload()` and the release check | a `speaking` section with three pieces |
| `setSpeakingWeekPublished()` | the same; it adds `audioUrl` to the talk and to each piece |
| `projectWeekAudio()` | the exact sentence of each piece, to play the right clip beside it |

The row has no title, prompt, plan, answer, reason, whole model talk, script or audio
address. The three pieces are short sentences from the model talk or close to it.

It opens no week, releases no audio, and changes no other row, permission,
policy, function or deletion rule.

- **No Week 5 row:** it adds this one.
- **This row, with or without released addresses:** it changes nothing, so it
  is safe to run twice.
- **Any other Week 5 row:** it stops with a message and changes nothing.

## What becomes readable

The view `syllabus_week_details_safe` is open to everyone, also signed out, and
it has no rule for draft weeks. After 0113 it shows the three sentences above
and nothing else of Week 5. No page shows them: Week 5 stays closed in the app.

The GitHub repository is public, so the same sentences, and the rest of the
Week 5 text, can already be read there.

**To avoid it in the database:**

1. **No new code: apply 0113 late**, just before `speaking-release` for Week 5.
   The sentences are then readable only for the short time until the week opens.
2. **A small code change:** add the row with three empty pieces, and let
   `speaking-release` write the three sentences from the course file together
   with the addresses. Before the release, nothing of Week 5 is readable. This
   needs a different 0113, so decide before it is applied.

## Review

- **Permissions:** the same. Learners and visitors read the view only; staff
  read the table; only the server role changes it.
- **Storage:** no file, bucket or rule changes.
- **Deletion:** the row is course content, with no learner data. "Delete my
  data" does not touch it.

`tests/database/week-5-audio-addresses-0113.mjs` proves the permissions, and
that no other row of any table changes.

## Before and after

The app works with and without the row, so the order of deployment and migration
does not matter.

1. Run `week-5-audio-addresses-0113.select.sql` (read-only) and save the result.
   Week 5 must say "no row: 0113 will add it".
2. Apply 0113 only with the **Apply reviewed migration** workflow.
3. Run the `select` again. Week 5 must say "already new", and Weeks 1–4 must
   have the same fingerprints as before.

If one of the three sentences changes before the release, the clip and this row
must change too: the app plays no clip beside a different sentence. The unit
test `week-5-audio-addresses-0113-compat.test.mjs` then fails.

## How to undo it

A failed apply undoes itself: the workflow uses one transaction.

Normally keep the row: it does nothing until a release. To remove it, copy
`week-5-audio-addresses-0113-undo.sql` into a new reviewed migration, with the
owner's approval. It removes only the row that 0113 added. If audio addresses
are saved in it, it stops: run `speaking-revoke` for Week 5 first. CI rehearses it.
