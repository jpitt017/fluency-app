# Syllabus content pipeline

The two-stage B1 → B2 syllabus is authored once and shipped to two places: the
Next.js curriculum routes and Supabase. The single source of truth is
[`supabase-b1-b2/content/curriculum/two-stage-syllabus.json`](../supabase-b1-b2/content/curriculum/two-stage-syllabus.json),
transcribed from the November 2026 course syllabus PDF.

## 1. Edit the JSON

The document holds:

- `course` and `placement` — audience, pace, 24-question Level test (`placement` in the code) and outcomes
- `stages` — two 16-week / 52-hour stages with their phase descriptions
- `weeks` — all 32 themes, main grammar, light/recycled grammar and skills focus
- `weeklyTasks` — the nine-row weekly task template with requirement levels
- `skillLadders` — listening, reading, extra input, speaking, AI conversation and writing targets per phase
- `checkpoints` / `externalAssessments` — eight four-week checkpoints plus EF SET tests
- `progression`, `principles`, `adaptation`, `nextSteps`, `aiAndData`, `teachers` — the course policies

Keep week numbering global (1–32), checkpoint weeks at multiples of four, and
the stage-1/stage-2 boundary at week 17.

## 2. Validate

```bash
npm run validate:syllabus
```

The validator checks stage/week counts, unique week numbers, phase membership,
checkpoint mapping, skill-ladder coverage and required task fields. Add it to
CI whenever curriculum content is edited.

## 3. Regenerate the Supabase migration

```bash
npm run build:syllabus-seed
```

**`0019` is applied on the live project, so it is frozen**, like `0020` (§4.0). Run this
only for a new local database, and do not commit the changed file. A text change reaches
learners through the JSON, with the next deployment.

This rewrites `supabase-b1-b2/migrations/0019_two_stage_syllabus.sql`. The
migration is idempotent: it stores the full document in `syllabus_course`,
expands it into `syllabus_stages`, `syllabus_weeks`, `syllabus_checkpoints`,
`syllabus_skill_ladders` and `syllabus_weekly_tasks`, and mirrors the stage/week
structure into the core `courses`, `modules` and `checkpoints` tables. Re-running
it never deletes learner rows.

For a local, preview or isolated E2E database, apply it with the Supabase migration tool or `psql`:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

**Choice questions (task 49e).** After adding or changing questions with options,
run `node scripts/mix-answer-order.mjs`. It puts the right answer in each place
equally often. `tests/unit/answer-order.test.mjs` fails if a set is uneven, or if a
new kind of exercise is missing from `lib/curriculum/answer-sets.mjs`.

### 3.1 Applying a migration to live with a numeric history row

