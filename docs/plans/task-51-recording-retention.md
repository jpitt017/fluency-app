# Task 51: delete speaking recordings after 12 months

**Status:** plan approved on 23 December 2026. Built in #219 and #220; the setting's default is `count`.
**When:** after Task 49 session C, in its own PR. Session C changes the same
pages, and no recording will be 12 months old until late 2027 (owner's date).
**Rule:** delete audio files only. Transcripts, feedback, scores, progress and
teacher comments stay until the learner deletes their learning data.

## 1. How it works today

`/api/cron/retention` runs every day at 04:00 UTC (`vercel.json`). It calls
`cleanup_expired_retention_data()`, then deletes the audio files that function
lists. All recordings are in the private `speaking-recordings` bucket.

| Recording | Table | After 12 months today |
|---|---|---|
| Weekly lessons, Part 2: first recording, later tries, "Say it again" | `week_speaking_takes` | Never deleted |
| Weekly lessons, Part 2: older first and second recordings | `week_speaking_attempts` | Never deleted |
| Practice | `speaking_attempts` | File deleted, `audio_path` cleared, row kept |
| Part 3 discussion turns | `speaking_part3_turns` | File **and row** deleted |

Weekly files are at
`<user>/week-speaking/<week>/<attempt>/recording-<id>.<ext>`, or
`take-1.<ext>` and `take-2.<ext>` for the older ones. Audio attached to issue
reports is in another bucket and is not part of this task.

Problems to fix:

1. **Part 3 loses more than audio.** The transcript and the partner's replies go
   with the row, and `teacher_feedback.part3_turn_id` cascades, so teacher
   comments go too.
2. **A finished Part 3 stops counting as finished.** The check compares
   `speaking_attempts.audio_path` with the turn's `recording_path`. The clean-up
   clears the first one, so keeping the turn row is not enough on its own.
3. **Failed deletions are lost.** The database reference is cleared or deleted
   before the file. If Storage then fails, nothing retries the file, and the
   route counts it as removed.
4. **Teacher comments on Practice disappear.** The pages match comments through
   the playback link, and that link is empty once `audio_path` is cleared.

## 2. Weekly recordings

A new step at the end of the route:

1. Find files whose row **and** whose own Storage date are both more than 12
   months old, oldest first. An old attempt can hold a newer second recording,
   so the row's date is not enough. A missing or unreadable date means keep.
2. Check that each path is a valid weekly path for that row's owner.
3. Delete through the Storage API, in batches of up to 100.
4. Never change the rows. Unlocking, progress and new recordings rely on
   `first_recording_path`, `first_transcript` and `recording_path`.

A failed file is still there the next day, so it is found and tried again.

### The daily limit

- The limit is **200 files deleted**. Rows checked, and files already gone, never
  count towards it.
- Old rows whose files are gone must never stop a run from reaching newer ones.
- **Recommended:** let the database list only files that still exist in
  `storage.objects`, as `list_late_deletion_files()` already does. Rows with no
  file are then never returned, however many there are. This adds a small
  read-only part to the migration in section 5, so it needs the owner's yes when
  the migration is shown.
- **Without it:** the route reads the rows page by page until it has deleted 200
  files or reached the end. It must not stop after a fixed number of rows. A run
  that runs out of time is logged as unfinished. This is weaker: with very many
  old rows, each run could stop at the same place.
- Files that keep failing must not use up the run either: skip them, go on to
  the next ones, and log the number.

## 3. What people see

| Mode | Weekly files | Weekly pages and playback links |
|---|---|---|
| `off` | Not touched | The recording plays |
| `count` | Counted, not deleted | The recording plays |
| `delete` | Deleted, up to 200 a day | "Recording deleted after 12 months"; the links stop working |

- In `delete` mode the message appears as soon as the recording is 12 months old,
  even if its file is deleted a few days later. Pages and links use one shared
  rule for the date and the mode.
- Practice and Part 3 audio is already deleted after 12 months today, and the
  privacy page says so. That continues in every mode. Those recordings show the
  same message whenever their audio is really gone, because there is nothing left
  to play.
- The message replaces the player in My work, the week pages, Practice and the
  teacher pages. Teachers must not see "ask the learner to re-record".
- **Week 4 "Compare with your first recording":** the link still opens the first
  talk's card, with its transcript and feedback, and the message instead of the
  player.
- **A recording that was never checked** cannot be checked once its audio is
  gone. It shows the same message, not a general error.

### Teacher comments stay visible

In Practice, Part 3 and weekly lessons, comments are matched by the ID of the
recording's row, not by its playback link. They stay on the learner's pages and
on the teacher pages after the audio is gone.

## 4. Safety

- **Setting:** one server setting with `off`, `count` and `delete`. The code
  starts in `count`. A missing or unknown value means `count`. Only the owner
  sets `delete`.
- **The setting covers only the new weekly step.** The rest of the route really
  deletes, so calling the route by hand is never a dry run of the whole job.
- **Log:** mode, files found, deleted, failed and still waiting, and whether the
  run finished. Never names, emails, IDs, file paths or transcripts.
- **Errors:** a failure in the weekly step is recorded and does not stop the
  other clean-up work or the alert retries.
- **Counts:** a file counts as deleted only when Storage confirms it.

## 5. The migration

One migration with the next free number, checked against `main`, the live history
and open PRs. **Show the owner what it does before writing it.**

- Rewrites `cleanup_expired_retention_data()`. Only the Part 3 section changes:
  it keeps the turn rows and returns the paths of expired Part 3 files that still
  exist. A failed file is then listed again the next day, and the list does not
  grow for ever.
- With the owner's yes, adds the read-only list of expired weekly files from
  section 2, for the service role only.
- Deletes and changes no existing rows.

The app change that goes with it: a finished Part 3 still counts as finished
after `audio_path` is cleared (problem 2). A discussion that was never finished
must not become finished.

**Keeping Part 3 rows also keeps their turn numbers.** A learner has 12 turns per
week, and today the clean-up frees them after 12 months. Decide before writing
the migration whether that matters for a learner who repeats a week.

**Old and new versions together:**

- Old app, new schema: Part 3 files are still deleted, and the rows stay.
- New app, old schema: Part 3 works as it does today. The weekly step uses the
  row-by-row search, or skips and says so in the log.
- Neither pair may delete a newer file or stop the daily route.

Before applying it, save the live `pg_get_functiondef()` output and compare. The
new version must start from the function that is live then, including any change
made after this plan. Apply it only through the **Apply reviewed migration**
workflow.

## 6. Tests

**Age and limit**

- A recording one day under 12 months is never deleted.
- An old attempt with a newer second recording keeps the newer file.
- A missing or unreadable date means keep.
- `off` and `count` delete nothing. An unknown setting acts as `count`.
- 200 files deleted ends the run, and the next run continues.
- **More than 200 old rows with no file, followed by expired rows with files: the
  files are still deleted in the same run.**
- Files that keep failing do not stop later files. They are tried again the next
  day and are not counted as deleted.
- The log has no IDs, paths, names or transcripts.

**Nothing else changes**

- Rows, transcripts, feedback, scores, week unlocking and progress are the same
  before and after, including a finished and an unfinished Part 3.
- Teacher comments are still visible after the audio is gone, in Practice, Part 3
  and weekly lessons.

**Pages, in the browser**

- `off` and `count`: a recording over 12 months old still plays.
- `delete`: My work, the week page, the Week 4 link and the teacher page show the
  message, and the playback link gives no audio.
- A newer recording plays in every mode.

**Migration**

- A full local replay of every migration.
- The deletion tests and the RLS tests in `tests/database/`.
- "Delete my learning data" still removes everything: Part 3 rows older than 12
  months, their teacher comments, rows whose files are already gone, and every
  file that is left. It must also finish when files are missing.
- A learner and a signed-out visitor cannot call the new list or read another
  learner's rows.
- Both app and schema pairs, registered in `tests/migration-compatibility.json`.
- The function differs from the live one only in the parts named in section 5.

## 7. Privacy page, only when `delete` is on

**In short:** "We delete your recordings after 12 months. We keep your
transcripts, feedback and progress until you delete your learning data. You can
delete everything sooner."

**Full section:** "Each day, we delete speaking recordings, saved writing drafts,
AI request logs and usage events older than 12 months. If there are many
recordings, this can take a few extra days. Transcripts, feedback, scores and
finished writing stay until you delete your learning data. Issue reports and
their attachments also stay until then."

Update the "Last updated" date. Until then, keep the present text, which says
that weekly-lesson recordings stay. Transcripts are kept for Part 3 only after
the migration is live.

## 8. Order

1. Task 49 session C is merged.
2. Show the migration to the owner, then write it.
3. One PR for Task 51, with the setting at `count`.
4. The owner applies the migration through the workflow.
5. The owner checks the daily counts for a few days.
6. The owner sets `delete`, and the privacy text changes with it. The migration
   must be live before any Part 3 recording is 12 months old.

## Known gap, not in this task

Practice keeps today's order: the link is cleared before the file is deleted. If
Storage fails, that file is not tried again. The route will log the failure
instead of counting it as deleted.