**Live target:** `ebzmkhrssgnzmixfsuso`. **Live migrations go through the
manual `Apply reviewed migration` workflow, never typed SQL.** Do not use
`supabase db push`, the connector's `create_migration` or `execute_query`, the
SQL editor, or an ad-hoc `psql` against live. Those paths either write a
**timestamp** version into `supabase_migrations.schema_migrations` or send a
hand-copied payload that can be truncated or edited in transit. That is what
forced the `0061` history correction
([record](MIGRATION_HISTORY.md#0061-apply-record-2026-11-26)), and a `begin;` /
`rollback;` paste is not a safe alternative because connector SQL commits
immediately (see [`AGENTS.md`](../AGENTS.md)).

The workflow
([`.github/workflows/apply-live-migration.yml`](../.github/workflows/apply-live-migration.yml))
runs the **reviewed migration file itself** and inserts its numeric history row
in one `psql --single-transaction`, with `sslmode=verify-full` and the pinned
Supabase root CA. The history row stores the exact file bytes in `statements`,
so there is no typed payload and no timestamp to correct afterwards.

#### Before dispatching

1. Check the number is unique on `main`, in live
   `supabase_migrations.schema_migrations` (read-only `list_migrations` is
   enough), and in every open PR touching `supabase-b1-b2/migrations/`. Use
   numeric `NNNN_name.sql`; never edit an already-applied file.
2. Merge the reviewed migration to `main` and wait for the latest main CI run
   to pass. The workflow only applies a file that is on the current `main`
   commit, and it rechecks that CI passed for that exact commit.
3. If the migration replaces a function, capture the live
   `pg_get_functiondef(...)` output first and keep it with the rollout notes.
4. Compute the file's lowercase SHA-256 and the full `main` commit:

   ```bash
   git fetch origin main
   git rev-parse origin/main
   sha256sum supabase-b1-b2/migrations/NNNN_name.sql   # shasum -a 256 on macOS
   ```

   The migration must be plain SQL. The workflow rejects transaction-control
   statements (`BEGIN;`, `COMMIT;`, `ROLLBACK;`, `ABORT;`,
   `START TRANSACTION;`, `PREPARE TRANSACTION;`, `COMMIT PREPARED;`,
   `ROLLBACK PREPARED;`) and psql meta-commands, because it supplies the single
   transaction itself.

#### Dispatch and approval

1. In GitHub Actions choose **Apply reviewed migration**, select `main`, and
   enter:
   - `migration_path` — e.g. `supabase-b1-b2/migrations/NNNN_name.sql`;
   - `migration_sha256` — the lowercase hash from step 4;
   - `reviewed_commit` — the full current `main` commit from step 4;
   - `confirm_apply` — `APPLY REVIEWED MIGRATION`.
2. The secret-free `review` job checks the `production` environment, its sole
   owner reviewer, the main-only branch policy, protected/current `main`, the
   exact file bytes, and the required CI jobs for that commit. Inspect its run
   summary. It does not connect to the database.
3. The `apply` job then waits for the owner to approve **that run** in the
   protected `production` environment. Approving authorizes the real migration.
   Do not bypass protection; reject or cancel an obsolete request instead.
4. After approval, the job rechecks the evidence and approval history, then
   runs a **read-only connection and precondition check**: TLS `verify-full`,
   the expected database/user/PostgreSQL major version, and confirmation that
   neither the numeric version nor the migration name is already recorded.
   Any mismatch stops the job before the apply step.
5. The apply step repeats that read-only check and then runs one transaction:
   the precondition locks migration history, records the transaction identity
   and rechecks the version/name; the exact reviewed file is executed; the
   numeric history row is inserted with the file in `statements`; and a
   postcondition verifies the stored SHA-256. A transaction-identity guard
   refuses to write history if the migration somehow ended the transaction
   (for example with `END;`). Any error rolls the whole transaction back.

The precondition is **absence**, not `max(version) + 1`: a migration may be
applied after a higher-numbered one when sessions hold separate number ranges.
Its author must therefore ensure it is safe against the current live schema,
not just against the point where it sorts in a fresh replay. The CI replay and
the migration-compatibility tests remain required evidence.

If `psql`, the runner or the network reports a failure or loses the response,
**do not rerun automatically**. A commit can be ambiguous even when the client
reports an error. Obtain separate approval for read-only inspection of history
and objects before deciding on another dispatch.

#### After a successful run

Verify read-only: `list_migrations` shows the new numeric `version` and `name`,
no timestamp row appeared, and the fresh replay in CI still matches. Do not
update, rename or delete any other history row.

**Approval:** the reviewed migration apply itself follows the usual PR/owner
process, but **any change to existing live migration history — including a
version/name correction like 0061's — needs the owner's explicit approval
before it is made.** If an apply path ever writes a timestamp row, stop and ask
rather than correcting it.

## 4. Author Weeks 1–4 detail and assessments

> Before authoring Week 5 or later, work through
> [`BEFORE_WEEKS_5_PLUS.md`](BEFORE_WEEKS_5_PLUS.md): nine `week_number
> between 1 and 4` CHECK constraints, two `security definer` RPC guards and the
> app limits that stop at week 4 must be widened first.

Two more JSON documents sit alongside the syllabus:

- `weeks-01-04-details.json` — grammar notes, the full 120-item bank (30 per
  week with keys, separate accepted variants and reasons), notice texts and the
  nine-step 20-minute task, speaking content (cue cards, phrase banks, model
  answers, three shadowing chunks, four-turn conversation plans with follow-up
  questions, delayed recall and B2 stretch), writing tasks,
  core/collocation/family vocabulary, linkers and checkpoint focus for Weeks 1–4
- `assessments.json` — writing descriptors, speaking descriptors using the same
  four criteria, the 24-question placement blueprint, and the 20 + 4 reserve-item
  Checkpoint 1 question bank plus its writing and speaking conditions

The source documents retain their human-review labels (for example, “pilot
draft — pending second-teacher review”). Learner visibility is controlled
separately by
[`week-content-status.json`](../supabase-b1-b2/content/curriculum/week-content-status.json):
a week marked `pilot` or `ready` is available to learners; a week must not be
marked ready unless the complete checklist and CI audit pass. See
[`docs/WEEK_CONTENT_CHECKLIST.md`](WEEK_CONTENT_CHECKLIST.md) for the complete
content inventory, the 32-week status policy, and the report workflow. The item
bank keeps the IDs from the source document (for example `W1-L3`, `W1-C5`,
`W4-G5`) and stores accepted variants in their own `accepted` list; two-gap
items store one key and one variants list per gap.

Validate any edit to those files:

```bash
npm run validate:details
```

### 4.0 `0020` is applied, so it is frozen

`npm run build:details-seed` regenerates
`supabase-b1-b2/migrations/0020_weeks_1_4_and_assessments.sql` from the JSONs.
That migration is **already applied to production**, and an applied migration
must never change — so the generator must not be run against content edits
that are meant to reach the live database. Do not edit `0020` by hand either.

What the rule actually costs is small, because `0020` seeds a frozen snapshot
and nothing re-reads it:

- the app imports the JSON files directly (`lib/curriculum/learner-week.ts`,
  `details.ts` and `syllabus.ts`), so a content edit is live on the next deploy
  without touching the database;
- the course texts in the database are **old copies which the app does not use**:
  `syllabus_stages`, `syllabus_weeks`, `syllabus_checkpoints`,
  `syllabus_week_details`, `syllabus_grammar_items`, `syllabus_vocab_items`,
  `syllabus_input_items`, `syllabus_checkpoint_items` and
  `syllabus_assessments`. Do not update them when a text changes. A difference
  between them and the JSON is expected;
- **one exception, and it is not a text:** the release step for the speaking
  clips writes their addresses to `syllabus_week_details`
  (`speaking.audioUrl` and `speaking.shadowingChunks[].audioUrl`) and removes
  them when a week is revoked. From Week 5 it writes and removes the three
  sentences (`speaking.shadowingChunks[].chunk`) with them.
  `lib/curriculum/syllabus-cache.ts` reads only those addresses. It plays a pronunciation clip only if the sentence in the
  database is exactly the sentence in the JSON, and gives up after two seconds,
  so a slow database costs a week its clips but never its text;
- Review cards are different: the example on a card comes from
  `vocab_items.example`, so a changed example needs a migration (0108 and 0111
  are models);
- `syllabus_week_details` holds the same payloads, but **only the week-detail
  sections** — `canDo`, `title`, `cefr`, `grammar`, `vocabulary`, `speaking`,
  `conversation`, `writing`, `checkpoint1`. It has no `listening` key: the
  listening dialogues exist only in `weeks-01-04-details.json` and are read
  from there by `scripts/lib/course-audio/listening-trial.mjs`.
- `syllabus_input_items` stores a frozen copy of the comprehension questions
  (`id`, `step`, `question`, `options`, `key`), never the moved script or its
  speaker lines. For Weeks 1–4, the learner page and mark route use the bundled
  `weeks-01-04-details.json` questions as their shared source of truth; the
  frozen database rows may lag after an authored content replacement and must
  not override the current learner-facing options.

So a change to a listening line reaches learners through the JSON and the
regenerated audio, not through a migration. Note also
that `0020` is stale relative to its generator: regenerating from the current
`HEAD` JSON does not reproduce the committed file (the `syllabus_week_details`
insert would gain `cefr` blocks). That drift is a separate cleanup, not
something to fix by regenerating.

Cut scores and thresholds are provisional until the pilot calibrates them.

### 4.1 Answer isolation

Migration `0021_lock_answer_tables.sql` drops public read from answer-bearing
tables and grants `select` only to authenticated teachers/admins via
`is_staff()`. Learner-facing code reads `*_safe` views, which strip `key`,
`accepted`, `reason`, `model`, `modelAnswer` and `answer_index` recursively.
Placement answers are checked server-side with `SUPABASE_SERVICE_ROLE_KEY`;
`npm run test:rls` verifies both the lock and the safe views.

### 4.1a One loader for each kind of content

App code and content checks read the course files through
`lib/curriculum/content/`, never by file name. There is one loader for each kind
of content (week details, vocabulary exercises, reading support and so on). To add
a week group, such as `reading-support-weeks-05-08.json`, add its import and its
line to that kind's loader.

- Each week belongs in one file. A week in two files stops the app with an error
  that names both files.
- Text that belongs to no week, such as `version`, comes from the first file.
- Loading a week does not open it. `checkWeekOpen()` and `canViewWeek()` do that.
- The loaders hold answers and draft weeks, so browser code must not import them.
  The browser uses the lists of published weeks that
  `node scripts/build-browser-content.mjs` writes.

`tests/unit/content-loader.test.mjs` checks all of this. It also fails if a week
file has no loader, and it lists the few scripts that still read a file by name.

### 4.2 Week readiness and learner visibility

Use [`WEEK_CONTENT_CHECKLIST.md`](WEEK_CONTENT_CHECKLIST.md) as the authoring
contract. [`week-content-status.json`](../supabase-b1-b2/content/curriculum/week-content-status.json)
classifies every syllabus week as `ready`, `pilot`, or `draft`. Pilot is
learner-visible while gaps warn; a week must stay draft until it is approved for
learner use. A week moves from pilot to ready only after its checklist passes.
Run:

```bash
npm run check:week-content
```

The single CI gate calls the existing vocabulary-example check,
`validate:details`, and the target/reason and Rewrite regression tests, then
writes an itemized report. CI publishes it as an artifact and job summary. A
missing item in a `ready` week fails the gate; gaps in `pilot` and `draft`
weeks are explicit warnings. Do not downgrade, bypass, or weaken an existing
validator to clear a readiness failure.

Learner-facing dashboard/week/Review/Labs routes serve `pilot` and `ready`
weeks. Draft
URLs return not-found for learners and guests; teacher- and admin-role
accounts may inspect draft weeks. Pages use `canViewWeek()`. API routes use
`checkWeekOpen()` (`lib/curriculum/week-access.ts`): the learner must have reached the
week too, and a closed week answers 403, "This week is not open yet." Teachers and
admins must also have reached the week, but it may be a draft. Where a tool is open for
every published week, such as Practice, the week only has to be published. The route guard is driven by the bundled status manifest, not live SQL,
so this feature needs no migration. The status manifest never releases audio;
production audio remains controlled by the separate approval process in §6.

## 5. Render in the app

`lib/curriculum/syllabus.ts` imports the same JSON. `loadSyllabusContent()`
returns that document; it does not read Supabase. Routes, for teachers and admins only:

- `/curriculum` — stage overview, week explorer, weekly rhythm, ladders, checkpoints and policies
- `/curriculum/weeks/[week]` — one week's grammar bank, speaking, listening script, reading text, full writing task, targets and checkpoint
- `/syllabus` — redirects to `/curriculum`
- `/assessments` — writing and speaking bands, placement rules, Checkpoint 1 speaking conditions and the filterable quiz bank

The legacy `english-b1-b2` course and its learner rows are deliberately left
untouched.

## 6. Weeks 1–4 listening audio (AI trial recordings)

The four listening scripts in `weeks-01-04-details.json` need recordings. Real
voice actors are the plan; until those exist, a synthetic **AI trial recording**
can stand in, clearly labelled and easy to take back down.

> **Current status:** The repo treats all four tracks as public. The release switch is
> in the live database, so check there for the current state. The first trial used
> OpenAI's voices and sounded American rather than British, so it is not used. The
> pipeline uses ElevenLabs custom British and Irish voices; every unapproved
> file lives in the private `course-audio-review` bucket (migration 0039) and is
> only copied to the public bucket on approval.

### Recording a later week (Weeks 5–32)

`generate`, `speaking-generate`, `say-it-generate` and `vocab-generate` record any
written week, also while it is a draft. The texts come from the content loaders
(§4.1a). Recording releases nothing and does not open the week.

1. Type the week in `weeks`, such as `5`. The box has no default: when it is empty,
   the run stops. Only the weeks that you type are recorded. A week with no text
   stops with a message.
2. Run with `dry_run` first. It shows every text or speaker and the exact number of
   characters. It needs no key.
3. Run it again without `dry_run`.

The box `mode` starts on `list`, which only reads. So a run with a forgotten box costs
and changes nothing.

`generate` never hides live audio. Before the first recording it reads the rows of all the
chosen weeks. If learners can hear one of them now, or the rows can't be read, the whole run
stops. Run `revoke` for that week first. The dry run doesn't check this: it needs no key.

| Mode | Limit, retries included | Result |
| --- | --- | --- |
| `generate` | 2,500 characters a track | private review bucket, an unreleased row, `review` artifact |
| `speaking-generate` | 2,000 characters a week | private review bucket, `speaking-review` artifact |
| `say-it-generate` | 1,000 characters a run | `say-it-review` artifact only |
| `vocab-generate` | 3,500 characters a run | `vocab-review` and `vocab-levelled` artifacts only |

- **Folders:** each group of four weeks has its own: `weeks-05-08/ai-trial/`,
  `weeks-09-12/ai-trial/` and so on.
- **Voices:** every speaker of a listening needs an entry in `SPEAKER_VOICES`
  (`tts.mjs`). Without it, the dry run says so and a real run stops before the first
  request. Aisha reads the talk, the Say it lines and the word cards of odd weeks,
  and the Host those of even weeks.
- **Word cards:** the first run of a week after Week 4 has no `review_run`.

#### Even volume (Weeks 5–32)

`generate` and `speaking-generate` measure every sentence before anything is uploaded
(`even-volume.mjs`). Weeks 1–4 are recorded exactly as before.

1. **Measure.** The level is the speech only, without silence. It is compared with the
   median of the same speaker in that recording.
2. **Record again.** A sentence more than 10 dB below the median is recorded again on its
   own, at most twice. The recording nearest to the median is kept. These requests count
   towards the character limit.
3. **Stop.** If it is still more than 10 dB too quiet, or the limit leaves no room for
   another try, the run stops. Nothing of that track is uploaded and no row is written. The
   files are in the `review` or `speaking-review` artifact, with their volume unchanged.
4. **Even out.** A sentence more than 3 dB from the median is moved to 2 dB from it: 8 dB
   at most, and never past a peak of -1 dBFS. If that is not enough, the run warns.
5. **Shorten the start.** More than 0.3 s without speech becomes 0.1 s. Soft sound within
   30 dB of the speech is never cut, because it could be speech; a long one gives a warning.
   The captions are made after the cut.

The run's page lists each changed sentence: time, speaker, text, level before and after,
the median, how many times it was recorded and what changed.

- **Few sentences:** a speaker with fewer than five has no fair median, so they are compared
  with all the sentences of the recording. With fewer than five in total, the volume is not
  checked, and the run says so. A sentence with no sound at all is always recorded again.
- **Speaking clips:** from Week 5 the talk is recorded one sentence at a time, with the
  course's 0.3 s pause, because one quiet sentence can't be recorded again inside one long
  request. The talk and the three pieces of a week are compared together.
- **Several weeks in one run:** `speaking-generate` uploads the clips of Weeks 5–32 only
  when all those weeks have passed. `generate` finishes and uploads one track at a time, so
  the tracks before the one that stops are already in private review.

`tests/unit/even-volume.test.mjs` checks all of this with fake sound.

#### Releasing a later week

The release, revoke, clean and `say-it-level` modes take any written week too. The rules
for approval are the same for every week, and releasing audio does not open a draft week.

- **Files:** the public bucket takes only the exact files that the text of a written week
  needs, in the folder of that week. It refuses another folder, a week with no text,
  the private voice samples and every other path (`delete-guard.mjs`).
- **`speaking-release` needs the week's row in `syllabus_week_details`**, with a speaking
  section and its three pieces to repeat. It checks this first. Without it, the run stops
  and copies nothing. Migration 0113 adds an empty row for
  each of Weeks 5–32 ([rollout](rollouts/weeks-5-32-audio-addresses-0113.md)); it is not
  applied yet. From Week 5 the release also saves the three sentences from the course
  file, in the same update, and stops first if there are not exactly three. If a sentence
  changed after the recording, record the week again first.
- **Several weeks in one run:** if one of them has no text, nothing is released.
- **Word cards** are approved in groups of weeks: see "Word card clips", below.

`tests/unit/course-audio-release-weeks.test.mjs` compares every release and revoke of Weeks
1–4 with the result of the older tool: files, addresses, hashes and database rows.

`tests/unit/course-audio-weeks.test.mjs` compares every recording of Weeks 1–4 with
the result of the older tool: texts, voices, speeds, pauses, names and addresses.

### The approval switch

Migration `0038_listening_audio_trials.sql` adds one row per week to
`public.listening_audio_trials`:

| column | meaning |
| --- | --- |
| `week` | 1–32 |
| `audio_url` | the live MP3 URL in `course-audio`. **Empty until a person approves the track.** |
| `captions_url` | the public WebVTT URL, set on release; not shown yet |
| `source` | `ai-trial` until a voice-actor recording replaces it |
| `released` | `false` = learners see "Audio coming soon." |
| `model`, `voices`, `duration_seconds`, `caption_cues`, `generated_at`, `released_at` | audit trail |

`/week/[n]` reads this table server-side. `resolveTrialAudio()` in
`lib/curriculum/listening-audio.ts` fails closed: no row, `released = false`,
a source other than `ai-trial`, or an empty `audio_url` all leave the page on
"Audio coming soon." Every row is created unreleased, so merging this code plays
nothing.

### Approval rules

**A week is never marked `released` on production, not even briefly for a test.**
`released = true` is exactly the switch that makes a real learner hear a track
and that changes `/week/[n]` from "Audio coming soon."; the page is live, so
there is no safe window between "flip the flag, check the behaviour, flip it
back". A test that needs the flag set must run somewhere the flag cannot reach a
learner:

| instead of production                                      | what it gives you                                                                                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **unit tests** with a fake Supabase client                 | `resolveTrialAudio()`, `releaseTrial()`, `assertNotReleased()` and the delete guards, with no project involved. This is the default and covers almost everything. |
| **a preview / branch database**                            | a real `listening_audio_trials` table to release against, with the pipeline pointed at that URL                                                                   |
| **a fake week number learners cannot open** (e.g. week 31) | the row really becomes `released = true`, but no page path can show it: only a week with a listening script has a track, and `resolveTrialAudio()` fails closed for any other week. Week 5 has a script, so never use it for this |

Verifying a _guard_ — "does delete refuse a released week?" — never needs a
production release at all: pass the guard a row that says `released: true` and
assert it refuses. If a behaviour can only be shown by writing to production,
it is not tested enough yet.

The scripts enforce the same rule from their side: `--release` and `--revoke`
call `checkApprovalTarget()` from
`scripts/lib/course-audio/environment.mjs` and refuse to run when
`NEXT_PUBLIC_SUPABASE_URL` points at the production project
(`ebzmkhrssgnzmixfsuso`), or at anything unrecognisable. The only escape hatch is
an explicit `ALLOW_PRODUCTION_RELEASE=1`, which belongs to a deliberate,
human-reviewed release and nothing else. The workflow asks for two things before
it will set that: the `allow_production_release` checkbox **and** typing
`release to learners` into `production_ack`. A single stray tick is not enough.

Writes that do _not_ touch the flag stay safe to rehearse against production:
generating, uploading unreleased, `mode: review`, `mode: list` and
`mode: delete` all leave learners on "Audio coming soon."

### Generating the tracks

Run the manual **Course audio — AI trial tracks** workflow
(`.github/workflows/course-audio.yml`, `workflow_dispatch`). It needs the
`ELEVENLABS_API_KEY` repository secret plus the Supabase URL and service-role
key, and installs ffmpeg for MP3 encoding.

**Step 1 — approve the voices (`mode: voice-check`).** This records the clips a
review asks for by name, at the course pace and with each speaker's own voice
settings: one MP3 per request, each line verbatim. The current set is Tom's first
two Week 2 lines, Marta's three longest Week 3 turns and Ellie's longest Week 1
answer — the two replaced voices plus an unchanged one, so a single listen covers
both the new voices and the new pauses. The clips go to the private review
bucket and are attached to the run as the **`voice-check` artifact** (kept for
three days). Every clip reports its words per minute,
measured from the assembled timeline — words spoken over the wall-clock length,
pauses included — so the pace is a number, not an impression. Download the
artifact to listen. Short clips do not use up a normal monthly quota cycle the
way four full tracks would, and a voice that needs replacing is replaced before
any track depends on it.

**Step 2 — generate the tracks (`mode: generate`).** Runs
`scripts/generate-course-audio.mjs --weeks <the weeks you typed>`, which:

1. parses each authored script into speaker turns;
2. speaks every *sentence* with that speaker's own ElevenLabs voice — Host =
   southern English, Ellie = Scottish, Aisha = London, Tom = northern English,
   Dan = Welsh, Marta = West Midlands, Joanne = Yorkshire. The accent comes from
   the voice itself: no instruction or prompt tries to change it. Voice settings
   are per speaker: everyone uses `VOICE_SETTINGS`, and a character may carry a
   `settings` override — Tom 0.3 / 0.4 (enthusiastic about his course), Aisha
   0.35 / 0.3 (happy for him), Dan 0.38 / 0.25 and Marta 0.3 / 0.4 (flatmates who
   get on well), Joanne 0.35 / 0.35 (a guide who loves York). The Host and Ellie
   keep 0.45 / 0. Unless a speaker is named, the defaults apply. A character may
   also override the pace's **speed** on their own: Joanne and Tom read at 0.75,
   because those voices come out measurably fast — Joanne's Week 4 passed the
   140–150 wpm target at 0.8, and Tom's replacement voice (Jack C) is fast paced.
   Nobody else's rate moves; Marta's replacement (Katie) is a Midlands voice that
   needs the slower delivery, not a slower tempo, so she keeps 0.8;
3. holds the course pace (`PACE_PROFILES.b1`, the default for all four weeks):
   `speed: 0.8` (0.75 for Joanne and Tom, see above), aiming at roughly 140–150
   words a minute, with a 0.3 s gap between sentences inside a line, 0.7 s
   between two speakers and 0.8 s between paragraphs. A line is split into sentences (never on "Mr." or on a
   number), and each cue is one sentence;
4. encodes one MP3 and one WebVTT file per track, with one caption cue per
   sentence timed to the audio;
   The MP3 is then checked for a **background sound**, before that track is uploaded
   (`background-check.mjs`): quiet moments against loud speech, for the whole track and
   for each speaker, without the complete silence. Below 30 dB the run stops and names the
   speaker and the times; from 30 to 35 dB it only warns. The `review` artifact is still
   made, so a stopped track can be listened to. Under 20 s of speech there is no verdict,
   because short clean speech often has too few quiet moments;
5. uploads both to the **private** `course-audio-review` bucket under
   the folder of the week, such as `weeks-01-04/ai-trial/`, and writes the row **unreleased** with
   `source: "ai-trial"` and no `audio_url`;
6. attaches the week's MP3 and WebVTT files to the run as the **`review`
   artifact** (three days), so a week can be listened to — with captions — before
   anyone approves it.

Nothing here sets the live `audioUrl`. Nothing here releases a track.

### Listening before approval

**Signed links.** One-hour, single-purpose URLs into the private bucket. They are
printed to the step log only in `mode: review`, whose whole job is handing out a
link for a track that already exists; `generate` and `voice-check` never print
one. They are never written into the step summary, because GitHub redacts the
token when it renders the page — a link in a summary is unusable, and a link in a
log is a link in a screenshot.

**Artifacts.** `mode: generate` attaches `review` (MP3 + WebVTT per week),
`mode: voice-check` attaches `voice-check` (the requested lines), and
`mode: voice-sample` attaches `week-sample`. All are kept for three days and are
the supported way to listen, including on a phone.

**Changing a voice before re-recording.** `mode: voice-sample` takes exactly one
week. It speaks each of that week's speakers on their three longest lines —
verbatim, in script order, one MP3 per speaker — with that week's voice settings
and the chosen `pace` input (`b1`, the course pace, by default). The clips land
in the private review bucket as `weeks-01-04/ai-trial/week-N-sample-<Speaker>.mp3`,
are attached as the `week-sample` artifact, and touch neither the week's track
nor its approval row. The listening script is never edited to make a sample.

### Speech model

The voices are ElevenLabs custom voices chosen for their regional accents;
`SPEAKER_VOICES` in `scripts/lib/course-audio/tts.mjs` pins their IDs, and each
entry also records the voice's display name and accent for reviewers. The model
is `eleven_multilingual_v2`, called as one plain HTTP request per line:

```
POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}?output_format=pcm_24000
xi-api-key: <ELEVENLABS_API_KEY>
{ "text", "model_id", "voice_settings": { stability, similarity_boost, style, speed } }
```

Raw 24 kHz PCM comes back, which keeps the per-line boundaries the captions need
and lets the existing PCM → WAV → `loudnorm` MP3 steps run unchanged.
`eleven_multilingual_v2` is used because it honours `speed`; `eleven_v3` is more
expressive but ignores `speed` and adds its own pauses, which is wrong for graded
listening material. The 44.1 kHz output format is a paid-tier feature, so 24 kHz
is requested.

429 and 5xx responses are retried with exponential backoff; a 4xx response is a
configuration error (bad key, unknown voice, gated format) and fails immediately
with the API's message in the workflow log.

The first trial used OpenAI `gpt-realtime-2.1-mini`, which produced
American-sounding speech even with an explicit regional accent instruction. Those
files were deleted and OpenAI was removed from the audio pipeline entirely; the
app's other AI features use Groq and are unaffected.

Voices must be unique within a track; `assertDistinctVoices()` fails the run
otherwise, because learners rely on the voices to tell speakers apart.

### Reviewing and approving

1. Listen to the `review` artifact from the generate run, or run `mode: review`,
   `weeks: "1"` for a signed listening link valid for **one hour** (plus the
   state: unreleased). The review bucket is private, so those are the only ways
   in.
2. Listen against the script, using the production checklist in
   `weeks-01-04-details.json`.
3. `mode: release`, `weeks: "1"` copies the reviewed MP3 and WebVTT from
   `course-audio-review` into the public `course-audio` bucket and sets
   `audio_url` + `released = true`. That is the only code path that makes a track
   playable. The page then shows the player labelled **AI voice
   (British)**, with the speakers' accents. If the studio
   voices are recorded, they replace it. The page suggests two listens (first for the gist task, second for
   detail) with the transcript hidden. This is advice: there is no limit.
4. `mode: revoke` un-approves a track: the public URLs are cleared, the public
   copy is removed from `course-audio`, and learners go back to "Audio coming
   soon." The private review copy is kept, so `mode: release` can put it back
   without re-recording. After Week 4, `revoke` and `speaking-revoke` also delete a
   cleaned copy (`-cleaned.mp3`). In Weeks 1–4 that copy stays.
5. `mode: delete` deletes a week's MP3 and WebVTT from **both** buckets and
   clears the URLs on the row. The row itself stays, unreleased, so the week
   keeps saying "Audio coming soon." Deletion goes through the Storage API
   (Supabase blocks direct deletes on `storage.objects`) and the command
   re-lists the folder afterwards to confirm the files are gone.

   `mode: delete` is guarded in three ways:

   - **Only trial paths.** It refuses any bucket other than
     `course-audio-review` / `course-audio`, and any key that is not exactly one of
     the two listening files of a week from 1 to 32, in the folder of its own group
     (`weeks-05-08/ai-trial/week-5-listening.mp3` or `…vtt`), so a
     `..` segment, an absolute path, a nested or empty segment, an encoded
     traversal (`%2e`, `%2f`) or any other file name is rejected before the
     Storage API is called. Any other week number is an error as well.
   - **Dry run unless confirmed.** Without `confirm: true` (workflow input
     `confirm`, CLI `--confirm`) the command prints what it _would_ delete and
     exits successfully without removing or updating anything.
   - **Never a released week.** A week with `released = true` is reported as
     `BLOCKED - released for learners`, and a confirmed batch containing any
     released week is refused as a whole. Run `mode: revoke` first.

Review links are 1-hour signed URLs on a private bucket with no storage
policies, so an unapproved recording cannot be reached by guessing a path even
if a link leaks.

### Say it clips

`mode: say-it-generate` records the "Say it" lines of the weeks in `weeks`, and the
quick checks that need their own clip (28 clips in Weeks 1–4; Aisha for Weeks 1 and
3, the Host for Weeks 2 and 4). The result is the `say-it-review` artifact only, kept for 30
days: MP3s, `review.md` and `say-it-review.json`. `only` re-records named clips.

- Names are `say-it-w<week>-s<line>` or `say-it-w<week>-c<check>`, never the
  words, so a name cannot give away an answer.
- " · " and " / " become a silence. They are never sent to be read aloud.
- A run stops at 1,000 characters.

`mode: say-it-level` takes the originals of the say-it-generate run given in
`review_run` and brings each to `target_lufs` (default -18 LUFS; within 1 LU, true peak at or below
-1.5 dBTP). It changes the volume only: one gain per clip, plus a peak limiter
where the gain alone would pass the ceiling. The result is the `say-it-levelled`
artifact, whose manifest gives old and new loudness, length and the original file. The run
stops if any original differs from the reviewed manifest. Its summary also lists
the loudness of the public listening tracks and speaking models, for comparison.

`mode: say-it-release` uploads the clips named in `only` from the run given in
`review_run`, with the same checkbox and phrase as every other release. It
refuses a file that is not the reviewed one, or whose line has changed since. It
writes no database row: learners hear a clip once its URL is in
`weeks-01-04-details.json` or `weeks-05-08-details.json`, which is a normal reviewed
change, and the week is open. There is no switch, and CI does not check that these clips
are online: release them before that change is merged.

**Week 5** has 7 approved clips: six lines and `say-it-w5-c2`. Quick check W5-S1 uses
the clip of line 3 again. Their addresses are in `weeks-05-08-details.json`.

### Word card clips

`mode: vocab-generate` records the word cards of the weeks in `weeks` (58 in Weeks
1–4): the word, a 0.8 s
pause, then the card's example sentence, with the Say it voices. Files only: the
steps have no Supabase key, and learners hear nothing.

- **`review_run` is required for Weeks 1–4.** The clips of that run are kept and cost nothing.
  Start from the approved sample, run `51683915168`. A clip is recorded only if
  that run does not have it, its card has changed, or it is named in `only`.
- **Use `dry_run` first.** It gives the exact number of clips and characters.
- A run stops at 3,500 characters, retries included. If it stops early, the
  `vocab-review` artifact still holds every finished clip: give that run as the
  next `review_run`.
- The same run then makes the clips to listen to, the `vocab-levelled` artifact:
  0.1 s of silence before the first word, 0.3 s after the last, and the Say it
  volume (`target_lufs`, default -18 LUFS; within 1 LU, true peak at or below
  -1.5 dBTP). `vocab-review` keeps the originals for the next run.
- Names are `vocab-w<week>-<word>`, so changing a card never mixes up two clips.

The voice is given "get used to something" or "put something off" where the card
says "get used to" or "put (something) off", so no clip ends on a strong "to" or
"of". The card keeps its own text (`SPOKEN_WORDS` in `vocab-trial.mjs`).

#### Release

The approved files are fixed in `lib/curriculum/word-clips.json`. It has one entry for
each group of weeks that was approved together, and the weeks are its name: `"1,2,3,4"`
(58 clips) and `"5"` (15 clips). Each entry has its own run, the SHA-256 of its
`vocab-levelled` download, the hash of its texts and its own `released` switch. While
the switch is `false`, no card of those weeks points at a new clip. Both
entries are released: their files are online and their switch is `true`.

**To approve a new group,** record it with `vocab-generate` and listen to it. Then put the
run and the two hashes in its entry, and keep `released` as `false`. `sha256sum` of the
downloaded `vocab-levelled` zip gives `artifactSha256`. For `textSha256`:

```bash
node --input-type=module -e "
import { readVocabPlan } from './scripts/lib/course-audio/vocab-trial.mjs';
import { spokenTextSha256 } from './scripts/lib/course-audio/vocab-release.mjs';
console.log(spokenTextSha256(await readVocabPlan(undefined, [5])));"
```

**Weeks 6–8:** add a new entry, `"6,7,8"`. Don't change `"5"` to `"5,6,7,8"`: that would need
a new approval of Week 5. The files are still in one folder, `weeks-05-08/ai-trial/`. A week
can be in one entry only.

1. Run `mode: vocab-release` with `dry_run`, from the branch of the PR. In `weeks`, type the
   name of the entry, such as `5`. It checks
   the download, and then every file and its text. It uploads nothing.
2. Run it again without `dry_run`, with the same checkbox and phrase as every other
   release. It uploads all the files of the entry, then downloads each one as a learner would and
   compares it. It records nothing and writes no database row. If it fails, run it
   again: learners notice nothing.
3. Only after it is green, set `released` to `true` for that entry in the PR. CI runs
   `scripts/check-word-clips.mjs`, which fails while any of its clips is not online.
4. Merge. The Listen buttons appear with the deployment.

#### Undo

1. Set `released` to `false` in a small PR and merge it. When it is deployed, the
   new Listen buttons are gone, and four words of Weeks 1–4 have their older clip again. For a
   faster undo, first go back to the last deployment in Vercel.
2. Leave the files in Storage. Nothing points at them, and a page that is still open
   keeps working. Never delete them while the switch is on.

While a switch is on, a unit test fails if a card's word or sentence, or the Week 4
talk, no longer matches its approved clip.

### Week 4 talk only

`mode: speaking-week-4-talk` records the Week 4 model talk again and nothing
else: 687 characters, with a limit of 1,400 for a retry. `dry_run` shows the text
and the count. The clip goes to the private review bucket and the run's artifact.
"1890" is sent as "eighteen ninety"; the page
keeps the number.

#### Release and undo

The new text and the new talk go live in the same merge, so there is no time
between them. `speaking-week-4-release` uploads the approved talk under a new name,
`speaking-week-4-model-2.mp3`, which no page uses yet. The older talk and the three
pronunciation clips are never written, and no database row changes.

1. Run `mode: speaking-week-4-release` with `dry_run`, then without it, with the
   usual checkbox and phrase. The approved run, the SHA-256 of its download and the
   hash of its text are fixed in `lib/curriculum/week-4-talk.json`. The real run also
   compares the file with the one in the private review bucket, and with the one
   online after the upload. The run's artifact is kept for 3 days only.
2. When it is green, set `released` to `true` in that file, in the PR with the new
   text. CI fails if the talk is not online. Then merge.

To undo it, set `released` to `false` **and** take the new sentence out of the model
in the same PR. The older talk is still in its place. Leave the new file in Storage.

`speaking-release` refuses Week 4, because it would copy the newer talk over the
older one.

### Background sound

`mode: background-check` measures the public recordings: the listening
tracks, the talks and phrases, and the word cards (78 in Weeks 1–4). A later week's
listening or speaking is left out while none of its files are online; the report names it.
If only some are online, the check fails. Word cards follow their `released` switch. It reads
and reports only, and no key is given to it. The report is on the run's page and in its `background-check`
artifact.

- The number is loud speech against quiet moments, without the complete silence.
  Below 30 dB fails; 30 to 35 dB is a warning. A warning is never cleaned before a
  person has listened at the times in the report.
- Each speaker of a listening track is measured alone, from the captions, and the
  worst one decides. A clean speaker can hide a noisy one in the total.
- Under 20 s of sound there is no fair verdict: short clean speech has few quiet
  moments. So the phrases and word cards of one voice are measured together, and a
  single clip fails only if its group fails too.
- Fast speech can be low without any background sound. Then the quietest 0.1 s is
  still far below the loud speech. Listen before you decide.

#### Clean a recording that failed

`mode: clean-audio` with the file name in `only`, such as `week-4-listening.mp3`. It
downloads the public file, checks that it really fails, and makes the `cleaned-audio`
artifact with the settings of the approved Week 4 sample (`CLEAN_SETTINGS` in
`clean-audio.mjs`). A recording that passes or only has a warning is refused. No key is
given to the step, nothing is recorded, and the file on the site is not touched.

The length and the timing stay the same, to 5 ms, or the run fails. So the captions
and the short clips cut from them still match.

#### Release and undo a cleaned copy

The cleaned copy gets its own name, `week-4-listening-cleaned.mp3`. The current file is
never written or deleted, and no database row changes.

1. Listen to the whole file. When the owner approves it, put its run, the SHA-256 of
   the `cleaned-audio` download (`artifactSha256`) and the SHA-256 of the MP3 (`sha256`)
   in `lib/curriculum/cleaned-audio.json`. Another recording gets its own entry there.
2. Run `mode: clean-release` with the file name in `only` and `dry_run`. It checks both
   hashes, and that the current public file is still the one that was cleaned.
3. Run it again without `dry_run`, with the usual checkbox and phrase. It uploads the
   copy, then downloads it as a learner would and compares it.
4. Only after it is green, set `released` to `true` for that file, in a PR. CI fails if
   the copy is not online. Learners hear it after the deployment.

To undo it, set `released` to `false`, merge and deploy: the current file plays again.
Leave the cleaned copy in Storage. In Weeks 1–4 no other mode deletes it.

After Week 4, `revoke` and `speaking-revoke` delete the cleaned copy too. If its switch is
on, set `released` to `false` in the same way: CI fails until then, and `release` or
`speaking-release` refuses the week. To use a cleaned copy again, release the week and
then run `clean-release`.

Turn the switch off before you record that listening track again: `generate` refuses the
week while it is on, because learners would hear the old sound with new captions.

### Taking a week's speaking clips away

`mode: speaking-revoke` clears the week's speaking addresses in the database (from Week 5
the three sentences too), and then
deletes that week's public speaking clips: the talk and the three pronunciation clips.
It never touches the listening files. A page can keep the old addresses for up to an
hour, so a player can be silent for that time.

Week 4 also loses `speaking-week-4-model-2.mp3`, and no mode can put Week 4 back
afterwards: `speaking-release` refuses it. CI fails until `released` is `false` in
`lib/curriculum/week-4-talk.json`. To go back to the older talk, use the undo above
instead.

### Marking

Reading and listening answers are marked on the server
(`src/app/api/week/input/mark/route.ts`). The answer key comes from the course files and
never goes to the browser before the answer is final.
